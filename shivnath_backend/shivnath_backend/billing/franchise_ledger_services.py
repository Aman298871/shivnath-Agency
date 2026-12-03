import csv
import io
from decimal import Decimal
import datetime
from django.db import transaction
from django.db.models import Q, Sum
from django.utils import timezone
from django.core.exceptions import ValidationError

from billing.models import (
    DealerCreditProfile,
    Invoice,
    PaymentTransaction,
    FranchisePayment,
    FranchisePaymentAllocation,
    FranchiseLedgerEntry,
    FranchiseCreditLimitAudit,
)
from accounts.models import FranchiseProfile


def _dealer_invoices_qs(dealer):
    return Invoice.objects.filter(
        invoice_type='DEALER_PURCHASE_INVOICE'
    ).filter(
        Q(dealer=dealer)
        | Q(stock_request__dealer=dealer)
        | Q(dealer__isnull=True, stock_request__isnull=True, billed_to_name__iexact=dealer.business_name)
    ).distinct()


def _locked_dealer_invoices_qs(dealer):
    """Fetch matching IDs first so PostgreSQL never runs SELECT DISTINCT / OUTER JOIN ... FOR UPDATE."""
    inv_ids = list(_dealer_invoices_qs(dealer).values_list('id', flat=True))
    return Invoice.objects.select_for_update().filter(id__in=inv_ids)


def _q2(val):
    return Decimal(str(val or '0.00')).quantize(Decimal('0.01'))


@transaction.atomic
def recalculate_dealer_financials(dealer):
    """
    Reconciles a franchise's DealerCreditProfile.current_outstanding and unallocated_advance
    from authoritative invoices, payments, advances, and adjustments under row locks.
    """
    cp, _ = DealerCreditProfile.objects.select_for_update().get_or_create(dealer=dealer)
    invoices = list(_locked_dealer_invoices_qs(dealer))

    inv_outstanding = Decimal('0.00')
    for inv in invoices:
        gt = _q2(inv.grand_total)
        ap = _q2(inv.amount_paid)
        bal = max(Decimal('0.00'), gt - ap)
        inv_outstanding += bal
        new_status = inv.status
        if gt > Decimal('0.00') and bal <= Decimal('0.05'):
            if inv.amount_paid != gt:
                inv.amount_paid = gt
            new_status = 'PAID'
        elif ap > Decimal('0.00'):
            new_status = 'PARTIALLY_PAID'
        else:
            new_status = 'UNPAID'
        if new_status != inv.status or inv.dealer_id is None:
            inv.status = new_status
            if inv.dealer_id is None:
                inv.dealer = dealer
            inv.save(update_fields=['status', 'amount_paid', 'dealer'])

    unallocated_sum = (
        FranchisePayment.objects.filter(dealer=dealer, status='ACTIVE').aggregate(
            s=Sum('unallocated_amount')
        )['s']
        or Decimal('0.00')
    )
    unallocated_sum = _q2(unallocated_sum)

    # Adjustments not linked directly to an Invoice
    adj_debits = (
        FranchiseLedgerEntry.objects.filter(
            dealer=dealer, entry_type='ADJUSTMENT_DEBIT'
        ).exclude(reference_type='INVOICE').aggregate(s=Sum('debit_amount'))['s']
        or Decimal('0.00')
    )
    adj_credits = (
        FranchiseLedgerEntry.objects.filter(
            dealer=dealer, entry_type='ADJUSTMENT_CREDIT'
        ).exclude(reference_type='INVOICE').aggregate(s=Sum('credit_amount'))['s']
        or Decimal('0.00')
    )

    net_outstanding = max(Decimal('0.00'), inv_outstanding + _q2(adj_debits) - _q2(adj_credits))
    cp.current_outstanding = net_outstanding
    cp.unallocated_advance = unallocated_sum
    limit = _q2(cp.credit_limit)
    if cp.credit_status not in ['BLOCKED', 'CREDIT_BLOCKED']:
        if limit > Decimal('0.00') and net_outstanding > limit:
            cp.credit_status = 'PAYMENT_DUE'
        elif cp.credit_status == 'PAYMENT_DUE' and (limit == Decimal('0.00') or net_outstanding <= limit):
            cp.credit_status = 'GOOD_STANDING'
    cp.save()
    return cp


def _normalize_payment_mode(raw):
    m = str(raw or 'BANK_TRANSFER').upper().strip()
    if 'CASH' in m:
        return 'CASH'
    if 'UPI' in m:
        return 'UPI'
    if 'CHEQUE' in m or 'CHECK' in m:
        return 'CHEQUE'
    if any(k in m for k in ['BANK', 'NEFT', 'RTGS', 'IMPS', 'TRANSFER']):
        return 'BANK_TRANSFER'
    return 'OTHER'


def _generate_payment_number():
    prefix = f"FPAY-{timezone.now().strftime('%Y%m%d')}"
    cnt = FranchisePayment.objects.count() + 1
    cand = f"{prefix}-{cnt:04d}"
    while FranchisePayment.objects.filter(payment_number=cand).exists():
        cnt += 1
        cand = f"{prefix}-{cnt:04d}"
    return cand


