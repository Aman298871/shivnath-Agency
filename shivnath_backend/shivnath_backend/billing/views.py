from accounts.fcm_services import logger
from django.db import models
from django.utils import timezone
import datetime
from decimal import Decimal
from django.http import HttpResponse
from rest_framework import generics, status, views, permissions, renderers
from rest_framework.response import Response
from django.shortcuts import get_object_or_404
from accounts.permissions import IsAdminRole, DenyStockManager

from billing.models import (
    CompanyBillingProfile,
    DealerCreditProfile,
    Invoice,
    PaymentTransaction,
    GSTConfigurationAuditLog,
    FranchiseLedgerEntry,
    FranchiseCreditLimitAudit,
)
from billing.serializers import (
    CompanyBillingProfileSerializer,
    DealerCreditProfileSerializer,
    InvoiceSerializer,
    PaymentTransactionSerializer,
    GSTConfigurationAuditLogSerializer,
)
from billing.services import (
    record_payment_transaction,
    submit_payment_for_verification,
    verify_payment_transaction,
    reject_payment_transaction,
    _process_payment_verification,
    get_dealer_aging_report,
    get_dealer_account_statement,
    get_dealer_stock_payment_reconciliation,
)
from billing.tax_calculator import (
    calculate_order_tax_and_totals,
    get_active_gst_config,
    resolve_is_intra_state,
)



