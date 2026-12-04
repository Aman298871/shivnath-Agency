import uuid
from decimal import Decimal
from django.db import transaction
from django.utils import timezone

from billing.models import Invoice, PaymentTransaction, PaymentStatusHistory


def log_payment_status_history(
    *,
    order=None,
    invoice=None,
    stock_request=None,
    transaction_obj=None,
    old_status='',
    new_status='',
    amount=Decimal('0.00'),
    remaining_balance=Decimal('0.00'),
    changed_by=None,
    notes='',
):
    """Records an immutable entry in the separate PaymentStatusHistory timeline."""
    actor = changed_by if (changed_by and getattr(changed_by, 'is_authenticated', False)) else None
    return PaymentStatusHistory.objects.create(
        order=order,
        invoice=invoice,
        stock_request=stock_request,
        transaction=transaction_obj,
        old_status=str(old_status or ''),
        new_status=str(new_status or ''),
        amount=Decimal(str(amount or '0.00')),
        remaining_balance=Decimal(str(remaining_balance or '0.00')),
        changed_by=actor,
        notes=notes or '',
    )


def _compute_order_remaining_balance(order, invoice=None):
    if invoice is not None:
        return max(Decimal('0.00'), Decimal(str(invoice.grand_total or '0.00')) - Decimal(str(invoice.amount_paid or '0.00')))
    grand_total = Decimal(str(getattr(order, 'grand_total', 0) or getattr(order, 'amount', 0) or '0.00'))
    return grand_total


@transaction.atomic
def record_gateway_payment_atomic(
    *,
    order,
    razorpay_order_id='',
    razorpay_payment_id='',
    razorpay_signature='',
    amount_paid=None,
    payment_method='RAZORPAY',
    actor=None,
    notes='',
    idempotency_key=None,
):
    """
    Idempotently records a backend-verified payment (webhook or HMAC-verified capture),
    updates Invoice + Order.payment_status, and logs PaymentStatusHistory without mutating Order.status.
    """
    from billing.services import generate_invoice_for_order

    if idempotency_key:
        existing_idem = PaymentTransaction.objects.filter(idempotency_key=idempotency_key).first()
        if existing_idem:
            return existing_idem, True

    if razorpay_payment_id:
        existing_ref = PaymentTransaction.objects.filter(
            reference_number=razorpay_payment_id,
            transaction_type='PAYMENT',
            payment_status='SUCCESS',
        ).first()
        if existing_ref:
            return existing_ref, True

    inv = getattr(order, 'invoice', None)
    if not inv:
        inv = generate_invoice_for_order(order)

    order_total = Decimal(str(inv.grand_total if inv else (order.grand_total or order.amount or '0.00')))
    paid_dec = Decimal(str(amount_paid)) if amount_paid is not None else order_total
    if paid_dec <= Decimal('0.00'):
        raise ValueError("Payment amount must be greater than zero.")

    old_ps = order.payment_status or 'pending'

    txn = PaymentTransaction.objects.create(
        transaction_number=f"TXN-RZP-{order.id}-{uuid.uuid4().hex[:6].upper()}",
        invoice=inv,
        payment_method=payment_method,
        transaction_type='PAYMENT',
        amount_paid=paid_dec,
        reference_number=razorpay_payment_id or f"rzp_{order.id}_{uuid.uuid4().hex[:8]}",
        razorpay_order_id=razorpay_order_id or order.razorpay_order_id or '',
        razorpay_payment_id=razorpay_payment_id or '',
        razorpay_signature=razorpay_signature or '',
        payment_status='SUCCESS',
        received_by=actor if getattr(actor, 'is_authenticated', False) else order.created_by,
        idempotency_key=idempotency_key,
        notes=notes or 'Verified payment recorded.',
    )

    if inv:
        new_paid = Decimal(str(inv.amount_paid or '0.00')) + paid_dec
        if inv.grand_total > Decimal('0.00') and (
            new_paid >= inv.grand_total or (inv.grand_total - new_paid) <= Decimal('0.05')
        ):
            inv.amount_paid = inv.grand_total
            inv.status = 'PAID'
        else:
            inv.amount_paid = new_paid
            inv.status = 'PARTIALLY_PAID'
        inv.save(update_fields=['amount_paid', 'status'])

    remaining = _compute_order_remaining_balance(order, inv)
    new_ps = 'paid' if remaining <= Decimal('0.05') else 'partial'

    order.payment_status = new_ps
    order.payment_mode = payment_method
    if razorpay_order_id:
        order.razorpay_order_id = razorpay_order_id
    if razorpay_payment_id:
        order.razorpay_payment_id = razorpay_payment_id
    if razorpay_signature:
        order.razorpay_signature = razorpay_signature
    order.save(update_fields=[
        'payment_status',
        'payment_mode',
        'razorpay_order_id',
        'razorpay_payment_id',
        'razorpay_signature',
        'updated_at',
    ])

    log_payment_status_history(
        order=order,
        invoice=inv,
        transaction_obj=txn,
        old_status=old_ps,
        new_status=new_ps,
        amount=paid_dec,
        remaining_balance=remaining,
        changed_by=actor or order.created_by,
        notes=notes or f"Payment of ₹{paid_dec} verified ({payment_method}).",
    )
    return txn, False