@transaction.atomic
def record_franchise_payment_atomic(dealer, data, actor=None):
    """
    Records a full, partial, multi-invoice, or advance franchise payment cleanly
    under atomic row locks.
    """
    cp, _ = DealerCreditProfile.objects.select_for_update().get_or_create(dealer=dealer)
    try:
        amount = _q2(data.get('amount') or data.get('amount_paid'))
    except Exception:
        raise ValidationError("Valid payment amount is required.")

    if amount <= Decimal('0.00'):
        raise ValidationError("Payment amount must be greater than zero.")

    mode = _normalize_payment_mode(data.get('payment_mode') or data.get('payment_method'))
    ref_num = str(data.get('reference_number') or '').strip()
    remarks = str(data.get('remarks') or data.get('notes') or '').strip()
    alloc_mode = str(data.get('allocation_mode') or '').upper().strip()

    raw_date = data.get('payment_date')
    pay_dt = timezone.now()
    if raw_date:
        try:
            d_parsed = datetime.date.fromisoformat(str(raw_date)[:10])
            pay_dt = timezone.make_aware(datetime.datetime.combine(d_parsed, datetime.time(12, 0)))
        except Exception:
            pass

    if ref_num and FranchisePayment.objects.filter(dealer=dealer, reference_number=ref_num, status='ACTIVE').exists():
        raise ValidationError(f"Duplicate reference number '{ref_num}' already recorded for {dealer.business_name}.")

    explicit_allocs = data.get('allocations')
    single_inv_id = data.get('invoice_id')
    if not explicit_allocs and single_inv_id:
        explicit_allocs = [{'invoice_id': single_inv_id, 'amount': float(amount)}]

    allocation_plan = []
    remaining_to_allocate = amount

    if isinstance(explicit_allocs, list) and len(explicit_allocs) > 0:
        for item in explicit_allocs:
            inv_id = item.get('invoice_id')
            req_amt = _q2(item.get('amount'))
            if not inv_id or req_amt <= Decimal('0.00'):
                continue
            inv = _locked_dealer_invoices_qs(dealer).filter(id=int(inv_id)).first()
            if not inv:
                raise ValidationError(f"Invoice #{inv_id} does not belong to {dealer.business_name}.")
            inv_bal = max(Decimal('0.00'), _q2(inv.grand_total) - _q2(inv.amount_paid))
            if req_amt > inv_bal:
                raise ValidationError(
                    f"Allocation Rs.{req_amt} exceeds remaining balance Rs.{inv_bal} on {inv.invoice_number}."
                )
            if req_amt > remaining_to_allocate:
                raise ValidationError("Sum of invoice allocations exceeds total payment amount.")
            allocation_plan.append((inv, req_amt))
            remaining_to_allocate -= req_amt
    elif alloc_mode != 'ADVANCE':
        open_invs = list(
            _locked_dealer_invoices_qs(dealer)
            .exclude(status='PAID')
            .order_by('issued_at', 'id')
        )
        for inv in open_invs:
            if remaining_to_allocate <= Decimal('0.00'):
                break
            inv_bal = max(Decimal('0.00'), _q2(inv.grand_total) - _q2(inv.amount_paid))
            if inv_bal <= Decimal('0.00'):
                continue
            apply_amt = min(inv_bal, remaining_to_allocate)
            allocation_plan.append((inv, apply_amt))
            remaining_to_allocate -= apply_amt

    allocated_total = amount - remaining_to_allocate
    payment_num = _generate_payment_number()
    actor_clean = actor if getattr(actor, 'is_authenticated', False) else None

    payment = FranchisePayment.objects.create(
        payment_number=payment_num,
        dealer=dealer,
        amount=amount,
        allocated_amount=allocated_total,
        unallocated_amount=remaining_to_allocate,
        payment_mode=mode,
        reference_number=ref_num,
        payment_date=pay_dt,
        remarks=remarks,
        status='ACTIVE',
        recorded_by=actor_clean,
    )

    alloc_desc_parts = []
    for inv, apply_amt in allocation_plan:
        inv.amount_paid = _q2(inv.amount_paid) + apply_amt
        gt = _q2(inv.grand_total)
        if gt > Decimal('0.00') and (gt - inv.amount_paid) <= Decimal('0.05'):
            inv.amount_paid = gt
            inv.status = 'PAID'
        elif inv.amount_paid > Decimal('0.00'):
            inv.status = 'PARTIALLY_PAID'
        inv.save(update_fields=['amount_paid', 'status'])

        FranchisePaymentAllocation.objects.create(
            payment=payment,
            invoice=inv,
            allocated_amount=apply_amt,
            allocated_by=actor_clean,
            notes=remarks,
        )
        PaymentTransaction.objects.create(
            transaction_number=f"{payment_num}-I{inv.id}",
            invoice=inv,
            payment_method='NEFT_RTGS' if mode == 'BANK_TRANSFER' else (mode if mode in ['CASH', 'UPI', 'CHEQUE'] else 'OTHER'),
            amount_paid=apply_amt,
            reference_number=ref_num or payment_num,
            payment_status='SUCCESS',
            received_by=actor_clean,
            notes=f"[FRANCHISE_LEDGER:{payment_num}] {remarks}".strip(),
        )
        alloc_desc_parts.append(f"{inv.invoice_number}: Rs.{apply_amt:,.2f}")

    cp.last_payment_date = pay_dt.date()
    cp.save(update_fields=['last_payment_date'])
    cp = recalculate_dealer_financials(dealer)

    entry_type = 'CREDIT_PAYMENT' if allocated_total > Decimal('0.00') else 'CREDIT_ADVANCE'
    desc = f"Payment {payment_num} via {mode}"
    if alloc_desc_parts:
        desc += " -> " + ", ".join(alloc_desc_parts)
    if remaining_to_allocate > Decimal('0.00'):
        desc += f" (Advance Balance: Rs.{remaining_to_allocate:,.2f})"

    FranchiseLedgerEntry.objects.create(
        dealer=dealer,
        entry_date=pay_dt,
        entry_type=entry_type,
        reference_type='PAYMENT',
        reference_id=payment.id,
        document_number=ref_num or payment_num,
        description=desc,
        debit_amount=Decimal('0.00'),
        credit_amount=amount,
        running_balance=cp.current_outstanding,
        created_by=actor_clean,
    )

    try:
        from accounts.models import FranchiseNotification
        FranchiseNotification.objects.create(
            franchise=dealer,
            title='Payment Recorded on Account',
            message=f"Payment of Rs.{amount:,.2f} ({payment_num}) recorded. Current Outstanding: Rs.{cp.current_outstanding:,.2f}, Advance Credit: Rs.{cp.unallocated_advance:,.2f}.",
            notification_type='payment_approved',
            reference_id=payment.id,
        )
    except Exception:
        pass

    return payment, cp