class InvoiceListAPIView(generics.ListAPIView):
    serializer_class = InvoiceSerializer
    permission_classes = [permissions.IsAuthenticated, DenyStockManager]

    def get_queryset(self):
        user = self.request.user
        if not user.is_active or getattr(getattr(user, 'profile', None), 'status', 'active') != 'active':
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Your account is deactivated or suspended. Access denied.")

        if hasattr(user, 'profile') and user.profile.role == 'stock_manager':
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Stock managers are forbidden from accessing financial invoices and billing.")

        qs = Invoice.objects.all().select_related(
            'order',
            'order__serving_franchise',
            'order__created_by',
            'stock_request',
            'stock_request__dealer'
        ).prefetch_related(
            'payments'
        ).order_by('-issued_at', '-id')

        # Role / Data Scoping

        if hasattr(user, 'profile') and user.profile.role == 'franchise':
            # Dealers see their purchase invoices and customer invoices they fulfilled
            dealer = getattr(user, 'franchise_profile', None)
            if dealer:
                qs = qs.filter(
                    models.Q(stock_request__dealer=dealer) |
                    models.Q(order__serving_franchise=dealer) |
                    models.Q(billed_to_name=dealer.business_name)
                )
            else:
                qs = qs.none()
        elif hasattr(user, 'profile') and user.profile.role == 'customer':
            qs = qs.filter(order__created_by=user)
        elif hasattr(user, 'profile') and user.profile.role == 'admin':
            if not (user.is_superuser or user.profile.role == 'super_admin'):
                from accounts.permissions import check_granular_permission
                if not check_granular_permission(user, 'billing', 'view'):
                    from rest_framework.exceptions import PermissionDenied
                    raise PermissionDenied("Permission Denied: Missing 'billing:view' privilege.")
            from accounts.scopes import apply_data_scope
            qs = apply_data_scope(qs, user, 'invoice')

        invoice_type = self.request.query_params.get('invoice_type') or self.request.query_params.get('type')
        if invoice_type:
            qs = qs.filter(invoice_type=invoice_type)

        status_param = self.request.query_params.get('status')
        if status_param:
            qs = qs.filter(status=status_param)

        return qs

    def post(self, request, *args, **kwargs):
        user = request.user
        role = getattr(getattr(user, 'profile', None), 'role', '')
        if not (user.is_superuser or user.is_staff or role in ['admin', 'super_admin']):
            return Response(
                {'success': False, 'message': 'Only administrators can create manual invoices.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        if not (user.is_superuser or role == 'super_admin'):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(user, 'billing', 'create'):
                return Response(
                    {'success': False, 'message': "Permission Denied: Missing 'billing:create' privilege."},
                    status=status.HTTP_403_FORBIDDEN,
                )

        billed_to_name = str(
            request.data.get('billed_to_name')
            or request.data.get('franchise_name')
            or request.data.get('customer_name')
            or ''
        ).strip()
        if not billed_to_name:
            return Response(
                {'success': False, 'message': 'Billed entity (franchise or customer name) is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            subtotal = Decimal(str(request.data.get('subtotal', 0)))
        except Exception:
            subtotal = Decimal('0.00')
        if subtotal <= Decimal('0.00'):
            return Response(
                {'success': False, 'message': 'Subtotal must be greater than zero.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        gst_cfg = get_active_gst_config()
        billing_profile = gst_cfg['profile']
        raw_gst = request.data.get('gst_percent') if request.data.get('gst_percent') is not None else request.data.get('tax_rate')
        if raw_gst is not None and str(raw_gst).strip() != '':
            try:
                gst_percent = Decimal(str(raw_gst))
            except Exception:
                gst_percent = gst_cfg['gst_rate']
        else:
            gst_percent = gst_cfg['gst_rate'] if gst_cfg['gst_enabled'] else Decimal('0.00')

        if gst_percent < Decimal('0.00') or gst_percent > Decimal('100.00'):
            return Response(
                {'success': False, 'message': 'GST percentage must be between 0 and 100.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            credit_days = max(0, int(request.data.get('credit_days') or 0))
        except Exception:
            credit_days = 0

        dealer_obj = None
        raw_dealer_id = request.data.get('dealer_id') or request.data.get('dealer') or request.data.get('franchise_id')
        if raw_dealer_id:
            dealer_obj = _resolve_dealer(request.user, raw_dealer_id)

        buyer_state = str(
            request.data.get('place_of_supply')
            or request.data.get('gst_state_name')
            or (getattr(dealer_obj, 'fssai_state', '') if dealer_obj else '')
            or (getattr(getattr(getattr(dealer_obj, 'user', None), 'profile', None), 'state', '') if dealer_obj else '')
            or ''
        ).strip()
        buyer_gstin = str(
            request.data.get('billed_to_gstin')
            or (getattr(dealer_obj, 'gst_number', '') if dealer_obj else '')
            or ''
        ).strip()
        is_intra_state = resolve_is_intra_state(billing_profile, buyer_state=buyer_state, buyer_gstin=buyer_gstin)

        calc = calculate_order_tax_and_totals(
            subtotal=subtotal,
            is_intra_state=is_intra_state,
            gst_rate=gst_percent,
            is_price_inclusive_gst=bool(request.data.get('is_price_inclusive_gst', False)),
            is_delivery_taxable=False,
            round_off_enabled=gst_cfg['round_off_enabled'],
            gst_enabled=(gst_percent > Decimal('0.00')),
        )

        gst_total = calc['total_tax']
        cgst_amt = calc['cgst_amount']
        sgst_amt = calc['sgst_amount']
        igst_amt = calc['igst_amount']
        round_off_amt = calc['round_off_amount']
        grand_total = calc['grand_total']

        order_obj = None
        order_ref = str(request.data.get('order_id') or request.data.get('order_number') or '').strip()
        if order_ref:
            from orders.models import Order
            clean_oid = order_ref.replace('ORD-', '').replace('#', '').strip()
            if clean_oid.isdigit():
                order_obj = Order.objects.filter(id=int(clean_oid)).first()

        invoice_type = request.data.get('invoice_type') or 'DEALER_PURCHASE_INVOICE'
        if invoice_type not in dict(Invoice.INVOICE_TYPE_CHOICES):
            invoice_type = 'DEALER_PURCHASE_INVOICE'

        due_date_val = None
        if request.data.get('due_date'):
            try:
                due_date_val = datetime.date.fromisoformat(str(request.data.get('due_date'))[:10])
            except Exception:
                due_date_val = None
        if not due_date_val:
            due_date_val = timezone.now().date() + datetime.timedelta(days=credit_days)

        import uuid as _uuid
        inv_number = str(request.data.get('invoice_number') or '').strip()
        if not inv_number:
            inv_number = f"INV-{timezone.now().strftime('%Y%m')}-{Invoice.objects.count() + 1:04d}-{str(_uuid.uuid4())[:4].upper()}"

        notes = str(request.data.get('notes') or '').strip()
        snapshot = {
            'manual_invoice': True,
            'credit_days': credit_days,
            'notes': notes,
            'gst_rate': float(calc['gst_rate']),
            'cgst_rate': float(calc['cgst_rate']),
            'sgst_rate': float(calc['sgst_rate']),
            'igst_rate': float(calc['igst_rate']),
            'cgst_amount': float(cgst_amt),
            'sgst_amount': float(sgst_amt),
            'igst_amount': float(igst_amt),
            'round_off_amount': float(round_off_amt),
            'is_intra_state': is_intra_state,
            'place_of_supply': buyer_state or (billing_profile.state_name if billing_profile else 'Chhattisgarh'),
        }

        invoice = Invoice.objects.create(
            invoice_number=inv_number,
            dealer=dealer_obj,
            order=order_obj,
            invoice_type=invoice_type,
            billed_to_name=billed_to_name,
            billed_to_gstin=buyer_gstin,
            billed_to_address=str(request.data.get('billed_to_address') or (getattr(dealer_obj, 'address', '') if dealer_obj else '') or '').strip(),
            subtotal=calc['subtotal'],
            taxable_amount=calc['taxable_amount'],
            tax_rate=calc['gst_rate'],
            cgst_rate=calc['cgst_rate'],
            sgst_rate=calc['sgst_rate'],
            igst_rate=calc['igst_rate'],
            cgst_amount=cgst_amt,
            sgst_amount=sgst_amt,
            igst_amount=igst_amt,
            round_off_amount=round_off_amt,
            grand_total=grand_total,
            amount_paid=Decimal('0.00'),
            is_gst_invoice=calc['gst_rate'] > Decimal('0.00'),
            place_of_supply=buyer_state or (billing_profile.state_name if billing_profile else 'Chhattisgarh'),
            due_date=due_date_val,
            financial_snapshot=snapshot,
            status='UNPAID',
        )
        if dealer_obj and invoice_type == 'DEALER_PURCHASE_INVOICE':
            from billing.models import DealerCreditProfile
            cp, _ = DealerCreditProfile.objects.get_or_create(dealer=dealer_obj)
            cp.current_outstanding = (cp.current_outstanding or Decimal('0.00')) + grand_total
            cp.save(update_fields=['current_outstanding', 'updated_at'])
            FranchiseLedgerEntry.objects.create(
                dealer=dealer_obj,
                entry_date=timezone.now(),
                entry_type='DEBIT_INVOICE',
                reference_type='INVOICE',
                reference_id=invoice.id,
                document_number=invoice.invoice_number,
                description=notes or f"Manual Invoice {invoice.invoice_number}",
                debit_amount=grand_total,
                credit_amount=Decimal('0.00'),
                running_balance=cp.current_outstanding,
                created_by=user,
            )
        return Response({
            'success': True,
            'message': f'Invoice {invoice.invoice_number} created successfully.',
            'invoice': InvoiceSerializer(invoice).data,
        }, status=status.HTTP_201_CREATED)


class InvoiceDetailAPIView(generics.RetrieveAPIView):
    serializer_class = InvoiceSerializer
    permission_classes = [permissions.IsAuthenticated, DenyStockManager]

    def get_queryset(self):
        user = self.request.user
        if not user.is_active or getattr(getattr(user, 'profile', None), 'status', 'active') != 'active':
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Your account is deactivated or suspended. Access denied.")

        if hasattr(user, 'profile') and user.profile.role == 'stock_manager':
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Stock managers are forbidden from accessing financial invoices and billing.")

        qs = Invoice.objects.all().select_related(
            'order',
            'order__serving_franchise',
            'order__created_by',
            'stock_request',
            'stock_request__dealer'
        ).prefetch_related(
            'payments'
        )

        if user.is_superuser or (hasattr(user, 'profile') and user.profile.role == 'super_admin'):
            return qs

        role = getattr(getattr(user, 'profile', None), 'role', 'customer')
        if role == 'customer':
            return qs.filter(order__created_by=user)
        elif role == 'franchise':
            dealer = getattr(user, 'franchise_profile', None)
            if dealer:
                return qs.filter(
                    models.Q(stock_request__dealer=dealer) |
                    models.Q(order__serving_franchise=dealer) |
                    models.Q(billed_to_name=dealer.business_name)
                )
            return qs.none()
        elif role in ['admin', 'sales_executive']:
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(user, 'billing', 'view'):
                from rest_framework.exceptions import PermissionDenied
                raise PermissionDenied("Permission Denied: Missing 'billing:view' privilege.")
            from accounts.scopes import apply_data_scope
            return apply_data_scope(qs, user, 'invoice')

        return qs.none()


class RecordPaymentAPIView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, invoice_id):
        user = request.user
        if hasattr(user, 'profile') and user.profile.role == 'stock_manager':
            return Response({'success': False, 'message': 'Stock managers cannot record invoice payments.'}, status=status.HTTP_403_FORBIDDEN)

        if not (user.is_superuser or (hasattr(user, 'profile') and user.profile.role in ['admin', 'super_admin'])):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(user, 'billing', 'edit'):
                return Response({'success': False, 'message': "Permission Denied: Missing 'billing:edit' privilege."}, status=status.HTTP_403_FORBIDDEN)

        if hasattr(user, 'profile') and user.profile.role == 'franchise' and not user.is_superuser:
            inv_obj = get_object_or_404(Invoice, id=invoice_id)
            fp = getattr(user, 'franchise_profile', None)
            ord_obj = getattr(inv_obj, 'order', None)
            if not fp or not ord_obj or ord_obj.serving_franchise_id != fp.id or getattr(ord_obj, 'order_source', '') in ('DIRECT_COMPANY', 'ADMIN_DIRECT', 'WEBSITE', 'WATER_WALLET', 'WATER_WALLET_REDEMPTION'):
                return Response({'success': False, 'message': 'Unauthorized to record payment for this invoice.'}, status=status.HTTP_403_FORBIDDEN)

        amount = request.data.get('amount')
        payment_method = request.data.get('payment_method', 'UPI')
        reference_number = request.data.get('reference_number', '')
        notes = request.data.get('notes', '')

        if not amount:
            return Response({'success': False, 'message': 'Amount is required.', 'error': 'Amount is required.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            txn = record_payment_transaction(
                invoice_id=invoice_id,
                amount_paid=amount,
                payment_method=payment_method,
                reference_number=reference_number,
                actor=request.user,
                notes=notes
            )
            is_pending = (txn.payment_status in ['PENDING', 'PENDING_VERIFICATION'])
            msg = 'Payment submitted. Awaiting Admin verification and approval.' if is_pending else 'Payment recorded and verified successfully.'
            
            from accounts.models import publish_system_event
            publish_system_event(
                event_type='payment.recorded',
                payload={
                    'invoice_id': invoice_id,
                    'amount': str(amount),
                    'payment_method': payment_method,
                    'payment_status': txn.payment_status,
                    'reference_number': reference_number,
                },
                target_scope='all',
                franchise_id=getattr(txn.invoice, 'franchise_id', None)
            )

            return Response({
                'success': True,
                'message': msg,
                'is_pending_verification': is_pending,
                'data': PaymentTransactionSerializer(txn).data
            }, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({'success': False, 'message': str(e), 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class VerifyPaymentAPIView(views.APIView):
    """
    Admin verifies funds receipt into company bank/cash account.
    Marks transaction SUCCESS, invoice PAID/PARTIAL, and deducts dealer credit profile.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, invoice_id):
        is_admin = (
            request.user.is_staff or 
            request.user.is_superuser or 
            (hasattr(request.user, 'profile') and request.user.profile.role in ['super_admin', 'admin'])
        )
        if not is_admin:
            return Response({
                'success': False,
                'message': 'Unauthorized. Only administrators can verify and approve payments.'
            }, status=status.HTTP_403_FORBIDDEN)

        if not (request.user.is_superuser or (hasattr(request.user, 'profile') and request.user.profile.role == 'super_admin')):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(request.user, 'billing', 'approve'):
                return Response({
                    'success': False,
                    'message': "Permission Denied: Missing 'billing:approve' privilege."
                }, status=status.HTTP_403_FORBIDDEN)

        try:
            txn = verify_payment_transaction(
                invoice_id=invoice_id,
                actor=request.user,
                notes=request.data.get('notes', '')
            )
            return Response({
                'success': True,
                'message': f'Payment of ₹{txn.amount_paid} verified and approved successfully. Dealer ledger updated.',
                'data': PaymentTransactionSerializer(txn).data
            })
        except Exception as e:
            return Response({'success': False, 'message': str(e), 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RejectPaymentAPIView(views.APIView):
    """
    Admin rejects unverified or fraudulent payment references.
    Reverts invoice back to UNPAID or PARTIALLY_PAID and notifies dealer.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, invoice_id):
        is_admin = (
            request.user.is_staff or 
            request.user.is_superuser or 
            (hasattr(request.user, 'profile') and request.user.profile.role in ['super_admin', 'admin'])
        )
        if not is_admin:
            return Response({
                'success': False,
                'message': 'Unauthorized. Only administrators can reject payments.'
            }, status=status.HTTP_403_FORBIDDEN)

        reason = request.data.get('reason', request.data.get('notes', 'Payment could not be verified in bank statement.'))
        try:
            txn = reject_payment_transaction(
                invoice_id=invoice_id,
                actor=request.user,
                rejection_reason=reason
            )
            return Response({
                'success': True,
                'message': 'Payment rejected. Dealer has been notified.',
                'data': PaymentTransactionSerializer(txn).data
            })
        except Exception as e:
            return Response({'success': False, 'message': str(e), 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


def _resolve_dealer(user, dealer_id):
    from accounts.models import FranchiseProfile
    is_admin = (
        user.is_staff or 
        user.is_superuser or 
        (hasattr(user, 'profile') and user.profile.role in ['super_admin', 'admin'])
    )
    if is_admin and dealer_id and int(dealer_id) > 0:
        dealer = FranchiseProfile.objects.filter(id=dealer_id).first()
        if not dealer:
            dealer = FranchiseProfile.objects.filter(user_id=dealer_id).first()
        if dealer:
            return dealer

    # If logged-in user is a franchise, ALWAYS return their own franchise profile
    if hasattr(user, 'franchise_profile') and user.franchise_profile:
        return user.franchise_profile
    if hasattr(user, 'profile') and user.profile.role == 'franchise':
        dealer = FranchiseProfile.objects.filter(user=user).first()
        if dealer:
            return dealer

    dealer = None
    if dealer_id and int(dealer_id) > 0:
        dealer = FranchiseProfile.objects.filter(id=dealer_id).first()
        if not dealer:
            dealer = FranchiseProfile.objects.filter(user_id=dealer_id).first()
    if not dealer:
        dealer = FranchiseProfile.objects.filter(status='approved').first() or FranchiseProfile.objects.first()
    return dealer


class DealerCreditProfileAPIView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, dealer_id):
        user = request.user
        is_admin = (
            user.is_staff or 
            user.is_superuser or 
            (hasattr(user, 'profile') and user.profile.role in ['super_admin', 'admin'])
        )
        is_dealer = hasattr(user, 'profile') and user.profile.role == 'franchise'
        if not (is_admin or is_dealer):
            return Response({'error': 'Unauthorized to view dealer credit profile.'}, status=status.HTTP_403_FORBIDDEN)

        dealer = _resolve_dealer(request.user, dealer_id)
        if not dealer:
            return Response({'error': 'Dealer not found.'}, status=status.HTTP_404_NOT_FOUND)
        profile, _ = DealerCreditProfile.objects.get_or_create(dealer=dealer)
        return Response(DealerCreditProfileSerializer(profile).data)

    def put(self, request, dealer_id):
        is_admin = (
            request.user.is_staff or 
            request.user.is_superuser or 
            (hasattr(request.user, 'profile') and request.user.profile.role in ['super_admin', 'admin'])
        )
        if not is_admin:
            return Response({
                'success': False,
                'message': 'Unauthorized. Only administrators can update franchise credit limit and terms.'
            }, status=status.HTTP_403_FORBIDDEN)

        dealer = _resolve_dealer(request.user, dealer_id)
        if not dealer:
            return Response({'error': 'Dealer not found.'}, status=status.HTTP_404_NOT_FOUND)
        profile, _ = DealerCreditProfile.objects.get_or_create(dealer=dealer)
        old_limit = Decimal(str(profile.credit_limit or '0.00'))
        old_terms = int(profile.payment_terms_days or 15)
        old_status = profile.credit_status

        serializer = DealerCreditProfileSerializer(profile, data=request.data, partial=True)
        if serializer.is_valid():
            updated = serializer.save()
            new_limit = Decimal(str(updated.credit_limit or '0.00'))
            new_terms = int(updated.payment_terms_days or 15)
            new_status = updated.credit_status

            if old_limit != new_limit or old_terms != new_terms or old_status != new_status:
                note_text = str(request.data.get('notes') or request.data.get('reason') or 'Admin updated franchise credit profile').strip()
                FranchiseCreditLimitAudit.objects.create(
                    dealer=dealer,
                    old_limit=old_limit,
                    new_limit=new_limit,
                    old_terms_days=old_terms,
                    new_terms_days=new_terms,
                    old_status=old_status,
                    new_status=new_status,
                    changed_by=request.user,
                    notes=note_text,
                )
                FranchiseLedgerEntry.objects.create(
                    dealer=dealer,
                    entry_date=timezone.now(),
                    entry_type='CREDIT_LIMIT_CHANGE',
                    reference_type='CREDIT_PROFILE',
                    reference_id=updated.id,
                    document_number=f"CL-{dealer.dealer_code}",
                    description=f"Credit Terms Updated: Limit Rs.{old_limit:,.2f} -> Rs.{new_limit:,.2f}, Terms {old_terms}d -> {new_terms}d, Status {old_status} -> {new_status}. {note_text}",
                    debit_amount=Decimal('0.00'),
                    credit_amount=Decimal('0.00'),
                    running_balance=updated.current_outstanding,
                    created_by=request.user,
                )

            data = serializer.data
            return Response({
                'success': True,
                'message': 'Credit profile updated successfully.',
                'data': data,
                **data
            })
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class DealerAgingReportAPIView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, dealer_id):
        user = request.user
        is_admin = (
            user.is_staff or 
            user.is_superuser or 
            (hasattr(user, 'profile') and user.profile.role in ['super_admin', 'admin'])
        )
        is_dealer = hasattr(user, 'profile') and user.profile.role == 'franchise'
        if not (is_admin or is_dealer):
            return Response({'error': 'Unauthorized to view dealer aging reports.'}, status=status.HTTP_403_FORBIDDEN)

        dealer = _resolve_dealer(request.user, dealer_id)
        d_id = dealer.id if dealer else dealer_id
        aging = get_dealer_aging_report(d_id)
        return Response(aging)


class DealerAccountStatementAPIView(views.APIView):
    """
    Franchise Account Statement:
    Returns chronological ledger of wholesale purchase invoices (debits) and
    payment instalments (credits) with running balance and payment status.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, dealer_id):
        user = request.user
        is_admin = (
            user.is_staff or 
            user.is_superuser or 
            (hasattr(user, 'profile') and user.profile.role in ['super_admin', 'admin'])
        )
        is_dealer = hasattr(user, 'profile') and user.profile.role == 'franchise'
        if not (is_admin or is_dealer):
            return Response({'error': 'Unauthorized to view dealer account statements.'}, status=status.HTTP_403_FORBIDDEN)

        dealer = _resolve_dealer(request.user, dealer_id)
        if not dealer:
            return Response({'error': 'Dealer not found.'}, status=status.HTTP_404_NOT_FOUND)

        start_date = request.query_params.get('start_date')
        end_date = request.query_params.get('end_date')

        try:
            statement = get_dealer_account_statement(dealer.id, start_date=start_date, end_date=end_date)
            return Response({'success': True, 'data': statement, **statement})
        except Exception as e:
            return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class DealerStockPaymentReconciliationAPIView(views.APIView):
    """
    Stock-versus-Payment Reconciliation:
    Audits physical and batch stock in dealer warehouse against wholesale purchase
    invoicing and approved payment transactions to detect discrepancies.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, dealer_id):
        user = request.user
        is_admin = (
            user.is_staff or 
            user.is_superuser or 
            (hasattr(user, 'profile') and user.profile.role in ['super_admin', 'admin'])
        )
        is_dealer = hasattr(user, 'profile') and user.profile.role == 'franchise'
        if not (is_admin or is_dealer):
            return Response({'error': 'Unauthorized to view dealer stock-payment reconciliation.'}, status=status.HTTP_403_FORBIDDEN)

        dealer = _resolve_dealer(request.user, dealer_id)
        if not dealer:
            return Response({'error': 'Dealer not found.'}, status=status.HTTP_404_NOT_FOUND)

        try:
            reconciliation = get_dealer_stock_payment_reconciliation(dealer.id)
            return Response({'success': True, 'data': reconciliation, **reconciliation})
        except Exception as e:
            return Response({'success': False, 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class CompanyBillingProfileAPIView(views.APIView):
    permission_classes = [permissions.IsAuthenticated, DenyStockManager]

    def get(self, request):
        profile = CompanyBillingProfile.objects.filter(is_configured=True).first() or CompanyBillingProfile.objects.first()
        if not profile:
            profile = CompanyBillingProfile.objects.create()
        data = dict(CompanyBillingProfileSerializer(profile).data)
        logs = GSTConfigurationAuditLog.objects.select_related('changed_by').all()[:20]
        data['gst_audit_logs'] = GSTConfigurationAuditLogSerializer(logs, many=True).data
        return Response(data)

    def put(self, request):
        if not request.user or not request.user.is_authenticated:
            return Response({'error': 'Authentication required'}, status=status.HTTP_401_UNAUTHORIZED)
        is_admin = request.user.is_superuser or (hasattr(request.user, 'profile') and request.user.profile.role in ['super_admin', 'admin'])
        if not is_admin:
            return Response({'error': 'Unauthorized: Only administrator can change billing and GST configuration.'}, status=status.HTTP_403_FORBIDDEN)

        profile = CompanyBillingProfile.objects.filter(is_configured=True).first() or CompanyBillingProfile.objects.first()
        if not profile:
            profile = CompanyBillingProfile.objects.create()

        old_rate = Decimal(str(profile.default_gst_rate or '0.00'))
        old_enabled = bool(getattr(profile, 'gst_enabled', True))
        old_inclusive = bool(getattr(profile, 'is_price_inclusive_gst', False))
        old_round_off = bool(getattr(profile, 'round_off_enabled', False))

        payload = request.data.copy() if hasattr(request.data, 'copy') else dict(request.data)
        if 'default_gst_rate' in payload and payload.get('default_gst_rate') is not None:
            try:
                new_rate_dec = Decimal(str(payload.get('default_gst_rate')))
                if new_rate_dec < Decimal('0.00') or new_rate_dec > Decimal('100.00'):
                    return Response({'error': 'GST percentage must be between 0 and 100.'}, status=status.HTTP_400_BAD_REQUEST)
                half = (new_rate_dec / Decimal('2.00')).quantize(Decimal('0.01'))
                payload['cgst_rate'] = str(half)
                payload['sgst_rate'] = str(new_rate_dec - half)
                payload['igst_rate'] = str(new_rate_dec)
            except Exception:
                return Response({'error': 'Invalid GST rate value.'}, status=status.HTTP_400_BAD_REQUEST)

        serializer = CompanyBillingProfileSerializer(profile, data=payload, partial=True)
        if serializer.is_valid():
            updated = serializer.save(is_configured=True)
            new_rate = Decimal(str(updated.default_gst_rate or '0.00'))
            new_enabled = bool(getattr(updated, 'gst_enabled', True))
            new_inclusive = bool(getattr(updated, 'is_price_inclusive_gst', False))
            new_round_off = bool(getattr(updated, 'round_off_enabled', False))

            if (
                old_rate != new_rate
                or old_enabled != new_enabled
                or old_inclusive != new_inclusive
                or old_round_off != new_round_off
            ):
                GSTConfigurationAuditLog.objects.create(
                    old_rate=old_rate,
                    new_rate=new_rate,
                    old_gst_enabled=old_enabled,
                    new_gst_enabled=new_enabled,
                    old_is_inclusive=old_inclusive,
                    new_is_inclusive=new_inclusive,
                    effective_date=getattr(updated, 'gst_effective_date', None) or timezone.now().date(),
                    notes=str(request.data.get('gst_change_reason') or request.data.get('notes') or request.data.get('reason') or 'Admin updated centralized GST configuration').strip(),
                    changed_by=request.user,
                )

            data = dict(serializer.data)
            logs = GSTConfigurationAuditLog.objects.select_related('changed_by').all()[:20]
            data['gst_audit_logs'] = GSTConfigurationAuditLogSerializer(logs, many=True).data
            return Response(data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class RecordOrderPaymentAPIView(views.APIView):
    """
    Authoritative endpoint for recording customer payment on an Order by either Franchise or Admin.
    Directly settles the customer sale invoice, updates Order payment_status immediately,
    and logs an authoritative PaymentTransaction.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, order_id):
        from orders.models import Order
        order = get_object_or_404(Order, id=order_id)
        user = request.user
        role = getattr(getattr(user, 'profile', None), 'role', '')
        if not user.is_superuser and role not in ['admin', 'super_admin']:
            fp = getattr(user, 'franchise_profile', None)
            if role == 'franchise':
                if (
                    not fp
                    or order.serving_franchise_id != fp.id
                    or getattr(order, 'order_source', '') in ('DIRECT_COMPANY', 'ADMIN_DIRECT', 'WEBSITE', 'WATER_WALLET', 'WATER_WALLET_REDEMPTION')
                ):
                    return Response({'error': 'Unauthorized to view payments for this order.'}, status=status.HTTP_403_FORBIDDEN)
            elif role == 'customer':
                if order.created_by != user:
                    return Response({'error': 'Unauthorized to view payments for this order.'}, status=status.HTTP_403_FORBIDDEN)

        is_paid = (getattr(order, 'payment_status', '').lower() == 'paid')
        total_amt = float(order.grand_total or order.amount or 0.0)

        from billing.models import Invoice, PaymentTransaction
        from billing.services import generate_invoice_for_order
        invoice = Invoice.objects.filter(order=order).first()
        if not invoice:
            invoice = generate_invoice_for_order(order)

        if not invoice:
            return Response({
                'success': True,
                'order_id': order.id,
                'order_code': order.order_code,
                'payments': [],
                'total_amount': total_amt,
                'amount_paid': total_amt if is_paid else 0.0,
                'outstanding_balance': 0.0 if is_paid else total_amt,
                'payment_status': 'PAID' if is_paid else order.payment_status,
                'payment_collected': is_paid,
                'is_pending_verification': False,
            })

        is_settled = (
            is_paid or
            invoice.status == 'PAID' or
            (invoice.grand_total > Decimal('0.00') and (invoice.grand_total - invoice.amount_paid) <= Decimal('0.05'))
        )
        if is_settled:
            try:
                if invoice.status != 'PAID':
                    invoice.amount_paid = invoice.grand_total
                    invoice.status = 'PAID'
                    invoice.save(update_fields=['amount_paid', 'status'])
                if getattr(order, 'payment_status', '').lower() != 'paid':
                    order.payment_status = 'paid'
                    order.save(update_fields=['payment_status', 'updated_at'])
            except Exception:
                pass

        payments = PaymentTransaction.objects.filter(invoice=invoice).order_by('-payment_date')
        inv_paid = is_settled
        has_pending = payments.filter(payment_status__in=['PENDING', 'PENDING_VERIFICATION']).exists()
        
        # Order payment is collected if fully paid
        payment_status_display = 'PAID' if inv_paid else ('PARTIALLY_PAID' if invoice.status == 'PARTIALLY_PAID' or order.payment_status == 'partial' else 'PENDING')

        return Response({
            'success': True,
            'order_id': order.id,
            'order_code': order.order_code,
            'invoice_number': invoice.invoice_number,
            'total_amount': float(invoice.grand_total),
            'amount_paid': float(invoice.grand_total) if inv_paid else float(invoice.amount_paid),
            'outstanding_balance': 0.0 if inv_paid else float(invoice.outstanding_balance),
            'payment_status': payment_status_display,
            'payment_collected': inv_paid,
            'is_pending_verification': (invoice.status == 'PAYMENT_PENDING_VERIFICATION' or getattr(order, 'payment_status', '').lower() == 'pending_verification') and not inv_paid,
            'payments': PaymentTransactionSerializer(payments, many=True).data,
        })

    def post(self, request, order_id):
        from orders.models import Order
        from billing.services import generate_invoice_for_order

        order = get_object_or_404(Order, id=order_id)
        user = request.user
        role = getattr(getattr(user, 'profile', None), 'role', '')

        # Permission check: Admin, Super Admin, or the fulfilling/registered Franchise
        if not user.is_superuser and role not in ['admin', 'super_admin']:
            fp = getattr(user, 'franchise_profile', None)
            if role == 'franchise':
                if (
                    not fp
                    or order.serving_franchise_id != fp.id
                    or getattr(order, 'order_source', '') in ('DIRECT_COMPANY', 'ADMIN_DIRECT', 'WEBSITE', 'WATER_WALLET', 'WATER_WALLET_REDEMPTION')
                ):
                    return Response({'error': 'Unauthorized to collect payment for this order.'}, status=status.HTTP_403_FORBIDDEN)
            else:
                return Response({'error': 'Unauthorized to record payments.'}, status=status.HTTP_403_FORBIDDEN)

        invoice = generate_invoice_for_order(order)
        outstanding = invoice.outstanding_balance

        if outstanding <= Decimal('0.00'):
            return Response({'error': 'Order invoice is already fully paid.'}, status=status.HTTP_400_BAD_REQUEST)

        payment_type = str(request.data.get('payment_type', '')).upper().strip()
        amount_raw = request.data.get('amount')
        if payment_type == 'FULL' or not amount_raw:
            amount = outstanding
        else:
            try:
                amount = Decimal(str(amount_raw))
            except Exception:
                return Response({'error': 'Invalid payment amount.', 'message': 'Invalid payment amount.'}, status=status.HTTP_400_BAD_REQUEST)

        if amount <= Decimal('0.00'):
            return Response({'error': 'Payment amount must be greater than zero.', 'message': 'Payment amount must be greater than zero.'}, status=status.HTTP_400_BAD_REQUEST)

        if amount > outstanding:
            msg = f'Payment amount (₹{amount}) exceeds remaining balance (₹{outstanding}).'
            return Response({
                'error': msg,
                'message': msg
            }, status=status.HTTP_400_BAD_REQUEST)

        payment_method = request.data.get('payment_method', 'CASH')
        reference_number = request.data.get('reference_number', '') or request.data.get('transaction_reference', '')
        notes = request.data.get('notes', '')

        # Duplicate submission protection (prevent double-click within 30s)
        cutoff = timezone.now() - datetime.timedelta(seconds=30)
        clean_method = 'CASH' if 'CASH' in str(payment_method).upper() else ('UPI' if 'UPI' in str(payment_method).upper() else 'OTHER')
        dup = PaymentTransaction.objects.filter(
            invoice=invoice,
            amount_paid=amount,
            received_by=user,
            payment_status='SUCCESS',
            payment_date__gte=cutoff
        ).first()
        if dup:
            msg = 'Duplicate payment submission detected. This payment was already recorded.'
            return Response({
                'error': msg,
                'message': msg,
                'transaction': PaymentTransactionSerializer(dup).data
            }, status=status.HTTP_409_CONFLICT)

        try:
            # Settle immediately for customer order collection by Franchise/Admin
            txn = record_payment_transaction(
                invoice_id=invoice.id,
                amount_paid=amount,
                payment_method=payment_method,
                reference_number=reference_number,
                actor=user,
                notes=notes,
                is_direct_collection=True
            )

            # Notifications
            try:
                from accounts.models import AdminNotification
                from accounts.fcm_services import notify_payment_received
                collector_name = user.get_full_name() or user.username
                if role == 'franchise' and hasattr(user, 'franchise_profile'):
                    collector_name = f"Franchise {user.franchise_profile.business_name}"

                invoice.refresh_from_db()
                notif_title = f"Payment Collected: Order #{order.order_code}"
                notif_msg = f"₹{amount} collected for Order #{order.order_code} by {collector_name} via {payment_method}. Remaining balance: ₹{invoice.outstanding_balance}."
                
                AdminNotification.objects.create(
                    title=notif_title,
                    message=notif_msg,
                    notification_type='general',
                    reference_id=invoice.id
                )
                notify_payment_received(
                    order=order,
                    amount=amount,
                    actor_name=collector_name,
                    collector_name=collector_name,
                    is_pending=False,
                    invoice=invoice
                )
            except Exception as e:
                logger.warning("FCM: Payment notification dispatch warning: %s", e)

            invoice.refresh_from_db()
            order.refresh_from_db()

            msg = f"Payment of ₹{amount} successfully recorded."
            res_data = {
                'payment_collected': order.payment_status == 'paid',
                'order_payment_status': order.payment_status,
                'is_pending_verification': False,
                'amount_paid': float(invoice.amount_paid),
                'outstanding_balance': float(invoice.outstanding_balance),
                'total_amount': float(invoice.grand_total),
                'transaction': PaymentTransactionSerializer(txn).data,
                'invoice': InvoiceSerializer(invoice).data,
            }

            return Response({
                'success': True,
                'message': msg,
                'data': res_data,
                **res_data
            }, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({'error': str(e), 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class FranchiseCollectionsSummaryAPIView(views.APIView):
    """
    Authoritative Admin endpoint for aggregated franchise collections:
    - Total collected (overall & within date range)
    - Breakdown by payment mode (Cash, UPI, Cheque, etc.)
    - Breakdown by date
    - Breakdown by franchise
    - Total outstanding customer balances
    - Discrepancies and exceptions
    - Recent transaction log for inspection
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        is_admin = (
            request.user.is_staff or 
            request.user.is_superuser or 
            (hasattr(request.user, 'profile') and request.user.profile.role in ['super_admin', 'admin'])
        )
        if not is_admin:
            return Response({'error': 'Unauthorized'}, status=status.HTTP_403_FORBIDDEN)

        if not (request.user.is_superuser or (hasattr(request.user, 'profile') and request.user.profile.role == 'super_admin')):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(request.user, 'billing', 'approve'):
                return Response({'error': "Permission Denied: Missing 'billing:approve' privilege."}, status=status.HTTP_403_FORBIDDEN)

        from django.db.models import Sum, Count, Q
        from orders.models import Order
        from accounts.models import FranchiseProfile

        qs = PaymentTransaction.objects.filter(
            invoice__order__isnull=False,
            payment_status='SUCCESS'
        ).select_related('invoice', 'invoice__order', 'received_by')

        # Optional date filters
        start_date_str = request.query_params.get('start_date')
        end_date_str = request.query_params.get('end_date')
        if start_date_str:
            try:
                qs = qs.filter(payment_date__date__gte=start_date_str)
            except Exception:
                pass
        if end_date_str:
            try:
                qs = qs.filter(payment_date__date__lte=end_date_str)
            except Exception:
                pass

        franchise_id = request.query_params.get('franchise_id')
        if franchise_id:
            qs = qs.filter(
                Q(invoice__order__serving_franchise_id=franchise_id) |
                Q(invoice__order__registered_franchise_id=franchise_id)
            )

        total_collected = qs.aggregate(total=Sum('amount_paid'))['total'] or Decimal('0.00')
        cash_collected = qs.filter(payment_method='CASH').aggregate(total=Sum('amount_paid'))['total'] or Decimal('0.00')
        upi_collected = qs.filter(payment_method='UPI').aggregate(total=Sum('amount_paid'))['total'] or Decimal('0.00')
        other_collected = qs.exclude(payment_method__in=['CASH', 'UPI']).aggregate(total=Sum('amount_paid'))['total'] or Decimal('0.00')

        # Customer orders outstanding
        unpaid_orders = Order.objects.filter(
            payment_status__in=['pending', 'partial']
        ).exclude(
            status='cancelled'
        ).exclude(
            order_source='WATER_WALLET_REDEMPTION'
        )
        if franchise_id:
            unpaid_orders = unpaid_orders.filter(serving_franchise_id=franchise_id)
        
        total_outstanding = Decimal('0.00')
        for o in unpaid_orders:
            # If order has no remaining payable amount, skip
            if getattr(o, 'remaining_payable_amount', None) is not None and o.remaining_payable_amount <= Decimal('0.00') and ((getattr(o, 'points_discount_amount', 0) or 0) > 0 or (getattr(o, 'wallet_amount_debited', 0) or 0) > 0):
                continue
            inv = Invoice.objects.filter(order=o).first()
            if inv:
                total_outstanding += inv.outstanding_balance
            else:
                rem = getattr(o, 'remaining_payable_amount', None)
                if rem is not None and (getattr(o, 'points_discount_amount', 0) > 0 or getattr(o, 'wallet_amount_debited', 0) > 0):
                    total_outstanding += rem
                else:
                    total_outstanding += (o.grand_total or o.amount or Decimal('0.00'))

        # Exceptions / discrepancies:
        # Delivered orders unpaid for more than 3 days
        three_days_ago = timezone.now() - datetime.timedelta(days=3)
        overdue_delivered_count = unpaid_orders.filter(status='delivered', updated_at__lte=three_days_ago).count()

        # Collections by Franchise
        franchises = FranchiseProfile.objects.all()
        franchise_breakdown = []
        for f in franchises:
            f_qs = qs.filter(
                Q(invoice__order__serving_franchise=f) | Q(invoice__order__registered_franchise=f)
            )
            f_total = f_qs.aggregate(total=Sum('amount_paid'))['total'] or Decimal('0.00')
            if f_total > Decimal('0.00'):
                f_cash = f_qs.filter(payment_method='CASH').aggregate(total=Sum('amount_paid'))['total'] or Decimal('0.00')
                f_upi = f_qs.filter(payment_method='UPI').aggregate(total=Sum('amount_paid'))['total'] or Decimal('0.00')
                franchise_breakdown.append({
                    'franchise_id': f.id,
                    'franchise_name': f.business_name,
                    'total_collected': float(f_total),
                    'cash_collected': float(f_cash),
                    'upi_collected': float(f_upi),
                    'transaction_count': f_qs.count()
                })

        # Recent 25 collections
        recent = []
        for txn in qs.order_by('-payment_date')[:25]:
            order = txn.invoice.order if txn.invoice else None
            f_name = 'Franchise'
            if order and order.serving_franchise:
                f_name = order.serving_franchise.business_name
            elif txn.received_by and hasattr(txn.received_by, 'franchise_profile'):
                f_name = txn.received_by.franchise_profile.business_name

            recent.append({
                'id': txn.id,
                'transaction_number': txn.transaction_number,
                'order_id': order.id if order else None,
                'order_code': order.order_code if order else '',
                'invoice_number': txn.invoice.invoice_number if txn.invoice else '',
                'customer_name': txn.invoice.billed_to_name if txn.invoice else (order.customer_name if order else ''),
                'franchise_name': f_name,
                'amount_paid': float(txn.amount_paid),
                'payment_method': txn.payment_method,
                'reference_number': txn.reference_number,
                'notes': txn.notes,
                'payment_status': txn.payment_status,
                'payment_date': txn.payment_date.strftime('%Y-%m-%d %H:%M:%S') if txn.payment_date else '',
                'received_by_name': txn.received_by.get_full_name() or txn.received_by.username if txn.received_by else '',
            })

        summary_payload = {
            'summary': {
                'total_collected_in_period': float(total_collected),
                'total_collected': float(total_collected),
                'total_cash_collected': float(cash_collected),
                'total_upi_collected': float(upi_collected),
                'total_other_collected': float(other_collected),
                'total_customer_outstanding': float(total_outstanding),
                'total_outstanding': float(total_outstanding),
                'total_transactions_in_period': qs.count(),
                'total_transaction_count': qs.count(),
                'overdue_delivered_unpaid_count': overdue_delivered_count,
            },
            'by_mode': {
                'cash': float(cash_collected),
                'upi': float(upi_collected),
                'other': float(other_collected),
            },
            'franchise_breakdown': franchise_breakdown,
            'recent_collections': recent,
            'recent_transactions': recent,
        }

        return Response({
            'success': True,
            'data': summary_payload,
            **summary_payload
        })


class PendingPaymentsAPIView(views.APIView):
    """
    Returns all real database PaymentTransactions awaiting admin verification.
    Direct authoritative query from PaymentTransaction model.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        is_admin = (
            request.user.is_staff or 
            request.user.is_superuser or 
            (hasattr(request.user, 'profile') and request.user.profile.role in ['super_admin', 'admin'])
        )
        if not is_admin:
            return Response({'error': 'Unauthorized'}, status=status.HTTP_403_FORBIDDEN)

        if not (request.user.is_superuser or (hasattr(request.user, 'profile') and request.user.profile.role == 'super_admin')):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(request.user, 'billing', 'approve'):
                return Response({'error': "Permission Denied: Missing 'billing:approve' privilege."}, status=status.HTTP_403_FORBIDDEN)

        pending_txns = PaymentTransaction.objects.filter(
            payment_status='PENDING_VERIFICATION'
        ).select_related('invoice', 'invoice__order', 'received_by').order_by('-payment_date')

        data = []
        for txn in pending_txns:
            inv = txn.invoice
            order = inv.order if inv else None
            franchise_name = 'Franchise'
            if inv:
                if inv.stock_request and inv.stock_request.dealer:
                    franchise_name = inv.stock_request.dealer.business_name
                elif order and order.serving_franchise:
                    franchise_name = order.serving_franchise.business_name
                elif txn.received_by and hasattr(txn.received_by, 'franchise_profile'):
                    franchise_name = txn.received_by.franchise_profile.business_name
                elif inv.billed_to_name:
                    franchise_name = inv.billed_to_name

            data.append({
                'id': txn.id,
                'transaction_number': txn.transaction_number,
                'invoice_id': inv.id if inv else None,
                'invoice_number': inv.invoice_number if inv else 'N/A',
                'order_id': order.id if order else None,
                'order_code': order.order_code if order else '',
                'franchise_name': franchise_name,
                'customer_name': inv.billed_to_name if inv else 'N/A',
                'amount': float(txn.amount_paid),
                'amount_paid': float(txn.amount_paid),
                'payment_method': txn.payment_method,
                'reference_number': txn.reference_number,
                'notes': txn.notes,
                'payment_status': txn.payment_status,
                'submitted_at': txn.payment_date.strftime('%Y-%m-%d %H:%M') if txn.payment_date else '',
                'submitted_by': txn.received_by.get_full_name() or txn.received_by.username if txn.received_by else 'Franchise',
            })

        return Response({
            'success': True,
            'count': len(data),
            'payments': data,
            'data': data,
        })


class VerifyPaymentByTxnAPIView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, txn_id):
        is_admin = (
            request.user.is_staff or 
            request.user.is_superuser or 
            (hasattr(request.user, 'profile') and request.user.profile.role in ['super_admin', 'admin'])
        )
        if not is_admin:
            return Response({'error': 'Unauthorized'}, status=status.HTTP_403_FORBIDDEN)

        if not (request.user.is_superuser or (hasattr(request.user, 'profile') and request.user.profile.role == 'super_admin')):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(request.user, 'billing', 'approve'):
                return Response({'error': "Permission Denied: Missing 'billing:approve' privilege."}, status=status.HTTP_403_FORBIDDEN)

        try:
            txn = _process_payment_verification(txn_id, 'approve', request.user, notes=request.data.get('notes', ''))
            from accounts.models import publish_system_event
            publish_system_event(
                event_type='payment.verified',
                payload={
                    'txn_id': txn.id,
                    'invoice_id': getattr(txn, 'invoice_id', None),
                    'amount': str(txn.amount_paid),
                    'payment_status': txn.payment_status,
                },
                target_scope='all'
            )
            return Response({
                'success': True,
                'message': f'Payment of ₹{txn.amount_paid} approved and verified successfully. Ledger and credit updated.',
                'data': PaymentTransactionSerializer(txn).data
            })
        except Exception as e:
            return Response({'success': False, 'message': str(e), 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RejectPaymentByTxnAPIView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, txn_id):
        is_admin = (
            request.user.is_staff or 
            request.user.is_superuser or 
            (hasattr(request.user, 'profile') and request.user.profile.role in ['super_admin', 'admin'])
        )
        if not is_admin:
            return Response({'error': 'Unauthorized'}, status=status.HTTP_403_FORBIDDEN)

        if not (request.user.is_superuser or (hasattr(request.user, 'profile') and request.user.profile.role == 'super_admin')):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(request.user, 'billing', 'approve'):
                return Response({'error': "Permission Denied: Missing 'billing:approve' privilege."}, status=status.HTTP_403_FORBIDDEN)

        reason = request.data.get('reason', request.data.get('notes', 'Payment could not be verified in bank statement.'))
        try:
            txn = _process_payment_verification(txn_id, 'reject', request.user, notes=reason)
            return Response({
                'success': True,
                'message': 'Payment rejected. Franchise has been notified.',
                'data': PaymentTransactionSerializer(txn).data
            })
        except Exception as e:
            return Response({'success': False, 'message': str(e), 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# =========================================================
# THERMAL RECEIPT & VECTOR PDF DOWNLOAD ENDPOINTS
# =========================================================

def _check_invoice_access(user, invoice):
    """
    Strict ownership and authorization check for invoices.
    Admins/staff have full access.
    Customers can only access invoices for orders they created.
    Franchises can only access invoices for orders they served or stock requests they made.
    """
    if user.is_staff or user.is_superuser:
        return True
    user_role = getattr(getattr(user, 'profile', None), 'role', 'customer')
    if user_role in ['admin', 'super_admin']:
        return True

    if user_role == 'customer':
        if invoice.order and invoice.order.created_by_id == user.id:
            return True
        return False

    if user_role == 'franchise':
        fp = getattr(user, 'franchise_profile', None)
        if not fp:
            return False
        if invoice.order and invoice.order.serving_franchise_id == fp.id:
            return True
        if invoice.stock_request and invoice.stock_request.dealer_id == fp.id:
            return True
        if invoice.billed_to_name and fp.business_name and invoice.billed_to_name == fp.business_name:
            return True
        return False

    return False


class InvoiceThermalPrintView(views.APIView):
    """
    Print-ready thermal invoice preview (58mm or 80mm).
    Returns self-contained HTML with @media print CSS for thermal POS printers.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request, pk):
        from billing.invoice_pdf_services import generate_thermal_invoice_html
        invoice = get_object_or_404(Invoice, pk=pk)

        user = request.user
        if not user or not user.is_authenticated:
            token = request.query_params.get('token')
            if token:
                try:
                    from rest_framework_simplejwt.tokens import AccessToken
                    from django.contrib.auth import get_user_model
                    validated_token = AccessToken(token)
                    user_id = validated_token['user_id']
                    user = get_user_model().objects.get(id=user_id)
                except Exception:
                    user = None

        if not user or not user.is_authenticated:
            return Response({'error': 'Authentication credentials were not provided.'}, status=status.HTTP_401_UNAUTHORIZED)

        if not _check_invoice_access(user, invoice):
            return Response({'error': 'You do not have permission to view this invoice.'}, status=status.HTTP_403_FORBIDDEN)

        try:
            width_param = int(request.query_params.get('width', 80))
            if width_param not in [58, 80]:
                width_param = 80
        except (ValueError, TypeError):
            width_param = 80

        html_content = generate_thermal_invoice_html(invoice, paper_width_mm=width_param)
        return HttpResponse(html_content, content_type='text/html; charset=utf-8')


class InvoicePDFDownloadView(views.APIView):
    """
    Vector PDF generation and download for invoices.
    Uses pure-python standard-library PDF generator (zero external C/pypi dependency).
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request, pk):
        from billing.invoice_pdf_services import generate_pure_pdf_document
        invoice = get_object_or_404(Invoice, pk=pk)

        user = request.user
        if not user or not user.is_authenticated:
            token = request.query_params.get('token')
            if token:
                try:
                    from rest_framework_simplejwt.tokens import AccessToken
                    from django.contrib.auth import get_user_model
                    validated_token = AccessToken(token)
                    user_id = validated_token['user_id']
                    user = get_user_model().objects.get(id=user_id)
                except Exception:
                    user = None

        if not user or not user.is_authenticated:
            return Response({'error': 'Authentication credentials were not provided.'}, status=status.HTTP_401_UNAUTHORIZED)

        if not _check_invoice_access(user, invoice):
            return Response({'error': 'You do not have permission to download this invoice.'}, status=status.HTTP_403_FORBIDDEN)

        pdf_bytes = generate_pure_pdf_document(invoice)
        safe_filename = invoice.invoice_number.replace('/', '_').replace('\\', '_')
        response = HttpResponse(pdf_bytes, content_type='application/pdf')
        disposition = request.query_params.get('disposition', 'attachment')
        if disposition not in ['inline', 'attachment']:
            disposition = 'attachment'
        response['Content-Disposition'] = f'{disposition}; filename="Invoice_{safe_filename}.pdf"'
        return response


class OrderInvoicePDFDownloadView(views.APIView):
    """
    Direct invoice download for an Order by order ID.
    Ensures invoice exists (generates if missing) and returns vector PDF.
    Enforces strict access control: Customer can only download their own order's invoice.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request, order_id):
        from orders.models import Order
        from billing.models import Invoice
        from billing.services import generate_invoice_for_order
        from billing.invoice_pdf_services import generate_pure_pdf_document

        order = get_object_or_404(Order, pk=order_id)

        user = request.user
        if not user or not user.is_authenticated:
            token = request.query_params.get('token')
            if token:
                try:
                    from rest_framework_simplejwt.tokens import AccessToken
                    from django.contrib.auth import get_user_model
                    validated_token = AccessToken(token)
                    user_id = validated_token['user_id']
                    user = get_user_model().objects.get(id=user_id)
                except Exception:
                    user = None

        if not user or not user.is_authenticated:
            return Response({'error': 'Authentication credentials were not provided.'}, status=status.HTTP_401_UNAUTHORIZED)

        invoice = Invoice.objects.filter(order=order).first()
        if not invoice:
            try:
                invoice = generate_invoice_for_order(order)
            except Exception as e:
                return Response({'error': f'Failed to generate invoice: {e}'}, status=status.HTTP_400_BAD_REQUEST)

        if not _check_invoice_access(user, invoice):
            return Response({'error': 'You do not have permission to download this invoice.'}, status=status.HTTP_403_FORBIDDEN)

        pdf_bytes = generate_pure_pdf_document(invoice)
        safe_filename = invoice.invoice_number.replace('/', '_').replace('\\', '_')
        response = HttpResponse(pdf_bytes, content_type='application/pdf')
        disposition = request.query_params.get('disposition', 'attachment')
        if disposition not in ['inline', 'attachment']:
            disposition = 'attachment'
        response['Content-Disposition'] = f'{disposition}; filename="Invoice_{safe_filename}.pdf"'
        return response



# =========================================================
# DISTANCE-BASED DELIVERY CALCULATION & ADMIN SETTINGS
# =========================================================

class DeliveryCalculateAPIView(views.APIView):
    """
    Authoritative distance-based delivery fee calculation endpoint.
    Client supplies destination coordinates or address to preview delivery charges.
    Backend recalculates distance via Haversine and looks up active distance bands.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        from billing.delivery_services import get_authoritative_delivery_charge
        lat = request.data.get('latitude') or request.data.get('lat')
        lng = request.data.get('longitude') or request.data.get('lng')
        address = request.data.get('address', '')
        channel = request.data.get('channel', 'CUSTOMER')
        city_hint = request.data.get('city') or request.data.get('city_hint')

        result = get_authoritative_delivery_charge(
            dest_latitude=lat,
            dest_longitude=lng,
            dest_address=address,
            city_hint=city_hint,
            channel=channel,
        )
        is_success = bool(result.get('is_supported', True) and not result.get('is_blocked', False))
        return Response({
            'success': is_success,
            'data': result,
            **result,
        })


class DeliveryOriginSettingsAPIView(views.APIView):
    """
    Admin configuration for the authoritative dispatch origin (latitude, longitude, address).
    """
    def get_permissions(self):
        if self.request.method in ['POST', 'PATCH', 'PUT']:
            from accounts.permissions import IsAdminRole
            return [IsAdminRole()]
        return [permissions.AllowAny()]

    def get(self, request):
        from billing.models import DeliveryOriginSetting
        from billing.serializers import DeliveryOriginSettingSerializer
        origin = DeliveryOriginSetting.get_active_origin()
        return Response({
            'success': True,
            'origin': DeliveryOriginSettingSerializer(origin).data,
        })

    def _update_origin(self, request):
        from billing.models import DeliveryOriginSetting
        from billing.serializers import DeliveryOriginSettingSerializer
        origin = DeliveryOriginSetting.get_active_origin()

        data = dict(request.data)
        if 'depot_name' in data and 'name' not in data:
            data['name'] = data['depot_name']
        if 'lat' in data and 'latitude' not in data:
            data['latitude'] = data['lat']
        if 'lng' in data and 'longitude' not in data:
            data['longitude'] = data['lng']

        if 'latitude' in data:
            try:
                lat_f = float(data['latitude'])
                if not (-90.0 <= lat_f <= 90.0):
                    return Response({'success': False, 'message': 'Latitude must be between -90 and 90 degrees.'}, status=status.HTTP_400_BAD_REQUEST)
            except (ValueError, TypeError):
                return Response({'success': False, 'message': 'Invalid latitude numeric value.'}, status=status.HTTP_400_BAD_REQUEST)

        if 'longitude' in data:
            try:
                lng_f = float(data['longitude'])
                if not (-180.0 <= lng_f <= 180.0):
                    return Response({'success': False, 'message': 'Longitude must be between -180 and 180 degrees.'}, status=status.HTTP_400_BAD_REQUEST)
            except (ValueError, TypeError):
                return Response({'success': False, 'message': 'Invalid longitude numeric value.'}, status=status.HTTP_400_BAD_REQUEST)

        serializer = DeliveryOriginSettingSerializer(origin, data=data, partial=True)
        if not serializer.is_valid():
            first_err = "Validation error."
            for k, v in serializer.errors.items():
                msg_val = v[0] if isinstance(v, list) and v else str(v)
                first_err = f"{k}: {msg_val}" if k != 'non_field_errors' else str(msg_val)
                break
            return Response({'success': False, 'message': first_err, 'errors': serializer.errors}, status=status.HTTP_400_BAD_REQUEST)
        serializer.save()
        from accounts.models import publish_system_event
        publish_system_event(
            event_type='delivery.origin_updated',
            payload=serializer.data,
            target_scope='all'
        )
        return Response({
            'success': True,
            'message': 'Delivery origin updated successfully.',
            'origin': serializer.data,
        })

    def patch(self, request):
        return self._update_origin(request)

    def post(self, request):
        return self._update_origin(request)

    def put(self, request):
        return self._update_origin(request)


class DeliveryDistanceBandListCreateView(views.APIView):
    """
    List active delivery distance bands (public/authenticated) or create a new band (Admin).
    Enforces strict slab validation, non-negative fees, and overlap detection.
    """
    def get_permissions(self):
        if self.request.method in ['POST', 'DELETE']:
            from accounts.permissions import IsAdminRole
            return [IsAdminRole()]
        return [permissions.AllowAny()]

    def delete(self, request):
        from accounts.permissions import IsAdminRole
        if not IsAdminRole().has_permission(request, self):
            return Response({'error': 'Unauthorized'}, status=status.HTTP_403_FORBIDDEN)
        from billing.models import DeliveryDistanceBand
        count, _ = DeliveryDistanceBand.objects.all().delete()
        return Response({
            'success': True,
            'message': f"All distance bands ({count} deleted) have been removed successfully.",
            'count': 0,
            'bands': []
        })

    def get(self, request):
        from billing.models import DeliveryDistanceBand
        from billing.serializers import DeliveryDistanceBandSerializer
        from billing.delivery_services import seed_default_distance_bands_if_empty
        from django.db import models
        if not DeliveryDistanceBand.objects.exists() or request.query_params.get('seed', '').lower() in ['true', '1']:
            seed_default_distance_bands_if_empty()

        qs = DeliveryDistanceBand.objects.all().order_by('order', 'min_distance_km')
        channel = request.query_params.get('channel')
        if channel:
            qs = qs.filter(models.Q(applies_to=channel) | models.Q(applies_to='ALL'))
        is_active = request.query_params.get('is_active')
        if is_active is not None and is_active != '':
            qs = qs.filter(is_active=str(is_active).lower() in ['true', '1'])

        serializer = DeliveryDistanceBandSerializer(qs, many=True)
        return Response({
            'success': True,
            'count': qs.count(),
            'bands': serializer.data,
        })

    def post(self, request):
        from billing.models import DeliveryDistanceBand
        from billing.serializers import DeliveryDistanceBandSerializer
        from decimal import Decimal

        data = dict(request.data)
        min_k_val = data.get('min_distance_km', '0')
        max_k_val = data.get('max_distance_km')

        name_val = (data.get('name') or data.get('label') or '').strip()
        if not name_val:
            if max_k_val is not None and str(max_k_val).strip() != '':
                name_val = f"{min_k_val} - {max_k_val} km Delivery"
            else:
                name_val = f"Above {min_k_val} km Delivery"
        data['name'] = name_val
        data['label'] = name_val

        try:
            min_k = Decimal(str(data.get('min_distance_km', '0')))
            if min_k < 0:
                return Response({'success': False, 'message': 'Minimum distance cannot be negative.'}, status=status.HTTP_400_BAD_REQUEST)
        except Exception:
            return Response({'success': False, 'message': 'Invalid minimum distance.'}, status=status.HTTP_400_BAD_REQUEST)

        max_k_val = data.get('max_distance_km')
        max_k = None
        if max_k_val is not None and str(max_k_val).strip() != '':
            try:
                max_k = Decimal(str(max_k_val))
                if max_k <= min_k:
                    return Response({'success': False, 'message': f'Maximum distance ({max_k} km) must be strictly greater than minimum distance ({min_k} km).'}, status=status.HTTP_400_BAD_REQUEST)
            except Exception:
                return Response({'success': False, 'message': 'Invalid maximum distance.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            charge = Decimal(str(data.get('delivery_charge', '0')))
            if charge < 0:
                return Response({'success': False, 'message': 'Delivery charge cannot be negative.'}, status=status.HTTP_400_BAD_REQUEST)
        except Exception:
            return Response({'success': False, 'message': 'Invalid delivery charge.'}, status=status.HTTP_400_BAD_REQUEST)

        applies_to_val = data.get('applies_to', 'ALL')
        existing_bands = DeliveryDistanceBand.objects.filter(is_active=True)
        if applies_to_val != 'ALL':
            from django.db import models
            existing_bands = existing_bands.filter(models.Q(applies_to=applies_to_val) | models.Q(applies_to='ALL'))

        for ex in existing_bands:
            ex_min = ex.min_distance_km
            ex_max = ex.max_distance_km
            overlap = False
            if max_k is not None and ex_max is not None:
                if not (max_k <= ex_min or min_k >= ex_max):
                    overlap = True
            elif max_k is None and ex_max is None:
                overlap = True
            elif max_k is None and ex_max is not None:
                if min_k < ex_max:
                    overlap = True
            elif max_k is not None and ex_max is None:
                if max_k > ex_min:
                    overlap = True

            if overlap:
                upper_str = f"{ex_max} km" if ex_max is not None else "Above"
                return Response({
                    'success': False,
                    'message': f"Overlapping distance band detected with '{ex.name}' ({ex_min} to {upper_str}). Please adjust band boundaries to prevent overlap."
                }, status=status.HTTP_400_BAD_REQUEST)

        serializer = DeliveryDistanceBandSerializer(data=data)
        if not serializer.is_valid():
            first_err = "Validation error."
            for k, v in serializer.errors.items():
                msg_val = v[0] if isinstance(v, list) and v else str(v)
                first_err = f"{k}: {msg_val}" if k != 'non_field_errors' else str(msg_val)
                break
            return Response({'success': False, 'message': first_err, 'errors': serializer.errors}, status=status.HTTP_400_BAD_REQUEST)
        band = serializer.save()
        return Response({
            'success': True,
            'message': f"Distance band '{band.name}' created successfully.",
            'band': serializer.data,
        }, status=status.HTTP_201_CREATED)


class DeliveryDistanceBandDetailView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self, pk):
        from billing.models import DeliveryDistanceBand
        return get_object_or_404(DeliveryDistanceBand, pk=pk)

    def get(self, request, pk):
        from billing.serializers import DeliveryDistanceBandSerializer
        band = self.get_object(pk)
        return Response({'success': True, 'band': DeliveryDistanceBandSerializer(band).data})

    def patch(self, request, pk):
        from accounts.permissions import IsAdminRole
        if not IsAdminRole().has_permission(request, self):
            return Response({'error': 'Unauthorized'}, status=status.HTTP_403_FORBIDDEN)
        from billing.serializers import DeliveryDistanceBandSerializer
        band = self.get_object(pk)
        serializer = DeliveryDistanceBandSerializer(band, data=request.data, partial=True)
        if not serializer.is_valid():
            first_err = "Validation error."
            for k, v in serializer.errors.items():
                msg_val = v[0] if isinstance(v, list) and v else str(v)
                first_err = f"{k}: {msg_val}" if k != 'non_field_errors' else str(msg_val)
                break
            return Response({'success': False, 'message': first_err, 'errors': serializer.errors}, status=status.HTTP_400_BAD_REQUEST)
        serializer.save()
        from accounts.models import publish_system_event
        publish_system_event(
            event_type='delivery.origin_updated',
            payload=serializer.data,
            target_scope='all'
        )
        return Response({
            'success': True,
            'message': f"Distance band '{band.name}' updated successfully.",
            'band': serializer.data,
        })

    def delete(self, request, pk):
        from accounts.permissions import IsAdminRole
        if not IsAdminRole().has_permission(request, self):
            return Response({'error': 'Unauthorized'}, status=status.HTTP_403_FORBIDDEN)
        band = self.get_object(pk)
        name = band.name
        band.delete()
        return Response({
            'success': True,
            'message': f"Distance band '{name}' deleted successfully.",
        })


class DeliveryAddressSuggestionsAPIView(views.APIView):
    """
    Returns autocomplete suggestions of Chhattisgarh localities, landmarks, and PIN codes.
    Allows customers to easily find and select valid delivery destinations without errors.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        from billing.delivery_services import get_address_suggestions
        query = request.query_params.get('q', '').strip()
        limit = int(request.query_params.get('limit', 12))
        city = request.query_params.get('city', '').strip()
        suggestions = get_address_suggestions(query_str=query, limit=limit, city_hint=city)
        return Response({
            'success': True,
            'count': len(suggestions),
            'suggestions': suggestions,
        })


class CustomerOutstandingBreakdownAPIView(views.APIView):
    """
    Authoritative single-source breakdown of customer outstanding balances.
    P0 Accounting Correctness:
    - Reconciles valid unpaid delivered orders and invoices.
    - Explicitly attributes each amount to either Assigned Franchise or Admin (Central Support).
    - Prevents double counting of invoices and orders.
    - Excludes cancelled orders, fully paid orders, and water wallet redemptions.
    - Formats an itemized breakdown with dates, products, quantities, original totals, paid amounts, balance due.
    - Provides verified contact actions for both Franchise and Admin.
    - Flags any unreconciled/under-verification amount with escalation contact.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        target_user = user
        user_id_param = request.query_params.get('user_id') or request.query_params.get('customer_id')
        phone_param = request.query_params.get('phone')

        from django.contrib.auth import get_user_model
        User = get_user_model()

        if user.is_staff or getattr(user, 'role', '') in ['admin', 'super_admin']:
            if user_id_param:
                found = User.objects.filter(id=user_id_param).first()
                if found:
                    target_user = found
            elif phone_param:
                found = User.objects.filter(phone=phone_param).first() or User.objects.filter(username=phone_param).first()
                if found:
                    target_user = found

        from orders.models import Order
        from billing.models import Invoice
        from accounts.models import SupportContact
        from django.conf import settings

        # Query all genuine candidate orders for this user
        orders = Order.objects.filter(created_by=target_user).exclude(
            status__in=['cancelled', 'order_placement', 'created']
        ).exclude(
            order_source__in=['WATER_WALLET_REDEMPTION', 'WATER_WALLET']
        ).order_by('-created_at')

        items = []
        franchise_outstanding = Decimal('0.00')
        admin_outstanding = Decimal('0.00')
        total_outstanding = Decimal('0.00')
        assigned_franchise = None

        for order in orders:
            # Skip if explicitly marked paid
            if (order.payment_status or '').lower() == 'paid':
                continue

            # Check if invoice exists
            inv = Invoice.objects.filter(order=order).first()
            if inv:
                # If invoice is cancelled or marked paid, skip
                if inv.status in ['PAID', 'CANCELLED']:
                    continue
                bal = inv.outstanding_balance
                if bal <= Decimal('0.05'):
                    continue
                due = bal
                orig_total = inv.grand_total
                paid = inv.amount_paid or Decimal('0.00')
                inv_num = inv.invoice_number
                inv_id = inv.id
                inv_date = inv.issued_at.strftime('%d %b %Y') if inv.issued_at else ''
            else:
                # No invoice generated yet, but order is delivered or in transit
                rem = getattr(order, 'remaining_payable_amount', None)
                if rem is not None and rem <= Decimal('0.00') and ((getattr(order, 'points_discount_amount', 0) or 0) > 0 or (getattr(order, 'wallet_amount_debited', 0) or 0) > 0):
                    continue
                orig_total = order.grand_total or order.amount or Decimal('0.00')
                paid = orig_total if order.payment_status in ['paid', 'PAID'] else (getattr(order, 'paid_amount', None) or Decimal('0.00'))
                due = max(Decimal('0.00'), orig_total - paid)
                if due <= Decimal('0.05'):
                    continue
                inv_num = ''
                inv_id = None
                inv_date = ''

            # Collector attribution
            if order.serving_franchise:
                collector_type = 'FRANCHISE'
                collector_name = order.serving_franchise.business_name
                f_user = getattr(order.serving_franchise, 'user', None)
                f_profile_phone = getattr(getattr(f_user, 'profile', None) or getattr(f_user, 'userprofile', None), 'phone', '')
                f_phone = getattr(order.serving_franchise, 'phone', '') or (f_user.phone if hasattr(f_user, 'phone') else '') or f_profile_phone or (f_user.username if f_user else '')
                collector_phone = f_phone if f_phone and f_phone != 'none' else 'Contact number not configured'
                assigned_franchise = order.serving_franchise
                franchise_outstanding += due
            else:
                collector_type = 'ADMIN'
                collector_name = 'Shivnath Central Plant / Support'
                collector_phone = getattr(settings, 'SUPPORT_FALLBACK_PHONE', '+91 89669 25257')
                admin_outstanding += due

            total_outstanding += due

            # Products list
            products = []
            for item in order.items.all():
                p_name = item.product.name if item.product else 'Water Product'
                products.append({
                    'product_name': p_name,
                    'quantity': item.quantity,
                    'unit_price': float(item.unit_price or 0.0),
                    'total_price': float(getattr(item, 'total_price', None) or getattr(item, 'total_amount', None) or (item.quantity * item.unit_price) or 0.0),
                })

            order_date_str = order.created_at.strftime('%d %b %Y') if order.created_at else ''

            if order.status == 'delivered':
                reason = f"Delivered order pending payment collection (Mode: {order.payment_mode or 'Cash/UPI'})"
            elif order.status == 'dispatch':
                reason = "Order out for delivery; payment due upon arrival"
            else:
                reason = f"Order in progress ({order.status}) with payment pending"

            items.append({
                'entry_id': f"ORD-{order.id}",
                'order_id': order.id,
                'order_code': order.order_code if hasattr(order, 'order_code') and order.order_code else f"ORD-{order.id}",
                'order_date': order_date_str,
                'invoice_id': inv_id,
                'invoice_number': inv_num,
                'invoice_date': inv_date,
                'products': products,
                'original_order_total': float(orig_total),
                'amount_paid': float(paid),
                'remaining_due': float(due),
                'payment_status': order.payment_status or 'pending',
                'status': order.status,
                'reason': reason,
                'collector_type': collector_type,
                'collector_name': collector_name,
                'collector_phone': collector_phone,
                'collector_role_label': f"Payable to Franchise: {collector_name}" if collector_type == 'FRANCHISE' else "Payable to Admin (Shivnath Central Support)",
                'can_view_order': True,
                'is_verified': True,
            })

        # Contacts Configuration
        admin_phone = getattr(settings, 'SUPPORT_FALLBACK_PHONE', '+91 89669 25257')
        try:
            admin_sc = SupportContact.objects.filter(role__in=['admin', 'customer'], is_active=True).first()
            if admin_sc and admin_sc.phone:
                admin_phone = admin_sc.phone
        except Exception:
            pass

        def _extract_franchise_phone(franchise):
            if not franchise:
                return ''
            if getattr(franchise, 'phone', None):
                return franchise.phone
            u = getattr(franchise, 'user', None)
            if not u:
                return ''
            if getattr(u, 'phone', None):
                return u.phone
            p = getattr(u, 'profile', None) or getattr(u, 'userprofile', None)
            if p and getattr(p, 'phone', None):
                return p.phone
            return ''

        franchise_phone = _extract_franchise_phone(assigned_franchise)
        franchise_contact = {
            'name': assigned_franchise.business_name if assigned_franchise else 'Assigned Franchise',
            'phone': franchise_phone if franchise_phone and franchise_phone != 'none' else 'Contact number not configured',
            'is_configured': bool(franchise_phone and franchise_phone != 'none'),
            'outstanding_amount': float(round(franchise_outstanding, 2)),
            'action': f"tel:{franchise_phone.replace(' ', '')}" if (franchise_phone and franchise_phone != 'none') else None,
        }

        admin_contact = {
            'name': 'Shivnath Agency Support (Water Wala)',
            'phone': admin_phone,
            'is_configured': bool(admin_phone and admin_phone != 'Contact number not configured'),
            'outstanding_amount': float(round(admin_outstanding, 2)),
            'action': f"tel:{admin_phone.replace(' ', '')}" if admin_phone else None,
        }

        return Response({
            'success': True,
            'customer': {
                'id': target_user.id,
                'username': target_user.username,
                'name': target_user.get_full_name() or target_user.username,
                'phone': getattr(target_user, 'phone', '') or getattr(target_user, 'username', ''),
            },
            'summary': {
                'total_outstanding': float(round(total_outstanding, 2)),
                'franchise_outstanding': float(round(franchise_outstanding, 2)),
                'admin_outstanding': float(round(admin_outstanding, 2)),
                'unverified_outstanding': 0.0,
                'count': len(items),
            },
            'contacts': {
                'franchise': franchise_contact,
                'admin': admin_contact,
            },
            'items': items,
        })


class CalculateTaxAPIView(views.APIView):
    """
    POST /api/billing/calculate-tax/
    Takes subtotal, delivery_fee/delivery_charges, promo_discount, points_discount, wallet_debited,
    optional customer_state / gst_state_name / buyer_gstin / is_intra_state.
    Calculates authoritative taxes using centralized active CompanyBillingProfile.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request, *args, **kwargs):
        subtotal = request.data.get('subtotal', 0)
        delivery_fee = request.data.get('delivery_fee', request.data.get('delivery_charges', 0))
        promo_discount = request.data.get('promo_discount', request.data.get('promotional_discount', request.data.get('discount_amount', request.data.get('discount', 0))))
        points_discount = request.data.get('points_discount', request.data.get('points_discount_amount', 0))
        wallet_debited = request.data.get('wallet_debited', request.data.get('wallet_amount_debited', 0))

        gst_cfg = get_active_gst_config()
        profile = gst_cfg['profile']
        buyer_state = request.data.get('customer_state') or request.data.get('gst_state_name') or request.data.get('place_of_supply') or ''
        buyer_gstin = request.data.get('buyer_gstin') or request.data.get('gstin') or ''

        if 'is_intra_state' in request.data and request.data.get('is_intra_state') is not None and not buyer_state and not buyer_gstin:
            is_intra_state = bool(request.data.get('is_intra_state'))
        else:
            is_intra_state = resolve_is_intra_state(profile, buyer_state=buyer_state, buyer_gstin=buyer_gstin)

        calc = calculate_order_tax_and_totals(
            subtotal=subtotal,
            delivery_fee=delivery_fee,
            promo_discount=promo_discount,
            points_discount=points_discount,
            wallet_debited=wallet_debited,
            is_intra_state=is_intra_state,
            gst_rate=gst_cfg['gst_rate'],
            is_price_inclusive_gst=gst_cfg['is_price_inclusive_gst'],
            is_delivery_taxable=gst_cfg['is_delivery_taxable'],
            round_off_enabled=gst_cfg['round_off_enabled'],
            gst_enabled=gst_cfg['gst_enabled'],
            profile=profile,
        )

        return Response({
            'success': True,
            'subtotal': float(calc['subtotal']),
            'delivery_fee': float(calc['delivery_charges']),
            'delivery_charges': float(calc['delivery_charges']),
            'promotional_discount': float(calc['promotional_discount']),
            'points_discount': float(calc['points_discount']),
            'total_discount': float(calc['total_discount']),
            'taxable_amount': float(calc['taxable_amount']),
            'gst_enabled': bool(calc.get('gst_enabled', True)),
            'gst_rate': float(calc['gst_rate']),
            'cgst_rate': float(calc['cgst_rate']),
            'sgst_rate': float(calc['sgst_rate']),
            'igst_rate': float(calc['igst_rate']),
            'cgst_amount': float(calc['cgst_amount']),
            'sgst_amount': float(calc['sgst_amount']),
            'igst_amount': float(calc['igst_amount']),
            'tax_amount': float(calc['tax_amount']),
            'total_tax': float(calc['total_tax']),
            'round_off_amount': float(calc.get('round_off_amount', 0)),
            'grand_total': float(calc['grand_total']),
            'net_payable': float(calc['net_payable']),
            'is_price_inclusive_gst': calc['is_price_inclusive_gst'],
            'is_delivery_taxable': calc['is_delivery_taxable'],
            'is_intra_state': calc['is_intra_state'],
            'place_of_supply': buyer_state or (profile.state_name if profile and profile.state_name else 'Chhattisgarh'),
        })


# =====================================================================
# FRANCHISE ACCOUNTS, PARTIAL PAYMENTS, ADVANCES & FINANCIAL LEDGER
# =====================================================================

class FranchiseAccountsOverviewAPIView(views.APIView):
    """GET /api/billing/franchise-accounts/"""
    permission_classes = [permissions.IsAuthenticated, DenyStockManager]

    def get(self, request):
        user = request.user
        is_admin = user.is_superuser or user.is_staff or (hasattr(user, 'profile') and user.profile.role in ['super_admin', 'admin'])
        if not is_admin:
            dealer = getattr(user, 'franchise_profile', None)
            if not dealer:
                return Response({'error': 'Unauthorized'}, status=status.HTTP_403_FORBIDDEN)
            from billing.franchise_ledger_services import get_franchise_account_detail
            detail = get_franchise_account_detail(dealer)
            return Response({
                'success': True,
                'summary': {'total_franchises': 1, 'total_outstanding': detail['summary']['current_outstanding']},
                'franchises': [{**detail['dealer'], **detail['summary'], 'dealer_id': dealer.id}],
            })
        from billing.franchise_ledger_services import get_franchise_accounts_overview
        data = get_franchise_accounts_overview()
        return Response({'success': True, **data})


class FranchiseAccountDetailAPIView(views.APIView):
    """GET /api/billing/franchise-accounts/<dealer_id>/"""
    permission_classes = [permissions.IsAuthenticated, DenyStockManager]

    def get(self, request, dealer_id):
        dealer = _resolve_dealer(request.user, dealer_id)
        if not dealer:
            return Response({'error': 'Franchise not found.'}, status=status.HTTP_404_NOT_FOUND)
        user = request.user
        is_admin = user.is_superuser or user.is_staff or (hasattr(user, 'profile') and user.profile.role in ['super_admin', 'admin'])
        if not is_admin:
            my_dealer = getattr(user, 'franchise_profile', None)
            if not my_dealer or my_dealer.id != dealer.id:
                return Response({'error': 'Unauthorized'}, status=status.HTTP_403_FORBIDDEN)

        from billing.franchise_ledger_services import get_franchise_account_detail
        start_date = request.query_params.get('start_date')
        end_date = request.query_params.get('end_date')
        data = get_franchise_account_detail(dealer, start_date=start_date, end_date=end_date)
        return Response({'success': True, **data})


class FranchisePaymentCreateAPIView(views.APIView):
    """POST /api/billing/franchise-accounts/<dealer_id>/payments/"""
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def post(self, request, dealer_id):
        dealer = _resolve_dealer(request.user, dealer_id)
        if not dealer:
            return Response({'error': 'Franchise not found.'}, status=status.HTTP_404_NOT_FOUND)
        from billing.franchise_ledger_services import record_franchise_payment_atomic, get_franchise_account_detail
        try:
            payment, cp = record_franchise_payment_atomic(dealer, request.data, actor=request.user)
            detail = get_franchise_account_detail(dealer)
            return Response({
                'success': True,
                'message': f'Payment {payment.payment_number} recorded successfully.',
                'payment_id': payment.id,
                'payment_number': payment.payment_number,
                'current_outstanding': float(cp.current_outstanding),
                'unallocated_advance': float(cp.unallocated_advance),
                'account': detail,
            }, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({'success': False, 'error': str(e), 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class FranchisePaymentAllocateAPIView(views.APIView):
    """POST /api/billing/franchise-accounts/<dealer_id>/payments/<payment_id>/allocate/"""
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def post(self, request, dealer_id, payment_id):
        dealer = _resolve_dealer(request.user, dealer_id)
        if not dealer:
            return Response({'error': 'Franchise not found.'}, status=status.HTTP_404_NOT_FOUND)
        from billing.franchise_ledger_services import allocate_franchise_payment_atomic, get_franchise_account_detail
        try:
            allocs = request.data.get('allocations') or []
            if not allocs and request.data.get('invoice_id'):
                allocs = [{'invoice_id': request.data.get('invoice_id'), 'amount': request.data.get('amount')}]
            payment, cp = allocate_franchise_payment_atomic(dealer, payment_id, allocs, actor=request.user)
            return Response({
                'success': True,
                'message': f'Advance from {payment.payment_number} allocated successfully.',
                'account': get_franchise_account_detail(dealer),
            })
        except Exception as e:
            return Response({'success': False, 'error': str(e), 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class FranchisePaymentReverseAPIView(views.APIView):
    """POST /api/billing/franchise-accounts/<dealer_id>/payments/<payment_id>/reverse/"""
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def post(self, request, dealer_id, payment_id):
        dealer = _resolve_dealer(request.user, dealer_id)
        if not dealer:
            return Response({'error': 'Franchise not found.'}, status=status.HTTP_404_NOT_FOUND)
        from billing.franchise_ledger_services import reverse_franchise_payment_atomic, get_franchise_account_detail
        try:
            reason = request.data.get('reason') or request.data.get('notes') or ''
            payment, cp = reverse_franchise_payment_atomic(dealer, payment_id, reason, actor=request.user)
            return Response({
                'success': True,
                'message': f'Payment {payment.payment_number} reversed cleanly.',
                'account': get_franchise_account_detail(dealer),
            })
        except Exception as e:
            return Response({'success': False, 'error': str(e), 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class FranchiseLedgerAdjustmentAPIView(views.APIView):
    """POST /api/billing/franchise-accounts/<dealer_id>/adjustments/"""
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def post(self, request, dealer_id):
        dealer = _resolve_dealer(request.user, dealer_id)
        if not dealer:
            return Response({'error': 'Franchise not found.'}, status=status.HTTP_404_NOT_FOUND)
        from billing.franchise_ledger_services import create_franchise_ledger_adjustment_atomic, get_franchise_account_detail
        try:
            adj_type = request.data.get('adjustment_type') or 'CREDIT_ADJUSTMENT'
            amount = request.data.get('amount')
            reason = request.data.get('reason') or request.data.get('notes') or ''
            ref = request.data.get('reference_number') or ''
            inv_id = request.data.get('invoice_id')
            entry, cp = create_franchise_ledger_adjustment_atomic(
                dealer, adj_type, amount, reason, reference=ref, invoice_id=inv_id, actor=request.user
            )
            return Response({
                'success': True,
                'message': f'Ledger adjustment {entry.document_number} posted.',
                'account': get_franchise_account_detail(dealer),
            }, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({'success': False, 'error': str(e), 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class _CSVPassRenderer(renderers.BaseRenderer):
    media_type = 'text/csv'
    format = 'csv'
    def render(self, data, accepted_media_type=None, renderer_context=None):
        return data


class _PDFPassRenderer(renderers.BaseRenderer):
    media_type = 'application/pdf'
    format = 'pdf'
    def render(self, data, accepted_media_type=None, renderer_context=None):
        return data


class FranchiseStatementExportAPIView(views.APIView):
    """GET /api/billing/franchise-accounts/<dealer_id>/statement/export/?format=csv|pdf"""
    permission_classes = [permissions.IsAuthenticated, DenyStockManager]
    renderer_classes = [renderers.JSONRenderer, _CSVPassRenderer, _PDFPassRenderer]

    def get(self, request, dealer_id):
        dealer = _resolve_dealer(request.user, dealer_id)
        if not dealer:
            return Response({'error': 'Franchise not found.'}, status=status.HTTP_404_NOT_FOUND)
        user = request.user
        is_admin = user.is_superuser or user.is_staff or (hasattr(user, 'profile') and user.profile.role in ['super_admin', 'admin'])
        if not is_admin:
            my_dealer = getattr(user, 'franchise_profile', None)
            if not my_dealer or my_dealer.id != dealer.id:
                return Response({'error': 'Unauthorized'}, status=status.HTTP_403_FORBIDDEN)

        fmt = request.query_params.get('format', 'csv')
        start_date = request.query_params.get('start_date')
        end_date = request.query_params.get('end_date')
        from billing.franchise_ledger_services import export_franchise_statement
        content, content_type, filename = export_franchise_statement(dealer, fmt=fmt, start_date=start_date, end_date=end_date)
        resp = HttpResponse(content, content_type=content_type)
        resp['Content-Disposition'] = f'attachment; filename="{filename}"'
        resp['Access-Control-Expose-Headers'] = 'Content-Disposition'
        return resp