@transaction.atomic
def record_gateway_payment_failure_atomic(
    *,
    order,
    razorpay_order_id='',
    razorpay_payment_id='',
    error_desc='Payment failed at gateway',
    idempotency_key=None,
):
    """Idempotently records a payment failure without marking the order paid or altering order.status."""
    from billing.services import generate_invoice_for_order

    if order.payment_status == 'paid':
        return None, True

    if idempotency_key:
        existing_idem = PaymentTransaction.objects.filter(idempotency_key=idempotency_key).first()
        if existing_idem:
            return existing_idem, True

    ref = razorpay_payment_id or f"fail_{order.id}_{razorpay_order_id or 'na'}"
    existing_ref = PaymentTransaction.objects.filter(
        reference_number=ref,
        payment_status='FAILED',
    ).first()
    if existing_ref:
        return existing_ref, True

    inv = getattr(order, 'invoice', None) or generate_invoice_for_order(order)
    old_ps = order.payment_status or 'pending'

    txn = PaymentTransaction.objects.create(
        transaction_number=f"TXN-FAIL-{order.id}-{uuid.uuid4().hex[:6].upper()}",
        invoice=inv,
        payment_method='RAZORPAY',
        transaction_type='PAYMENT',
        amount_paid=Decimal('0.00'),
        reference_number=ref,
        razorpay_order_id=razorpay_order_id or order.razorpay_order_id or '',
        razorpay_payment_id=razorpay_payment_id or '',
        payment_status='FAILED',
        idempotency_key=idempotency_key,
        notes=f"Payment failed: {error_desc}",
    )

    order.payment_status = 'failed'
    order.save(update_fields=['payment_status', 'updated_at'])

    remaining = _compute_order_remaining_balance(order, inv)
    log_payment_status_history(
        order=order,
        invoice=inv,
        transaction_obj=txn,
        old_status=old_ps,
        new_status='failed',
        amount=Decimal('0.00'),
        remaining_balance=remaining,
        notes=f"Payment failed: {error_desc}",
    )
    return txn, False


@transaction.atomic
def process_order_refund_atomic(
    *,
    order,
    refund_amount,
    refund_reason='',
    refund_reference='',
    actor=None,
    idempotency_key=None,
    mark_initiated_only=False,
    parent_transaction=None,
):
    """
    Records a refund or refund initiation for an Order's Invoice.
    Updates payment_status (refund_initiated / partially_refunded / refunded) and Invoice.amount_paid,
    and logs PaymentStatusHistory WITHOUT rewriting Order.status or OrderStatusHistory.
    """
    inv = getattr(order, 'invoice', None)
    if not inv:
        raise ValueError("No invoice exists for this order to refund.")

    if idempotency_key:
        existing = PaymentTransaction.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            return existing, True

    if refund_reference:
        existing_ref = PaymentTransaction.objects.filter(
            refund_reference=refund_reference,
            transaction_type='REFUND',
        ).first()
        if existing_ref:
            return existing_ref, True

    refund_dec = Decimal(str(refund_amount))
    if refund_dec <= Decimal('0.00'):
        raise ValueError("Refund amount must be greater than zero.")

    # Calculate total confirmed payments vs already completed refunds
    successful_paid = sum(
        (t.amount_paid for t in inv.payments.filter(transaction_type='PAYMENT', payment_status='SUCCESS')),
        Decimal('0.00'),
    )
    already_refunded = sum(
        (t.refund_amount for t in inv.payments.filter(transaction_type='REFUND', payment_status='REFUNDED')),
        Decimal('0.00'),
    )
    refundable_balance = max(Decimal('0.00'), successful_paid - already_refunded)
    if refundable_balance <= Decimal('0.00') and inv.amount_paid > Decimal('0.00'):
        refundable_balance = Decimal(str(inv.amount_paid))

    if refund_dec > refundable_balance:
        raise ValueError(
            f"Refund amount (₹{refund_dec}) exceeds refundable paid amount (₹{refundable_balance})."
        )

    old_ps = order.payment_status or 'paid'
    now = timezone.now()
    txn_status = 'REFUND_INITIATED' if mark_initiated_only else 'REFUNDED'

    txn = PaymentTransaction.objects.create(
        transaction_number=f"REF-{order.id}-{uuid.uuid4().hex[:6].upper()}",
        invoice=inv,
        payment_method=order.payment_mode or 'RAZORPAY',
        transaction_type='REFUND',
        amount_paid=Decimal('0.00'),
        refund_amount=refund_dec,
        refund_reason=refund_reason or 'Order refund processed',
        refunded_at=None if mark_initiated_only else now,
        refund_reference=refund_reference or f"RFD-{order.id}-{uuid.uuid4().hex[:8].upper()}",
        reference_number=refund_reference or f"RFD-{order.id}-{uuid.uuid4().hex[:8].upper()}",
        parent_transaction=parent_transaction,
        payment_status=txn_status,
        received_by=actor if getattr(actor, 'is_authenticated', False) else None,
        idempotency_key=idempotency_key,
        notes=refund_reason or ('Refund initiated' if mark_initiated_only else 'Refund completed'),
    )

    if mark_initiated_only:
        new_ps = 'refund_initiated'
    else:
        new_already_refunded = already_refunded + refund_dec
        net_paid = max(Decimal('0.00'), successful_paid - new_already_refunded)
        inv.amount_paid = net_paid
        if net_paid <= Decimal('0.00'):
            inv.status = 'UNPAID'
            new_ps = 'refunded'
        else:
            inv.status = 'PARTIALLY_PAID'
            new_ps = 'partially_refunded'
        inv.save(update_fields=['amount_paid', 'status'])

    order.payment_status = new_ps
    order.save(update_fields=['payment_status', 'updated_at'])

    remaining = _compute_order_remaining_balance(order, inv)
    log_payment_status_history(
        order=order,
        invoice=inv,
        transaction_obj=txn,
        old_status=old_ps,
        new_status=new_ps,
        amount=refund_dec,
        remaining_balance=remaining,
        changed_by=actor,
        notes=f"{'Refund initiated' if mark_initiated_only else 'Refunded'} ₹{refund_dec}: {refund_reason or 'Admin/Gateway refund'}",
    )
    return txn, False