@transaction.atomic
def allocate_franchise_payment_atomic(dealer, payment_id, allocations, actor=None):
    """
    Allocates part or all of an unallocated advance FranchisePayment to specific invoices.
    """
    payment = FranchisePayment.objects.select_for_update().get(id=payment_id, dealer=dealer)
    if payment.status != 'ACTIVE':
        raise ValidationError("Only active payments can be allocated.")
    if _q2(payment.unallocated_amount) <= Decimal('0.00'):
        raise ValidationError("This payment has no remaining unallocated advance balance.")
    if not isinstance(allocations, list) or not allocations:
        raise ValidationError("At least one invoice allocation is required.")

    actor_clean = actor if getattr(actor, 'is_authenticated', False) else None
    rem = _q2(payment.unallocated_amount)
    for item in allocations:
        inv_id = item.get('invoice_id')
        req_amt = _q2(item.get('amount'))
        if not inv_id or req_amt <= Decimal('0.00'):
            continue
        if req_amt > rem:
            raise ValidationError(f"Requested allocation Rs.{req_amt} exceeds unallocated balance Rs.{rem}.")
        inv = _locked_dealer_invoices_qs(dealer).filter(id=int(inv_id)).first()
        if not inv:
            raise ValidationError(f"Invoice #{inv_id} not found for dealer.")
        inv_bal = max(Decimal('0.00'), _q2(inv.grand_total) - _q2(inv.amount_paid))
        if req_amt > inv_bal:
            raise ValidationError(f"Allocation Rs.{req_amt} exceeds balance Rs.{inv_bal} on {inv.invoice_number}.")

        inv.amount_paid = _q2(inv.amount_paid) + req_amt
        if _q2(inv.grand_total) > Decimal('0.00') and (_q2(inv.grand_total) - inv.amount_paid) <= Decimal('0.05'):
            inv.amount_paid = _q2(inv.grand_total)
            inv.status = 'PAID'
        elif inv.amount_paid > Decimal('0.00'):
            inv.status = 'PARTIALLY_PAID'
        inv.save(update_fields=['amount_paid', 'status'])

        existing_alloc = FranchisePaymentAllocation.objects.filter(payment=payment, invoice=inv, is_reversed=False).first()
        if existing_alloc:
            existing_alloc.allocated_amount = _q2(existing_alloc.allocated_amount) + req_amt
            existing_alloc.save(update_fields=['allocated_amount'])
        else:
            FranchisePaymentAllocation.objects.create(
                payment=payment,
                invoice=inv,
                allocated_amount=req_amt,
                allocated_by=actor_clean,
                notes=str(item.get('notes') or f"Allocated from advance {payment.payment_number}"),
            )

        PaymentTransaction.objects.create(
            transaction_number=f"{payment.payment_number}-A{inv.id}-{PaymentTransaction.objects.count()+1}",
            invoice=inv,
            payment_method='CREDIT_ADJUSTMENT',
            amount_paid=req_amt,
            reference_number=payment.reference_number or payment.payment_number,
            payment_status='SUCCESS',
            received_by=actor_clean,
            notes=f"[FRANCHISE_LEDGER:{payment.payment_number}] Allocated from Advance {payment.payment_number}",
        )
        rem -= req_amt
        payment.allocated_amount = _q2(payment.allocated_amount) + req_amt

    payment.unallocated_amount = rem
    payment.save(update_fields=['allocated_amount', 'unallocated_amount'])
    cp = recalculate_dealer_financials(dealer)
    return payment, cp


@transaction.atomic
def reverse_franchise_payment_atomic(dealer, payment_id, reason, actor=None):
    """
    Auditable reversal of a FranchisePayment. Restores invoice outstanding balances
    and writes a REVERSAL debit entry into FranchiseLedgerEntry.
    """
    payment = FranchisePayment.objects.select_for_update().get(id=payment_id, dealer=dealer)
    if payment.status == 'REVERSED':
        raise ValidationError("This payment is already reversed.")
    clean_reason = str(reason or '').strip()
    if not clean_reason:
        raise ValidationError("Reversal reason is mandatory for audit compliance.")

    actor_clean = actor if getattr(actor, 'is_authenticated', False) else None
    allocs = list(payment.allocations.filter(is_reversed=False).select_related('invoice'))
    for alloc in allocs:
        inv = Invoice.objects.select_for_update().get(id=alloc.invoice_id)
        inv.amount_paid = max(Decimal('0.00'), _q2(inv.amount_paid) - _q2(alloc.allocated_amount))
        if inv.amount_paid <= Decimal('0.00'):
            inv.status = 'UNPAID'
        elif inv.amount_paid < _q2(inv.grand_total):
            inv.status = 'PARTIALLY_PAID'
        inv.save(update_fields=['amount_paid', 'status'])

        alloc.is_reversed = True
        alloc.save(update_fields=['is_reversed'])

        PaymentTransaction.objects.filter(
            invoice=inv,
            notes__contains=payment.payment_number,
            payment_status='SUCCESS',
        ).update(payment_status='REJECTED')

    payment.status = 'REVERSED'
    payment.reversed_at = timezone.now()
    payment.reversed_by = actor_clean
    payment.reversal_reason = clean_reason
    payment.unallocated_amount = Decimal('0.00')
    payment.save()

    cp = recalculate_dealer_financials(dealer)
    FranchiseLedgerEntry.objects.create(
        dealer=dealer,
        entry_date=timezone.now(),
        entry_type='REVERSAL',
        reference_type='PAYMENT',
        reference_id=payment.id,
        document_number=payment.payment_number,
        description=f"Payment Reversal ({payment.payment_number}): {clean_reason}",
        debit_amount=payment.amount,
        credit_amount=Decimal('0.00'),
        running_balance=cp.current_outstanding,
        created_by=actor_clean,
    )
    return payment, cp


@transaction.atomic
def create_franchise_ledger_adjustment_atomic(dealer, adjustment_type, amount, reason, reference='', invoice_id=None, actor=None):
    """
    Records an auditable ADJUSTMENT_CREDIT (credit note / waiver) or ADJUSTMENT_DEBIT
    (debit note / late fee / opening adjustment) for a franchise account.
    """
    amt = _q2(amount)
    if amt <= Decimal('0.00'):
        raise ValidationError("Adjustment amount must be greater than zero.")
    clean_reason = str(reason or '').strip()
    if not clean_reason:
        raise ValidationError("Adjustment reason is required.")

    actor_clean = actor if getattr(actor, 'is_authenticated', False) else None
    adj_type = 'ADJUSTMENT_CREDIT' if 'CREDIT' in str(adjustment_type).upper() else 'ADJUSTMENT_DEBIT'
    inv = None
    if invoice_id:
        inv = _locked_dealer_invoices_qs(dealer).filter(id=int(invoice_id)).first()
        if not inv:
            raise ValidationError(f"Invoice #{invoice_id} does not belong to {dealer.business_name}.")
        if adj_type == 'ADJUSTMENT_CREDIT':
            inv.amount_paid = min(_q2(inv.grand_total), _q2(inv.amount_paid) + amt)
            if _q2(inv.grand_total) - inv.amount_paid <= Decimal('0.05'):
                inv.amount_paid = _q2(inv.grand_total)
                inv.status = 'PAID'
            elif inv.amount_paid > Decimal('0.00'):
                inv.status = 'PARTIALLY_PAID'
            inv.save(update_fields=['amount_paid', 'status'])
        else:
            inv.grand_total = _q2(inv.grand_total) + amt
            if inv.amount_paid < inv.grand_total:
                inv.status = 'PARTIALLY_PAID' if inv.amount_paid > Decimal('0.00') else 'UNPAID'
            inv.save(update_fields=['grand_total', 'status'])

    cp = recalculate_dealer_financials(dealer)
    ref_num = reference or f"ADJ-{timezone.now().strftime('%Y%m%d%H%M%S')}"
    entry = FranchiseLedgerEntry.objects.create(
        dealer=dealer,
        entry_date=timezone.now(),
        entry_type=adj_type,
        reference_type='INVOICE' if inv else 'ADJUSTMENT',
        reference_id=inv.id if inv else None,
        document_number=ref_num,
        description=clean_reason,
        debit_amount=amt if adj_type == 'ADJUSTMENT_DEBIT' else Decimal('0.00'),
        credit_amount=amt if adj_type == 'ADJUSTMENT_CREDIT' else Decimal('0.00'),
        running_balance=cp.current_outstanding,
        created_by=actor_clean,
    )
    return entry, cp


def _dealer_contact_info(dealer):
    u = getattr(dealer, 'user', None)
    prof = getattr(u, 'profile', None) if u else None
    owner_name = (u.get_full_name() or u.username) if u else ''
    phone = getattr(prof, 'phone', '') if prof else ''
    email = u.email if u else ''
    state = (
        getattr(dealer, 'fssai_state', '')
        or (getattr(prof, 'state', '') if prof else '')
        or (getattr(prof, 'gst_state_name', '') if prof else '')
        or ''
    )
    return {
        'owner_name': owner_name,
        'phone': phone,
        'email': email,
        'state': state,
        'approval_status': getattr(dealer, 'status', 'approved'),
    }


def get_franchise_accounts_overview():
    """
    Returns financial overview across all registered franchises.
    """
    dealers = FranchiseProfile.objects.select_related('user', 'user__profile').all().order_by('business_name')
    rows = []
    totals = {
        'total_franchises': 0,
        'total_credit_limit': 0.0,
        'total_outstanding': 0.0,
        'total_unallocated_advance': 0.0,
        'total_overdue': 0.0,
    }
    today = timezone.now().date()
    from inventory.models import DealerStockRequest

    for d in dealers:
        cp = DealerCreditProfile.objects.filter(dealer=d).first()
        limit = _q2(cp.credit_limit) if cp else Decimal('0.00')
        out = _q2(cp.current_outstanding) if cp else Decimal('0.00')
        adv = _q2(cp.unallocated_advance) if cp else Decimal('0.00')
        avail = max(Decimal('0.00'), limit - out) if limit > Decimal('0.00') else Decimal('0.00')
        util = round(float((out / limit) * Decimal('100.00')), 2) if limit > Decimal('0.00') else 0.0

        invs = list(_dealer_invoices_qs(d))
        total_billed = sum((_q2(i.grand_total) for i in invs), Decimal('0.00'))
        total_paid = sum((_q2(i.amount_paid) for i in invs), Decimal('0.00'))
        unpaid_count = sum(1 for i in invs if i.status != 'PAID')
        overdue_amt = sum(
            (max(Decimal('0.00'), _q2(i.grand_total) - _q2(i.amount_paid))
             for i in invs if i.status != 'PAID' and i.due_date and i.due_date < today),
            Decimal('0.00'),
        )
        pending_orders = DealerStockRequest.objects.filter(dealer=d).exclude(
            status__in=['RECEIVED', 'COMPLETED', 'REJECTED', 'CANCELLED']
        ).count()

        info = _dealer_contact_info(d)
        rows.append({
            'dealer_id': d.id,
            'dealer_code': d.dealer_code,
            'business_name': d.business_name,
            'owner_name': info['owner_name'],
            'phone': info['phone'],
            'city': d.city,
            'state': info['state'],
            'gst_number': d.gst_number,
            'approval_status': info['approval_status'],
            'credit_limit': float(limit),
            'current_outstanding': float(out),
            'available_credit': float(avail),
            'unallocated_advance': float(adv),
            'credit_utilization_percent': util,
            'credit_status': cp.credit_status if cp else 'GOOD_STANDING',
            'payment_terms_days': cp.payment_terms_days if cp else 15,
            'last_payment_date': cp.last_payment_date.isoformat() if (cp and cp.last_payment_date) else None,
            'total_billed': float(total_billed),
            'total_paid': float(total_paid),
            'unpaid_invoices_count': unpaid_count,
            'overdue_amount': float(overdue_amt),
            'pending_orders_count': pending_orders,
        })
        totals['total_franchises'] += 1
        totals['total_credit_limit'] += float(limit)
        totals['total_outstanding'] += float(out)
        totals['total_unallocated_advance'] += float(adv)
        totals['total_overdue'] += float(overdue_amt)

    return {'summary': totals, 'franchises': rows}


def get_franchise_account_detail(dealer, start_date=None, end_date=None):
    """
    Returns full 5-tab Franchise Account cockpit payload.
    """
    from billing.services import get_dealer_aging_report
    from inventory.models import DealerStockRequest
    from inventory.serializers import DealerStockRequestSerializer

    cp, _ = DealerCreditProfile.objects.get_or_create(dealer=dealer)
    aging = get_dealer_aging_report(dealer.id)
    invs = list(_dealer_invoices_qs(dealer).prefetch_related('payments').order_by('-issued_at', '-id'))
    orders = list(
        DealerStockRequest.objects.filter(dealer=dealer)
        .select_related('product', 'dealer', 'invoice')
        .prefetch_related('allocations__production_batch', 'status_history__changed_by')
        .order_by('-created_at')
    )
    fpayments = list(
        FranchisePayment.objects.filter(dealer=dealer)
        .prefetch_related('allocations__invoice', 'recorded_by')
        .order_by('-payment_date', '-id')
    )
    audits = list(
        FranchiseCreditLimitAudit.objects.filter(dealer=dealer)
        .select_related('changed_by')
        .order_by('-changed_at')[:30]
    )

    total_billed = sum((_q2(i.grand_total) for i in invs), Decimal('0.00'))
    total_paid = sum((_q2(i.amount_paid) for i in invs), Decimal('0.00'))

    persisted_entries = list(
        FranchiseLedgerEntry.objects.filter(dealer=dealer)
        .select_related('created_by')
        .order_by('entry_date', 'id')
    )
    logged_inv_ids = {
        e.reference_id
        for e in persisted_entries
        if e.reference_type == 'INVOICE' and e.reference_id and e.entry_type == 'DEBIT_INVOICE'
    }

    raw_rows = []
    for e in persisted_entries:
        raw_rows.append({
            'id': f"L-{e.id}",
            'date': e.entry_date.isoformat(),
            'entry_type': e.entry_type,
            'reference_number': e.document_number,
            'description': e.description,
            'debit': float(e.debit_amount),
            'credit': float(e.credit_amount),
            'invoice_id': e.reference_id if e.reference_type == 'INVOICE' else None,
            'payment_id': e.reference_id if e.reference_type == 'PAYMENT' else None,
            'actor': (e.created_by.get_full_name() or e.created_by.username) if e.created_by else 'System',
        })

    for inv in invs:
        if inv.id not in logged_inv_ids:
            raw_rows.append({
                'id': f"INV-{inv.id}",
                'date': inv.issued_at.isoformat() if inv.issued_at else timezone.now().isoformat(),
                'entry_type': 'DEBIT_INVOICE',
                'reference_number': inv.invoice_number,
                'description': f"Wholesale Invoice {inv.invoice_number}",
                'debit': float(_q2(inv.grand_total)),
                'credit': 0.0,
                'invoice_id': inv.id,
                'payment_id': None,
                'actor': 'System',
            })
        for p in inv.payments.filter(payment_status='SUCCESS'):
            if '[FRANCHISE_LEDGER:' in (p.notes or ''):
                continue
            raw_rows.append({
                'id': f"PTXN-{p.id}",
                'date': p.payment_date.isoformat() if p.payment_date else timezone.now().isoformat(),
                'entry_type': 'CREDIT_PAYMENT',
                'reference_number': p.transaction_number,
                'description': f"Payment ({p.payment_method}) for {inv.invoice_number}",
                'debit': 0.0,
                'credit': float(_q2(p.amount_paid)),
                'invoice_id': inv.id,
                'payment_id': None,
                'actor': (p.received_by.get_full_name() or p.received_by.username) if p.received_by else 'System',
            })

    raw_rows.sort(key=lambda r: (r['date'] or '', r['id']))

    sd = None
    ed = None
    if start_date:
        try:
            sd = datetime.date.fromisoformat(str(start_date)[:10])
        except Exception:
            sd = None
    if end_date:
        try:
            ed = datetime.date.fromisoformat(str(end_date)[:10])
        except Exception:
            ed = None

    running = Decimal('0.00')
    opening_balance = Decimal('0.00')
    filtered_rows = []
    period_debits = Decimal('0.00')
    period_credits = Decimal('0.00')

    for r in raw_rows:
        d_val = _q2(r['debit'])
        c_val = _q2(r['credit'])
        r_date = None
        if r['date']:
            try:
                r_date = datetime.date.fromisoformat(r['date'][:10])
            except Exception:
                r_date = None

        if sd and r_date and r_date < sd:
            running += d_val - c_val
            opening_balance = running
            continue
        if ed and r_date and r_date > ed:
            continue

        running += d_val - c_val
        period_debits += d_val
        period_credits += c_val
        r_copy = dict(r)
        r_copy['running_balance'] = float(running)
        filtered_rows.append(r_copy)

    info = _dealer_contact_info(dealer)
    return {
        'dealer': {
            'id': dealer.id,
            'dealer_code': dealer.dealer_code,
            'business_name': dealer.business_name,
            'owner_name': info['owner_name'],
            'phone': info['phone'],
            'email': info['email'],
            'city': dealer.city,
            'state': info['state'],
            'address': dealer.address,
            'gst_number': dealer.gst_number,
            'approval_status': info['approval_status'],
        },
        'summary': {
            'credit_limit': float(_q2(cp.credit_limit)),
            'current_outstanding': float(_q2(cp.current_outstanding)),
            'unallocated_advance': float(_q2(cp.unallocated_advance)),
            'available_credit': float(max(Decimal('0.00'), _q2(cp.credit_limit) - _q2(cp.current_outstanding))),
            'credit_utilization_percent': round(
                float((_q2(cp.current_outstanding) / _q2(cp.credit_limit)) * Decimal('100.00')), 2
            ) if _q2(cp.credit_limit) > Decimal('0.00') else 0.0,
            'credit_status': cp.credit_status,
            'payment_terms_days': cp.payment_terms_days,
            'last_payment_date': cp.last_payment_date.isoformat() if cp.last_payment_date else None,
            'total_billed': float(total_billed),
            'total_paid': float(total_paid),
            'aging': {k: float(v) if isinstance(v, Decimal) else v for k, v in aging.items()},
        },
        'orders': DealerStockRequestSerializer(orders, many=True).data,
        'invoices': [
            {
                'id': inv.id,
                'invoice_number': inv.invoice_number,
                'stock_request_id': inv.stock_request_id,
                'request_number': inv.stock_request.request_number if inv.stock_request else '',
                'issued_at': inv.issued_at.isoformat() if inv.issued_at else '',
                'due_date': inv.due_date.isoformat() if inv.due_date else '',
                'subtotal': float(_q2(inv.subtotal)),
                'tax_rate': float(_q2(inv.tax_rate)),
                'cgst_amount': float(_q2(inv.cgst_amount)),
                'sgst_amount': float(_q2(inv.sgst_amount)),
                'igst_amount': float(_q2(inv.igst_amount)),
                'grand_total': float(_q2(inv.grand_total)),
                'amount_paid': float(_q2(inv.amount_paid)),
                'outstanding_balance': float(max(Decimal('0.00'), _q2(inv.grand_total) - _q2(inv.amount_paid))),
                'status': inv.status,
            }
            for inv in invs
        ],
        'payments': [
            {
                'id': fp.id,
                'payment_number': fp.payment_number,
                'amount': float(_q2(fp.amount)),
                'allocated_amount': float(_q2(fp.allocated_amount)),
                'unallocated_amount': float(_q2(fp.unallocated_amount)),
                'payment_method': fp.payment_mode,
                'payment_mode': fp.payment_mode,
                'reference_number': fp.reference_number,
                'payment_date': fp.payment_date.isoformat(),
                'status': fp.status,
                'reversal_reason': fp.reversal_reason,
                'notes': fp.remarks,
                'remarks': fp.remarks,
                'recorded_by': (fp.recorded_by.get_full_name() or fp.recorded_by.username) if fp.recorded_by else 'Admin',
                'allocations': [
                    {
                        'invoice_id': al.invoice_id,
                        'invoice_number': al.invoice.invoice_number,
                        'allocated_amount': float(_q2(al.allocated_amount)),
                        'is_reversed': al.is_reversed,
                    }
                    for al in fp.allocations.filter(is_reversed=False)
                ],
            }
            for fp in fpayments
        ],
        'credit_audits': [
            {
                'id': a.id,
                'old_credit_limit': float(_q2(a.old_limit)),
                'new_credit_limit': float(_q2(a.new_limit)),
                'old_payment_terms_days': a.old_terms_days,
                'new_payment_terms_days': a.new_terms_days,
                'old_status': a.old_status,
                'new_status': a.new_status,
                'reason': a.notes,
                'changed_by': (a.changed_by.get_full_name() or a.changed_by.username) if a.changed_by else 'Admin',
                'changed_at': a.changed_at.isoformat(),
            }
            for a in audits
        ],
        'ledger': {
            'opening_balance': float(opening_balance),
            'period_debits': float(period_debits),
            'period_credits': float(period_credits),
            'closing_balance': float(running),
            'entries': filtered_rows,
        },
    }


def export_franchise_statement(dealer, fmt='csv', start_date=None, end_date=None):
    """
    Exports chronological Franchise Account Statement as CSV bytes or A4 PDF bytes.
    """
    detail = get_franchise_account_detail(dealer, start_date=start_date, end_date=end_date)
    ledger = detail['ledger']
    summary = detail['summary']

    if str(fmt).lower() == 'csv':
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(['Franchise Account Statement', dealer.business_name, dealer.dealer_code])
        writer.writerow(['Date Range', start_date or 'All', 'To', end_date or 'Today'])
        writer.writerow(['Credit Limit', summary['credit_limit'], 'Current Outstanding', summary['current_outstanding'], 'Unallocated Advance', summary['unallocated_advance']])
        writer.writerow([])
        writer.writerow(['Date', 'Type', 'Reference', 'Description', 'Debit (INR)', 'Credit (INR)', 'Running Balance (INR)', 'Recorded By'])
        for row in ledger['entries']:
            writer.writerow([
                (row.get('date') or '')[:10],
                row.get('entry_type') or '',
                row.get('reference_number') or '',
                row.get('description') or '',
                f"{row.get('debit', 0):.2f}",
                f"{row.get('credit', 0):.2f}",
                f"{row.get('running_balance', 0):.2f}",
                row.get('actor') or 'System',
            ])
        writer.writerow([])
        writer.writerow(['Opening Balance', f"{ledger['opening_balance']:.2f}", 'Total Debits', f"{ledger['period_debits']:.2f}", 'Total Credits', f"{ledger['period_credits']:.2f}", 'Closing Balance', f"{ledger['closing_balance']:.2f}"])
        return buf.getvalue().encode('utf-8'), 'text/csv', f"{dealer.dealer_code}_statement.csv"

    from chat.quotation_pdf_services import _PDFPageCanvas, _wrap_to_width, _fmt_money
    from billing.models import CompanyBillingProfile

    company = CompanyBillingProfile.objects.filter(is_configured=True).first() or CompanyBillingProfile.objects.first()
    company_name = (company.trade_name if company and company.trade_name else (company.legal_name if company and company.legal_name else 'Shivnath Packaged Drinking Water')).strip()

    canvas = _PDFPageCanvas()

    def _draw_header(c):
        c.rect(0, 770, 595, 72, fill_rgb=(0.06, 0.24, 0.56))
        c.text(36, 814, company_name, size=15, bold=True, rgb=(1, 1, 1))
        c.text(36, 796, 'FRANCHISE ACCOUNT LEDGER & STATEMENT', size=10, bold=True, rgb=(0.76, 0.88, 1))
        c.text(359, 814, f"Code: {dealer.dealer_code}", size=10, bold=True, rgb=(1, 1, 1), align='right', box_w=200)
        c.text(359, 796, f"Generated: {timezone.now().strftime('%d %b %Y')}", size=8.5, rgb=(0.82, 0.90, 1), align='right', box_w=200)
        c.y = 750.0

    def _draw_table_header(c):
        c.rect(36, c.y - 22, 523, 22, fill_rgb=(0.08, 0.22, 0.48))
        c.text(42, c.y - 15, 'Date', size=8, bold=True, rgb=(1, 1, 1))
        c.text(104, c.y - 15, 'Ref / Type', size=8, bold=True, rgb=(1, 1, 1))
        c.text(200, c.y - 15, 'Description', size=8, bold=True, rgb=(1, 1, 1))
        c.text(345, c.y - 15, 'Debit', size=8, bold=True, rgb=(1, 1, 1), align='right', box_w=65)
        c.text(415, c.y - 15, 'Credit', size=8, bold=True, rgb=(1, 1, 1), align='right', box_w=65)
        c.text(485, c.y - 15, 'Balance', size=8, bold=True, rgb=(1, 1, 1), align='right', box_w=68)
        c.y -= 22

    def _cont_page(c):
        _draw_header(c)
        _draw_table_header(c)

    _draw_header(canvas)
    d_info = _dealer_contact_info(dealer)
    canvas.rect(36, canvas.y - 68, 523, 68, fill_rgb=(0.96, 0.98, 1.0), stroke_rgb=(0.82, 0.87, 0.94))
    canvas.text(46, canvas.y - 16, f"Franchise: {dealer.business_name} ({d_info['owner_name'] or dealer.dealer_code})", size=9.5, bold=True, rgb=(0.1, 0.14, 0.22))
    canvas.text(46, canvas.y - 30, f"GSTIN: {dealer.gst_number or 'N/A'}   |   Phone: {d_info['phone'] or 'N/A'}", size=8.5, rgb=(0.3, 0.35, 0.45))
    canvas.text(46, canvas.y - 44, f"Credit Limit: INR {_fmt_money(summary['credit_limit'])}   |   Outstanding: INR {_fmt_money(summary['current_outstanding'])}   |   Advance Credit: INR {_fmt_money(summary['unallocated_advance'])}", size=8.5, bold=True, rgb=(0.06, 0.24, 0.56))
    canvas.text(46, canvas.y - 58, f"Period: {start_date or 'Beginning'} to {end_date or 'Today'}   |   Opening: INR {_fmt_money(ledger['opening_balance'])}   |   Closing: INR {_fmt_money(ledger['closing_balance'])}", size=8, rgb=(0.25, 0.3, 0.4))
    canvas.y -= 84

    _draw_table_header(canvas)
    for idx, row in enumerate(ledger['entries']):
        desc_lines = _wrap_to_width(row.get('description') or '', 140, font_size=8.0, bold=False) or ['']
        row_h = max(20.0, len(desc_lines[:3]) * 10.5 + 8.0)
        canvas.ensure_space(row_h, _cont_page)
        bg = (0.985, 0.99, 0.998) if idx % 2 else (1, 1, 1)
        canvas.rect(36, canvas.y - row_h, 523, row_h, fill_rgb=bg, stroke_rgb=(0.88, 0.91, 0.95), line_w=0.5)
        canvas.text(42, canvas.y - 13, (row.get('date') or '')[:10], size=8)
        canvas.text(104, canvas.y - 13, (row.get('reference_number') or '')[:16], size=8, bold=True)
        ty = canvas.y - 13
        for dl in desc_lines[:3]:
            canvas.text(200, ty, dl, size=7.8, rgb=(0.2, 0.25, 0.35))
            ty -= 10.5
        if row.get('debit', 0) > 0:
            canvas.text(345, canvas.y - 13, _fmt_money(row['debit']), size=8, rgb=(0.75, 0.15, 0.15), align='right', box_w=65)
        if row.get('credit', 0) > 0:
            canvas.text(415, canvas.y - 13, _fmt_money(row['credit']), size=8, rgb=(0.08, 0.50, 0.22), align='right', box_w=65)
        canvas.text(485, canvas.y - 13, _fmt_money(row.get('running_balance', 0)), size=8, bold=True, align='right', box_w=68)
        canvas.y -= row_h

    pdf_bytes = canvas.build_bytes(f"{company_name} | Franchise Account Statement ({dealer.dealer_code})")
    return pdf_bytes, 'application/pdf', f"{dealer.dealer_code}_statement.pdf"
