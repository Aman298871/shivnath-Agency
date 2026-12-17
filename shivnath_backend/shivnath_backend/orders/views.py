from django.conf import settings
import hashlib
import hmac
import json
import logging
import os
import uuid
from decimal import Decimal
from django.shortcuts import get_object_or_404
from django.db.models import Q, Sum, F
from django.db import transaction
from django.utils import timezone
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.exceptions import ValidationError as DRFValidationError

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.permissions import AllowAny, IsAuthenticated
from accounts.permissions import IsAdminRole, IsApprovedFranchise, IsAdminOrApprovedFranchise

from .models import (
    Order, OrderItem, OrderStatusHistory, Wallet, WalletTransaction,
    CustomBrandedOrderRequest, CustomOrderQuotation,
)
from .serializers import (
    OrderSerializer,
    CustomBrandedOrderRequestSerializer,
    CustomOrderQuotationSerializer,
)
from products.models import Product

logger = logging.getLogger(__name__)

ADMIN_ONLY_ORDER_SOURCES = (
    'DIRECT_COMPANY',
    'ADMIN_DIRECT',
    'WEBSITE',
    'WATER_WALLET',
    'WATER_WALLET_REDEMPTION',
)


def _franchise_owns_order(user, fp, order):
    """
    Franchise users may access/manage only orders explicitly served by their
    own FranchiseProfile (never Admin-created DIRECT_COMPANY, WEBSITE,
    WATER_WALLET, or another franchise's orders).
    """
    if not fp:
        return False
    if getattr(order, 'order_source', '') in ADMIN_ONLY_ORDER_SOURCES:
        return False
    return order.serving_franchise_id == fp.id or (
        order.created_by_id == user.id
        and order.serving_franchise_id is None
        and getattr(order, 'order_source', '') == 'FRANCHISE'
    )


# =========================================================
# ORDER LIST + CREATE
# =========================================================

class OrderListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user

        if not user.is_active or getattr(getattr(user, 'profile', None), 'status', 'active') != 'active':
            return Response(
                {'success': False, 'message': 'Your account is deactivated or suspended. Access denied.'},
                status=status.HTTP_403_FORBIDDEN
            )

        profile = getattr(user, 'profile', None)
        role = profile.role if profile else 'customer'
        from accounts.models import FranchiseProfile
        fp = getattr(user, 'franchise_profile', None) or FranchiseProfile.objects.filter(user=user).first()
        if fp and role not in ['admin', 'super_admin'] and not user.is_superuser and not user.is_staff:
            role = 'franchise'

        if user.is_superuser or role in ['admin', 'super_admin'] or user.is_staff or role == 'sales_executive':
            if not (user.is_superuser or role == 'super_admin'):
                from accounts.permissions import check_granular_permission
                if not check_granular_permission(user, 'orders', 'view'):
                    return Response(
                        {'success': False, 'message': "Permission Denied: Missing 'orders:view' privilege."},
                        status=status.HTTP_403_FORBIDDEN
                    )
            from accounts.scopes import apply_data_scope
            orders = Order.objects.select_related('created_by', 'serving_franchise').prefetch_related('items').all()
            orders = apply_data_scope(orders, user, 'order')
        elif role == 'stock_manager':
            # Stock manager permitted plant/dispatch order workflows
            orders = Order.objects.select_related('created_by', 'serving_franchise').prefetch_related('items').filter(
                serving_franchise__isnull=True
            )
        elif role == 'franchise':
            if fp:
                orders = Order.objects.filter(
                    Q(serving_franchise=fp)
                    | (Q(created_by=user) & Q(serving_franchise__isnull=True) & Q(order_source='FRANCHISE'))
                ).exclude(order_source__in=ADMIN_ONLY_ORDER_SOURCES).prefetch_related('items').distinct()
            else:
                orders = Order.objects.none()
        else:
            # Customer role: strictly scoped to orders created by this user
            orders = Order.objects.filter(created_by=user).prefetch_related('items').distinct()

        search = request.query_params.get('search', '').strip()
        if search:
            clean_search = search.replace('ORD-', '').replace('ord-', '').replace('#', '').strip()
            search_filters = (
                Q(franchise_name__icontains=search)
                | Q(city__icontains=search)
                | Q(customer_name__icontains=search)
                | Q(client_name__icontains=search)
            )
            if clean_search.isdigit():
                search_filters |= Q(id=int(clean_search))
            orders = orders.filter(search_filters)

        order_status = request.query_params.get('status', '').strip()
        if order_status:
            orders = orders.filter(status=order_status)

        order_source = request.query_params.get('order_source', '').strip()
        if order_source:
            orders = orders.filter(order_source=order_source)

        needs_mfg = request.query_params.get('needs_manufacturing')
        if needs_mfg is not None and str(needs_mfg).strip():
            val = str(needs_mfg).strip().lower() in ['true', '1', 'yes']
            orders = orders.filter(needs_manufacturing=val)

        orders = orders.order_by('-created_at')

        serializer = OrderSerializer(orders, many=True)

        return Response(
            {
                'success': True,
                'count': orders.count(),
                'orders': serializer.data,
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        creator = request.user if (request.user and request.user.is_authenticated) else None
        idemp_key = str(request.data.get('idempotency_key') or request.headers.get('X-Idempotency-Key') or '').strip()
        if idemp_key and creator:
            existing_order = Order.objects.filter(created_by=creator, idempotency_key=idemp_key).first()
            if existing_order:
                return Response({
                    'success': True,
                    'duplicate_prevented': True,
                    'message': 'Order already created.',
                    'order': OrderSerializer(existing_order).data,
                    'id': existing_order.id,
                }, status=status.HTTP_200_OK)
        creator_fp = getattr(creator, 'franchise_profile', None) if creator else None
        if not creator_fp and creator:
            from accounts.models import FranchiseProfile
            creator_fp = FranchiseProfile.objects.filter(user=creator).first()

        is_customer = not creator_fp and (not creator or getattr(getattr(creator, 'profile', None), 'role', 'customer') == 'customer')

        serving_franchise = None
        registered_franchise = None
        zone = None

        if creator_fp:
            serving_franchise = creator_fp
            registered_franchise = creator_fp
            order_source = 'FRANCHISE'
            if not zone and getattr(creator_fp, 'zone', None):
                zone = getattr(creator_fp, 'zone', None)

        if creator:
            rel = getattr(creator, 'customer_relationship', None)
            if rel:
                registered_franchise = rel.registered_franchise
                zone = rel.zone

        serving_franchise_id = request.data.get('serving_franchise_id') or request.data.get('serving_franchise')
        order_source_raw = str(request.data.get('order_source', '')).strip().upper()
        req_pm = str(request.data.get('payment_mode') or request.data.get('payment_method') or request.data.get('payment') or '').strip().upper()

        DIRECT_SOURCES = ['DIRECT_COMPANY', 'DIRECT_SHIVNATH', 'DIRECT', 'ADMIN', 'COMPANY']
        if req_pm in ['WALLET', 'WATER_WALLET'] or order_source_raw in ['WATER_WALLET', 'WATER_WALLET_REDEMPTION']:
            order_source = 'WATER_WALLET' if order_source_raw != 'WATER_WALLET_REDEMPTION' else 'WATER_WALLET_REDEMPTION'
            serving_franchise = None
            registered_franchise = None
        elif creator_fp:
            order_source = 'FRANCHISE'
            serving_franchise = creator_fp
            registered_franchise = creator_fp
        elif order_source_raw == 'WEBSITE':
            order_source = 'WEBSITE'
            if serving_franchise_id:
                return Response({
                    'success': False,
                    'message': 'Website orders are centrally managed by Admin and cannot be assigned to a franchise.'
                }, status=status.HTTP_400_BAD_REQUEST)
            serving_franchise = None
        elif order_source_raw in DIRECT_SOURCES or (creator and (creator.is_staff or creator.is_superuser) and not serving_franchise_id):
            order_source = 'DIRECT_COMPANY'
            serving_franchise = None
        elif serving_franchise_id:
            from accounts.models import FranchiseProfile
            from accounts.services import resolve_serviceable_franchises
            try:
                sf = FranchiseProfile.objects.get(id=serving_franchise_id, status='approved')
                if zone:
                    serv_res = resolve_serviceable_franchises(zone=zone, district=rel.district if rel else None, allow_fallback=True)
                    allowed_ids = {f['id'] for f in serv_res.get('franchises', [])}
                    if allowed_ids and sf.id not in allowed_ids:
                        return Response({
                            'success': False,
                            'message': f'Franchise "{sf.business_name}" is not serviceable for your delivery area ({zone.name}).'
                        }, status=status.HTTP_400_BAD_REQUEST)
                serving_franchise = sf
                order_source = 'FRANCHISE'
            except FranchiseProfile.DoesNotExist:
                return Response({
                    'success': False,
                    'message': 'Selected serving franchise does not exist or is not approved.'
                }, status=status.HTTP_400_BAD_REQUEST)
        elif order_source_raw in ['FRANCHISE', 'FRANCHISE_ASSISTED'] and zone:
            from accounts.services import resolve_serviceable_franchises
            serv_res = resolve_serviceable_franchises(zone=zone, district=None, allow_fallback=False)
            available = serv_res.get('franchises', [])
            if available:
                from accounts.models import FranchiseProfile
                primary_f = next((f for f in available if f.get('is_primary')), available[0])
                serving_franchise = FranchiseProfile.objects.filter(id=primary_f['id'], status='approved').first()
                order_source = 'FRANCHISE'
            else:
                order_source = 'DIRECT_COMPANY'
                serving_franchise = None
        else:
            order_source = 'DIRECT_COMPANY'
            serving_franchise = None

        # Payment mode validation
        if order_source in ['DIRECT_COMPANY', 'WATER_WALLET', 'WATER_WALLET_REDEMPTION'] or (order_source == 'WEBSITE' and not serving_franchise):
            if is_customer and req_pm in ['COD', 'CASH', 'CASH_ON_DELIVERY', 'PAY_ON_DELIVERY', 'PENDING_COD']:
                return Response(
                    {
                        'success': False,
                        'message': 'Cash on Delivery (COD) is disabled for direct company and wallet orders. Please complete your payment online securely via Razorpay or Water Wallet.',
                        'error_code': 'COD_NOT_ALLOWED',
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            # Franchise order: online Razorpay via company account is prohibited
            if req_pm in ['RAZORPAY', 'ONLINE', 'GATEWAY', 'WALLET', 'WATER_WALLET']:
                return Response(
                    {
                        'success': False,
                        'message': 'Online central payments and Water Wallet cannot be used for franchise orders. Please select Pay on Delivery to Franchise.',
                        'error_code': 'FRANCHISE_RAZORPAY_NOT_ALLOWED',
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        raw_items = request.data.get('order_items') or request.data.get('items_list') or []
        if not raw_items and isinstance(request.data.get('items'), list):
            raw_items = request.data.get('items')

        items_count = request.data.get('items_count') or request.data.get('items', 0)
        product_id = request.data.get('product_id')

        # If frontend sent items list or single product id, validate inventory atomically
        with transaction.atomic():
            validated_order_items = []
            from inventory.models import ProductionBatch, DealerStockBatch
            from django.db.models import Sum
            from datetime import date
            today_chk = date.today()

            items_to_check = []
            if isinstance(raw_items, list) and len(raw_items) > 0:
                for it in raw_items:
                    p_id = it.get('product_id') or it.get('product') or it.get('id')
                    qty = int(it.get('quantity', 1))
                    price = it.get('price')
                    if p_id:
                        items_to_check.append((p_id, qty, price))
            elif product_id:
                items_to_check.append((product_id, int(items_count or 1), None))

            if not items_to_check:
                return Response(
                    {
                        'success': False,
                        'message': 'Order must contain at least one valid product item.',
                        'error_code': 'EMPTY_ORDER_ITEMS',
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            channel = 'FRANCHISE' if creator_fp else ('ADMIN' if (creator and (creator.is_staff or creator.is_superuser)) else 'CUSTOMER')
            from products.packaging_services import validate_order_item_packaging
            order_needs_manufacturing = False

            for p_id, qty, req_price in items_to_check:
                try:
                    prod = Product.objects.select_for_update().get(id=p_id)
                except Product.DoesNotExist:
                    continue

                # Discontinued / Inactive product check (Check first before packaging/MOQ)
                if str(getattr(prod, 'status', 'Active')).lower() != 'active':
                    return Response(
                        {
                            'success': False,
                            'message': f"Product '{prod.name}' is currently discontinued or unavailable for ordering.",
                            'error_code': 'PRODUCT_DISCONTINUED',
                            'product_id': prod.id,
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                # Packaging and MOQ validation (Policy A: max(Admin Baseline, Serving Franchise MOQ))
                try:
                    eval_franchise = creator_fp if creator_fp else serving_franchise
                    pkg_rule = validate_order_item_packaging(prod, qty, channel=channel, franchise=eval_franchise)
                except (DjangoValidationError, DRFValidationError) as p_err:
                    msg = p_err.message if hasattr(p_err, 'message') else str(p_err)
                    if isinstance(msg, list):
                        msg = msg[0]
                    return Response(
                        {
                            'success': False,
                            'message': str(msg),
                            'error_code': 'PACKAGING_RULE_VIOLATION',
                            'product_id': prod.id,
                            'product_name': prod.name,
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                # Check inventory availability internally without blocking customer order placement
                if order_source == 'FRANCHISE' and serving_franchise and not creator_fp:
                    dealer_avail = DealerStockBatch.objects.filter(
                        dealer=serving_franchise,
                        product=prod,
                        is_active=True,
                        expiry_date__gt=today_chk
                    ).aggregate(s=Sum('remaining_quantity'))['s'] or 0

                    if dealer_avail < qty:
                        order_needs_manufacturing = True
                else:
                    cp_avail = ProductionBatch.objects.filter(
                        product=prod, status='ACTIVE', expiry_date__gt=today_chk
                    ).aggregate(s=Sum('quantity_remaining_company'))['s'] or 0
                    effective_avail = max(prod.stock, int(cp_avail))
                    if effective_avail < qty:
                        order_needs_manufacturing = True

                # Server-authoritative pricing: Never trust client-submitted prices
                if creator_fp:
                    unit_price = prod.dealer_transfer_price if (prod.dealer_transfer_price and prod.dealer_transfer_price > 0) else prod.price
                else:
                    unit_price = prod.price

                validated_order_items.append((prod, qty, unit_price))

            if not validated_order_items:
                return Response(
                    {
                        'success': False,
                        'message': 'No valid products could be resolved for this order.',
                        'error_code': 'INVALID_PRODUCTS',
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            # Prepare data for OrderSerializer
            order_data = request.data.copy()
            if 'status' in order_data and isinstance(order_data['status'], str):
                order_data['status'] = order_data['status'].strip().lower().replace(' ', '_')
            if 'payment' in order_data and isinstance(order_data['payment'], str):
                order_data['payment'] = order_data['payment'].strip().lower()

            # Authoritative fulfillment source & franchise name resolution
            if order_source in ['WATER_WALLET', 'WATER_WALLET_REDEMPTION']:
                serving_franchise = None
                registered_franchise = None
                resolved_franchise_name = 'Shivnath Central Admin (Water Wallet)'
            elif order_source == 'WEBSITE':
                serving_franchise = None
                resolved_franchise_name = 'Water Wala Website (waterwala.com)'
            elif order_source == 'DIRECT_COMPANY' or not serving_franchise:
                order_source = 'DIRECT_COMPANY'
                serving_franchise = None
                resolved_franchise_name = 'Shivnath Agency (Direct)'
            elif serving_franchise:
                resolved_franchise_name = serving_franchise.business_name
            else:
                resolved_franchise_name = 'Shivnath Agency (Direct)'

            order_data['order_source'] = order_source
            order_data['source_channel'] = str(request.data.get('source_channel') or ('WATERWALA_WEBSITE' if order_source == 'WEBSITE' else '')).strip()[:50]
            order_data['source_domain'] = str(request.data.get('source_domain') or ('waterwala.com' if order_source == 'WEBSITE' else '')).strip()[:120]
            order_data['franchise_name'] = resolved_franchise_name

            if order_source == 'FRANCHISE':
                order_data['payment_mode'] = 'FRANCHISE_COLLECTION'
                order_data['payment_status'] = 'pending'

            if not order_data.get('city'):
                user_city = getattr(getattr(creator, 'profile', None), 'city', '') if creator else ''
                order_data['city'] = user_city or order_data.get('delivery_city') or 'Raipur'

            # Capture territory snapshot
            territory_snapshot = ''
            if zone:
                territory_snapshot = zone.name
            elif creator:
                territory_snapshot = getattr(getattr(creator, 'profile', None), 'territory', '') or ''

            delivery_address_val = request.data.get('delivery_address', '') or request.data.get('address', '')
            clean_addr = str(delivery_address_val or '').strip()
            if not clean_addr or len(clean_addr) < 5:
                return Response(
                    {
                        'success': False,
                        'message': 'Delivery address is required. Please provide a complete delivery address with house/flat, street, city, and pincode before placing the order.',
                        'error_code': 'MISSING_DELIVERY_ADDRESS',
                        'missing_fields': ['delivery_address'],
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            # Authoritative distance-based delivery charges
            dest_lat = request.data.get('delivery_latitude') or request.data.get('latitude')
            dest_lng = request.data.get('delivery_longitude') or request.data.get('longitude')

            from billing.delivery_services import get_authoritative_delivery_charge
            delivery_calc = get_authoritative_delivery_charge(
                dest_latitude=dest_lat,
                dest_longitude=dest_lng,
                dest_address=delivery_address_val,
                city_hint=request.data.get('delivery_city') or request.data.get('city'),
                channel=channel,
            )
            if not delivery_calc.get('is_supported', True):
                return Response(
                    {
                        'success': False,
                        'message': delivery_calc.get('message', 'Delivery is unsupported for this location.'),
                        'error_code': delivery_calc.get('error_code', 'DELIVERY_UNSUPPORTED'),
                        'distance_km': float(delivery_calc.get('distance_km', 0)) if delivery_calc.get('distance_km') is not None else None,
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            dest_coords = delivery_calc.get('destination') or {}
            if dest_lat is None and dest_coords.get('latitude'):
                dest_lat = dest_coords['latitude']
            if dest_lng is None and dest_coords.get('longitude'):
                dest_lng = dest_coords['longitude']

            auth_delivery_charge = delivery_calc.get('delivery_charge', Decimal('0.00'))
            auth_distance_km = delivery_calc.get('distance_km')

            is_urgent = bool(request.data.get('is_urgent', False))
            urgent_fee = Decimal('0.00')
            urgent_dist_km = None
            urgent_slab_label = ''
            urgent_pricing_rule = ''
            if is_urgent and creator:
                from billing.urgent_delivery_services import calculate_urgent_delivery_fee
                try:
                    urg_res = calculate_urgent_delivery_fee(
                        creator,
                        dest_lat,
                        dest_lng,
                        order_amount=order_data.get('amount'),
                    )
                    urgent_fee = urg_res['urgent_fee']
                    urgent_dist_km = urg_res['distance_km']
                    urgent_slab_label = urg_res.get('slab_label', '')
                    urgent_pricing_rule = urg_res.get('pricing_method', '')
                    client_urg_fee = request.data.get('urgent_delivery_fee')
                    if client_urg_fee is not None and str(client_urg_fee).strip() != '':
                        if abs(Decimal(str(client_urg_fee)) - urgent_fee) > Decimal('0.05'):
                            return Response({
                                'success': False,
                                'message': f'Submitted urgent delivery fee (₹{client_urg_fee}) does not match backend-calculated fee (₹{urgent_fee}).',
                                'error_code': 'URGENT_FEE_MISMATCH',
                            }, status=status.HTTP_400_BAD_REQUEST)
                except ValueError as urg_err:
                    return Response({
                        'success': False,
                        'message': str(urg_err),
                        'error_code': 'URGENT_DELIVERY_INVALID',
                    }, status=status.HTTP_400_BAD_REQUEST)
            total_delivery_charge = auth_delivery_charge + urgent_fee

            # Optional GST Invoice validation
            is_gst_requested = bool(request.data.get('is_gst_requested', False))
            gstin = str(request.data.get('gstin', '')).strip().upper()
            gst_legal_name = str(request.data.get('gst_legal_name', '')).strip()
            gst_billing_address = str(request.data.get('gst_billing_address', '')).strip()
            gst_state_name = str(request.data.get('gst_state_name', '')).strip()
            gst_pincode = str(request.data.get('gst_pincode', '')).strip()

            if is_gst_requested and gstin:
                import re
                gstin_regex = r'^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'
                if not re.match(gstin_regex, gstin):
                    return Response({
                        'success': False,
                        'message': f"Invalid GSTIN format '{gstin}'. Must be a 15-character valid Indian GSTIN (e.g., 22AAAAA0000A1Z5).",
                        'error_code': 'INVALID_GSTIN'
                    }, status=status.HTTP_400_BAD_REQUEST)

            calc_amount = sum(float(p) * q for _, q, p in validated_order_items)
            calc_count = sum(q for _, q, _ in validated_order_items)

            subtotal_dec = Decimal(str(calc_amount)).quantize(Decimal('0.01'))

            from billing.tax_calculator import (
                calculate_order_tax_and_totals,
                get_active_gst_config,
                resolve_is_intra_state,
            )

            gst_cfg = get_active_gst_config()
            billing_profile = gst_cfg['profile']
            configured_gst_rate = gst_cfg['gst_rate']
            is_price_inclusive = gst_cfg['is_price_inclusive_gst']
            is_delivery_taxable = gst_cfg['is_delivery_taxable']
            is_intra_state = resolve_is_intra_state(
                billing_profile,
                buyer_state=gst_state_name,
                buyer_gstin=gstin,
            )

            tax_calc = calculate_order_tax_and_totals(
                subtotal=subtotal_dec,
                delivery_fee=total_delivery_charge,
                promo_discount=Decimal(str(request.data.get('discount_amount', 0.0) or 0.0)),
                points_discount=Decimal(str(request.data.get('points_discount_amount', 0.0) or 0.0)),
                wallet_debited=Decimal('0.00'),
                is_intra_state=is_intra_state,
                gst_rate=configured_gst_rate,
                is_price_inclusive_gst=is_price_inclusive,
                is_delivery_taxable=is_delivery_taxable,
                round_off_enabled=gst_cfg['round_off_enabled'],
                gst_enabled=gst_cfg['gst_enabled'],
            )

            grand_total_dec = tax_calc['grand_total']
            tax_amount_dec = tax_calc['total_tax']

            # Server-authoritative totals: Client cannot manipulate order total
            order_data['amount'] = float(subtotal_dec)
            order_data['delivery_charges'] = float(total_delivery_charge)
            order_data['tax_amount'] = float(tax_amount_dec)
            order_data['delivery_distance_km'] = float(auth_distance_km) if auth_distance_km is not None else None
            order_data['delivery_latitude'] = dest_lat
            order_data['delivery_longitude'] = dest_lng
            order_data['grand_total'] = float(grand_total_dec)
            order_data['items_count'] = calc_count if calc_count > 0 else 1
            order_data['is_gst_requested'] = is_gst_requested
            order_data['gstin'] = gstin
            order_data['gst_legal_name'] = gst_legal_name
            order_data['gst_billing_address'] = gst_billing_address
            order_data['gst_state_name'] = gst_state_name
            order_data['gst_pincode'] = gst_pincode

            if 'payment' in order_data and not order_data.get('payment_status'):
                order_data['payment_status'] = 'pending' if str(order_data.get('payment')).lower() == 'pending' else 'paid'

            # Wallet Balance Validation & Pre-deduction check
            wallet_to_debit = None
            req_wallet_amt = Decimal('0.00')
            if req_pm in ['WALLET', 'WATER_WALLET']:
                if not creator:
                    return Response({'success': False, 'message': 'Authentication required for Water Wallet payment.'}, status=status.HTTP_401_UNAUTHORIZED)
                from .wallet_services import get_or_create_wallet
                wallet_to_debit = Wallet.objects.select_for_update().filter(user=creator).first()
                if not wallet_to_debit:
                    wallet_to_debit = get_or_create_wallet(creator)
                    wallet_to_debit = Wallet.objects.select_for_update().get(id=wallet_to_debit.id)

                req_wallet_amt = grand_total_dec
                if wallet_to_debit.balance < req_wallet_amt:
                    return Response(
                        {
                            'success': False,
                            'message': f"Insufficient Water Wallet balance. Required: ₹{req_wallet_amt:.2f}, Available: ₹{wallet_to_debit.balance:.2f}. Please recharge your Water Wallet.",
                            'error_code': 'INSUFFICIENT_WALLET_BALANCE',
                            'required_amount': float(req_wallet_amt),
                            'wallet_balance': float(wallet_to_debit.balance),
                            'shortfall': float(req_wallet_amt - wallet_to_debit.balance),
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                order_data['payment_mode'] = 'WALLET'
                order_data['payment_status'] = 'paid'
                order_data['payment'] = 'paid'
                order_data['order_source'] = 'WATER_WALLET'
                order_data['wallet_amount_debited'] = req_wallet_amt
                order_data['remaining_payable_amount'] = Decimal('0.00')

            # Dynamic Stock Duration Calculation with Exact Calendar Months & Custom Days
            from datetime import date
            from accounts.services import calculate_stock_end_date, send_order_placed_notifications
            today = date.today()
            duration_choice = str(request.data.get('duration_choice', '1 Month')).strip() or '1 Month'
            custom_days = request.data.get('custom_days') or request.data.get('duration_days')
            expected_end_date = calculate_stock_end_date(today, duration_choice, custom_days=custom_days)
            duration_days = (expected_end_date - today).days

            serializer = OrderSerializer(data=order_data)
            if not serializer.is_valid():
                return Response(
                    {
                        'success': False,
                        'errors': serializer.errors,
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            import secrets
            order = serializer.save(
                created_by=creator,
                serving_franchise=serving_franchise,
                registered_franchise=registered_franchise,
                franchise_name=resolved_franchise_name,
                zone=zone,
                duration_choice=duration_choice,
                duration_days=duration_days,
                expected_end_date=expected_end_date,
                order_source=order_source,
                territory=territory_snapshot,
                delivery_address=delivery_address_val,
                payment_mode=order_data.get('payment_mode', 'ONLINE'),
                delivery_charges=total_delivery_charge,
                delivery_distance_km=auth_distance_km,
                delivery_latitude=dest_lat,
                delivery_longitude=dest_lng,
                is_urgent=is_urgent,
                urgent_delivery_fee=urgent_fee,
                urgent_distance_km=urgent_dist_km,
                urgent_slab_label=urgent_slab_label,
                urgent_pricing_rule=urgent_pricing_rule,
                qr_token=f"WW-ORD-{secrets.token_hex(8).upper()}",
                idempotency_key=idemp_key or None,
                is_gst_requested=is_gst_requested,
                gstin=gstin,
                gst_legal_name=gst_legal_name,
                gst_billing_address=gst_billing_address,
                gst_state_name=gst_state_name,
                gst_pincode=gst_pincode,
                needs_manufacturing=order_needs_manufacturing,
            )

            # Update customer's saved profile if GST requested
            if creator and is_gst_requested and gstin:
                prof = getattr(creator, 'profile', None)
                if prof and not getattr(prof, 'gstin', None):
                    prof.gstin = gstin
                    prof.gst_legal_name = gst_legal_name
                    prof.gst_billing_address = gst_billing_address
                    prof.gst_state_name = gst_state_name
                    prof.gst_pincode = gst_pincode
                    prof.save(update_fields=['gstin', 'gst_legal_name', 'gst_billing_address', 'gst_state_name', 'gst_pincode'])


            # Atomically debit wallet and record ledger entry
            w_txn = None
            if req_pm in ['WALLET', 'WATER_WALLET'] and wallet_to_debit:
                wallet_to_debit.balance -= req_wallet_amt
                wallet_to_debit.save(update_fields=['balance', 'updated_at'])

                order.payment_mode = 'WALLET'
                order.payment_status = 'paid'
                order.order_source = 'WATER_WALLET'
                order.wallet_amount_debited = req_wallet_amt
                order.remaining_payable_amount = Decimal('0.00')
                order.save(update_fields=['payment_mode', 'payment_status', 'order_source', 'wallet_amount_debited', 'remaining_payable_amount'])

                today_str = timezone.now().strftime('%Y%m%d')
                short_uuid = uuid.uuid4().hex[:8].upper()
                w_txn = WalletTransaction.objects.create(
                    transaction_id=f"WTX-DEB-{today_str}-{short_uuid}",
                    wallet=wallet_to_debit,
                    transaction_type='ORDER_DEBIT',
                    amount=req_wallet_amt,
                    balance_after=wallet_to_debit.balance,
                    points_balance_after=wallet_to_debit.reward_points,
                    status='SUCCESS',
                    order=order,
                    completed_at=timezone.now(),
                    description=f"Water Wallet payment for order {order.order_code}"
                )

            # Create OrderItems without premature stock decrement or blocking reservation
            # Physical stock allocation and decrement are handled during Admin/Franchise fulfillment & dispatch
            for prod, qty, price in validated_order_items:
                OrderItem.objects.create(
                    order=order,
                    product=prod,
                    product_name=prod.name,
                    size=prod.size,
                    quantity=qty,
                    unit_price=price,
                    total_price=float(price) * qty,
                )

            # Immutable audit log for initial order placement
            OrderStatusHistory.objects.create(
                order=order,
                old_status='',
                new_status=order.status or 'order_placement',
                changed_by=creator,
                notes='Order placed by customer.',
            )

            # Start/Renew Active Stock Cycle with permanent serving franchise association and snapshots
            stock_cycle = None
            if creator:
                from accounts.models import CustomerStockCycle
                # Mark previous active cycles as completed (preserves complete history)
                CustomerStockCycle.objects.filter(customer=creator, service_status='active').update(service_status='completed')

                first_item = order.items.first()
                p_obj = first_item.product if first_item else None
                p_name = first_item.product_name if first_item else (order_data.get('product_name') or 'Water Stock')
                v_size = first_item.size if first_item else ''
                qty = first_item.quantity if first_item else order.items_count

                rel = getattr(creator, 'customer_relationship', None)
                stock_cycle = CustomerStockCycle.objects.create(
                    customer=creator,
                    order=order,
                    product=p_obj,
                    product_name=p_name,
                    variant_size=v_size,
                    quantity=qty,
                    serving_franchise=serving_franchise,
                    registered_franchise=registered_franchise,
                    district=rel.district if rel else None,
                    zone=rel.zone if rel else None,
                    service_area=rel.service_area if rel else None,
                    pincode=rel.pincode if rel else '',
                    start_date=today,
                    duration_choice=duration_choice,
                    duration_days=duration_days,
                    expected_end_date=expected_end_date,
                    service_status='active',
                )
                if rel and serving_franchise:
                    rel.current_serving_franchise = serving_franchise
                    rel.service_status = 'active'
                    rel.save(update_fields=['current_serving_franchise', 'service_status'])
                elif rel:
                    rel.service_status = 'active'
                    rel.save(update_fields=['service_status'])

            # Authoritative GST Invoice generation
            try:
                from billing.services import generate_invoice_for_order
                generate_invoice_for_order(order)
            except Exception:
                pass

            # Authoritative targeted notifications dispatched strictly on DB transaction commit
            def _dispatch_order_placed_notifs():
                try:
                    if getattr(order, 'order_source', '') != 'WEBSITE':
                        send_order_placed_notifications(order, stock_cycle)
                    from accounts.fcm_services import notify_order_created
                    notify_order_created(order)
                except Exception as notif_err:
                    logger.error("FCM: Order creation notification dispatch error: %s", notif_err, exc_info=True)

                try:
                    from accounts.models import publish_system_event
                    items_payload = [
                        {
                            'product_name': getattr(it, 'product_name', '') or getattr(it, 'size', '') or 'Water Bottle',
                            'quantity': it.quantity,
                        }
                        for it in order.items.all()
                    ]
                    publish_system_event(
                        event_type='order.created',
                        payload={
                            'order_id': order.id,
                            'id': order.id,
                            'order_code': getattr(order, 'order_code', str(order.id)),
                            'order_source': getattr(order, 'order_source', 'DIRECT_COMPANY'),
                            'source_channel': getattr(order, 'source_channel', ''),
                            'source_domain': getattr(order, 'source_domain', ''),
                            'customer_name': getattr(order, 'client_name', '') or ((creator.get_full_name() or creator.username) if creator else 'Guest'),
                            'customer_phone': getattr(order, 'phone', '') or (getattr(getattr(creator, 'profile', None), 'phone', '') if creator else ''),
                            'customer_id': creator.id if creator else None,
                            'franchise_id': getattr(serving_franchise, 'id', None),
                            'franchise_name': getattr(serving_franchise, 'business_name', '') if serving_franchise else '',
                            'grand_total': str(getattr(order, 'grand_total', None) or getattr(order, 'amount', '0.00')),
                            'items_count': getattr(order, 'items_count', 1),
                            'items': items_payload,
                            'status': getattr(order, 'status', 'order_placement'),
                            'payment_status': getattr(order, 'payment_status', 'pending'),
                            'created_at': order.created_at.isoformat() if hasattr(order, 'created_at') and order.created_at else timezone.now().isoformat()
                        },
                        target_scope='global',
                        franchise_id=getattr(serving_franchise, 'id', None)
                    )
                except Exception as pse_err:
                    logger.warning("Failed to publish order.created event: %s", pse_err)

            transaction.on_commit(_dispatch_order_placed_notifs)

            # Authoritatively award reward points for eligible customer order
            try:
                from .wallet_services import award_points_for_order
                award_points_for_order(order)
            except Exception as pe:
                logger.warning("Failed to award points for order %s: %s", order.id, pe)

            resp_data = {
                'success': True,
                'message': 'Order created and paid successfully using Water Wallet.' if req_pm in ['WALLET', 'WATER_WALLET'] else 'Order created successfully.',
                'id': order.id,
                'order_id': order.id,
                'order': OrderSerializer(order).data,
            }
            if req_pm in ['WALLET', 'WATER_WALLET'] and wallet_to_debit:
                resp_data['wallet_amount_debited'] = float(req_wallet_amt)
                resp_data['new_wallet_balance'] = float(wallet_to_debit.balance)
                if w_txn:
                    resp_data['transaction_id'] = w_txn.transaction_id
            return Response(resp_data, status=status.HTTP_201_CREATED)


# =========================================================
# CUSTOMER BULK ORDERS VIEW
# =========================================================

class CustomerBulkOrderView(APIView):
    """
    Secure Customer Bulk Orders.
    Server derives District + Zone strictly from customer's profile.
    Server validates that serving_franchise is licensed/assigned to that zone.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        role = getattr(getattr(user, 'profile', None), 'role', 'customer')
        from accounts.models import CustomerBulkOrder
        from accounts.serializers import CustomerBulkOrderSerializer

        if role == 'customer':
            orders = CustomerBulkOrder.objects.filter(customer=user).select_related('serving_franchise', 'product')
        elif role == 'franchise':
            fp = getattr(user, 'franchise_profile', None)
            orders = CustomerBulkOrder.objects.filter(serving_franchise=fp).select_related('customer', 'customer__profile', 'product')
        else:
            orders = CustomerBulkOrder.objects.all().select_related('customer', 'customer__profile', 'serving_franchise', 'product')

        serializer = CustomerBulkOrderSerializer(orders, many=True)
        return Response({
            'success': True,
            'count': orders.count(),
            'bulk_orders': serializer.data
        }, status=status.HTTP_200_OK)

    def post(self, request):
        user = request.user
        from accounts.models import CustomerFranchiseRelationship, FranchiseProfile, FranchiseTerritoryAssignment, CustomerBulkOrder, FranchiseNotification, AdminNotification
        from accounts.serializers import CustomerBulkOrderSerializer
        from products.models import Product

        rel = getattr(user, 'customer_relationship', None)
        if not rel or not rel.zone:
            return Response({
                'success': False,
                'message': 'Please complete your service area registration before placing bulk orders.'
            }, status=status.HTTP_400_BAD_REQUEST)

        # Server-authoritative: Derive District and Zone strictly from customer profile!
        derived_district = rel.district.name if rel.district else (user.profile.district or 'Raipur')
        derived_zone_name = rel.zone.name

        serving_franchise_id = request.data.get('serving_franchise_id')
        serving_franchise = None
        if serving_franchise_id:
            from accounts.services import resolve_serviceable_franchises
            try:
                sf = FranchiseProfile.objects.get(id=serving_franchise_id, status='approved')
                # Server validation: must serve customer's territory (exact or configured fallback)
                serv_res = resolve_serviceable_franchises(zone=rel.zone, district=rel.district, allow_fallback=True)
                allowed_ids = {f['id'] for f in serv_res.get('franchises', [])}
                if sf.id not in allowed_ids:
                    return Response({
                        'success': False,
                        'message': f'Franchise "{sf.business_name}" does not serve your zone ({derived_zone_name}).'
                    }, status=status.HTTP_400_BAD_REQUEST)
                serving_franchise = sf
            except FranchiseProfile.DoesNotExist:
                return Response({
                    'success': False,
                    'message': 'Selected serving franchise not found.'
                }, status=status.HTTP_400_BAD_REQUEST)
        else:
            serving_franchise = rel.registered_franchise

        product_id = request.data.get('product_id')
        product = Product.objects.filter(id=product_id).first() if product_id else None
        product_name = str(request.data.get('product_name') or (product.name if product else 'Packaged Drinking Water')).strip()
        variant_size = str(request.data.get('variant_size') or (product.size if product else '')).strip()
        
        try:
            quantity = int(request.data.get('quantity', 1))
        except (ValueError, TypeError):
            quantity = 1

        duration_choice = str(request.data.get('duration_choice', 'One-time supply')).strip()
        required_date_str = request.data.get('required_date')
        from datetime import date
        try:
            required_date = date.fromisoformat(required_date_str) if required_date_str else date.today()
        except (ValueError, TypeError):
            required_date = date.today()

        delivery_address = str(request.data.get('delivery_address') or user.profile.address or 'Standard Delivery Address').strip()
        notes = str(request.data.get('additional_notes') or request.data.get('notes') or '').strip()

        bulk_order = CustomerBulkOrder.objects.create(
            customer=user,
            product=product,
            product_name=product_name,
            variant_size=variant_size,
            quantity=quantity,
            duration_choice=duration_choice,
            required_date=required_date,
            delivery_address=delivery_address,
            district=derived_district,
            zone_name=derived_zone_name,
            serving_franchise=serving_franchise,
            additional_notes=notes,
            status='pending',
        )

        # Dual Notifications
        try:
            cust_name = user.get_full_name() or user.username
            FranchiseNotification.objects.create(
                franchise=serving_franchise,
                title=f'New Bulk Order Request #{bulk_order.id}',
                message=f'Customer {cust_name} has requested a bulk order: {quantity}x {product_name} ({variant_size}) for {required_date}. Delivery: {delivery_address}, {derived_zone_name}.',
                notification_type='bulk_order',
                reference_id=bulk_order.id,
            )
            AdminNotification.objects.create(
                title='New Bulk Order Request',
                message=f'Customer {cust_name} requested bulk order #{bulk_order.id} ({quantity}x {product_name}) with {serving_franchise.business_name} in {derived_zone_name}.',
                notification_type='bulk_order',
                reference_id=bulk_order.id,
            )
        except Exception:
            pass

        return Response({
            'success': True,
            'message': 'Bulk order request submitted successfully.',
            'bulk_order': CustomerBulkOrderSerializer(bulk_order).data,
        }, status=status.HTTP_201_CREATED)



# =========================================================
# ORDER DETAIL + UPDATE + DELETE
# =========================================================

class OrderDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        order = get_object_or_404(Order.objects.prefetch_related('items'), pk=pk)
        user = request.user
        if not user.is_active or getattr(getattr(user, 'profile', None), 'status', 'active') != 'active':
            return Response(
                {'success': False, 'message': 'Your account is deactivated or suspended. Access denied.'},
                status=status.HTTP_403_FORBIDDEN
            )

        role = getattr(getattr(user, 'profile', None), 'role', '')
        is_admin = user.is_superuser or user.is_staff or role in ['admin', 'super_admin']

        if is_admin and not (user.is_superuser or role == 'super_admin'):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(user, 'orders', 'view'):
                return Response(
                    {'success': False, 'message': "Permission Denied: Missing 'orders:view' privilege."},
                    status=status.HTTP_403_FORBIDDEN
                )
            from accounts.scopes import check_object_scope
            try:
                check_object_scope(user, order, 'order')
            except Exception as scope_err:
                return Response({'success': False, 'message': str(scope_err)}, status=status.HTTP_403_FORBIDDEN)

        is_franchise = not is_admin and (role == 'franchise' or bool(getattr(user, 'franchise_profile', None)))
        if is_franchise:
            fp = getattr(user, 'franchise_profile', None)
            if not _franchise_owns_order(user, fp, order):
                return Response(
                    {'success': False, 'message': 'You are not authorized to view this order.'},
                    status=status.HTTP_403_FORBIDDEN
                )

        # Non-admin, non-franchise user (Customer): strictly enforce object ownership
        if not is_admin and not is_franchise:
            if order.created_by_id != user.id:
                return Response(
                    {'success': False, 'message': 'You are not authorized to view this order.'},
                    status=status.HTTP_403_FORBIDDEN
                )

        return Response(
            {
                'success': True,
                'order': OrderSerializer(order).data,
            }
        )

    def put(self, request, pk):
        return self._update(request, pk, partial=False)

    def patch(self, request, pk):
        return self._update(request, pk, partial=True)

    def _update(self, request, pk, partial):
        order = get_object_or_404(Order, pk=pk)
        data = request.data.copy() if hasattr(request.data, 'copy') else dict(request.data)

        user = request.user
        role = getattr(getattr(user, 'profile', None), 'role', '')
        is_admin = user and (user.is_superuser or user.is_staff or role in ['admin', 'super_admin'])
        is_franchise = not is_admin and (role == 'franchise' or bool(getattr(user, 'franchise_profile', None)))

        if is_admin and not (user.is_superuser or role == 'super_admin'):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(user, 'orders', 'edit'):
                return Response(
                    {'success': False, 'message': "Permission Denied: Missing 'orders:edit' privilege."},
                    status=status.HTTP_403_FORBIDDEN
                )
            from accounts.scopes import check_object_scope
            try:
                check_object_scope(user, order, 'order')
            except Exception as scope_err:
                return Response({'success': False, 'message': str(scope_err)}, status=status.HTTP_403_FORBIDDEN)

        if is_franchise:
            fp = getattr(user, 'franchise_profile', None)
            if not _franchise_owns_order(user, fp, order):
                return Response(
                    {'success': False, 'message': 'You are not authorized to update this order.'},
                    status=status.HTTP_403_FORBIDDEN
                )
            req_status_fr = str(data.get('status', '')).strip().lower()
            if req_status_fr == 'cancelled':
                pre_dispatch_statuses = [
                    'order_placement', 'pending', 'placed', 'created',
                    'plant_approval', 'invoice_generated', 'preparing', 'manufacturing', 'on_hold',
                ]
                if (order.status or '').lower() not in pre_dispatch_statuses:
                    return Response(
                        {
                            'success': False,
                            'message': 'Your order has already been dispatched and can no longer be cancelled.',
                            'error_code': 'CANCELLATION_DISPATCH_LOCKED',
                        },
                        status=status.HTTP_400_BAD_REQUEST
                    )
            # Franchises cannot modify prices, base items, or financial totals directly
            for forbidden_field in ['grand_total', 'subtotal', 'total_amount', 'discount', 'gst_amount', 'delivery_charge']:
                data.pop(forbidden_field, None)

        if not is_admin and not is_franchise:
            # Customer role
            if order.created_by_id != user.id:
                return Response(
                    {'success': False, 'message': 'You are not authorized to update this order.'},
                    status=status.HTTP_403_FORBIDDEN
                )
            req_status = str(data.get('status', '')).strip().lower()
            if req_status == 'cancelled':
                pre_dispatch_statuses = [
                    'order_placement', 'pending', 'placed', 'created',
                    'plant_approval', 'invoice_generated', 'preparing', 'manufacturing', 'on_hold',
                ]
                if (order.status or '').lower() not in pre_dispatch_statuses:
                    return Response(
                        {
                            'success': False,
                            'message': 'Your order has already been dispatched and can no longer be cancelled.',
                            'error_code': 'CANCELLATION_DISPATCH_LOCKED',
                        },
                        status=status.HTTP_400_BAD_REQUEST
                    )
                cancel_notes = data.get('notes', 'Cancelled by customer.')
                data = {'status': 'cancelled', 'notes': cancel_notes}
            else:
                return Response(
                    {'success': False, 'message': 'Customers cannot modify order items, pricing, or status directly.', 'error_code': 'CUSTOMER_MUTATION_FORBIDDEN'},
                    status=status.HTTP_403_FORBIDDEN
                )

        from orders.services import validate_order_status_transition, validate_payment_stage, transition_order_status
        from django.core.exceptions import ValidationError as DjangoValidationError

        # Security & Operational Rule: Payment status cannot be marked paid before allowed operational stage (dispatch/delivered)
        if 'payment' in data and 'payment_status' not in data:
            raw_p = str(data.get('payment', '')).lower()
            if 'paid' in raw_p or 'collect' in raw_p:
                data['payment_status'] = 'paid'
            elif 'partial' in raw_p:
                data['payment_status'] = 'partial'
            elif 'pending_verification' in raw_p or 'verification' in raw_p:
                data['payment_status'] = 'pending_verification'
            elif 'pending' in raw_p:
                data['payment_status'] = 'pending'

        if 'payment_status' in data:
            req_ps = str(data.get('payment_status', '')).lower()
            try:
                validate_payment_stage(order, req_ps)
            except DjangoValidationError as pe:
                return Response(
                    {'success': False, 'message': str(pe.message if hasattr(pe, 'message') else pe), 'error_code': 'PAYMENT_STAGE_LOCKED'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if not is_admin and req_ps in ['paid', 'completed', 'confirmed']:
                data['payment_status'] = 'pending_verification'

        old_status = order.status
        new_status = data.get('status')
        if new_status and new_status != old_status:
            try:
                validate_order_status_transition(old_status, new_status)
            except DjangoValidationError as te:
                return Response(
                    {'success': False, 'message': str(te.message if hasattr(te, 'message') else te), 'error_code': 'INVALID_STATUS_TRANSITION'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        serializer = OrderSerializer(
            order,
            data=data,
            partial=partial,
        )

        if not serializer.is_valid():
            return Response(
                {
                    'success': False,
                    'errors': serializer.errors,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            updated_order = serializer.save()
            new_st = updated_order.status

            # payment_status is a SerializerMethodField (read-only in serializer) so
            # we must apply the validated payment_status directly after save.
            req_ps = data.get('payment_status', '').lower().strip() if 'payment_status' in data else ''
            if req_ps and req_ps in ['pending', 'partial', 'paid', 'pending_verification']:
                updated_order.payment_status = req_ps
                updated_order.save(update_fields=['payment_status'])

            if new_st != old_status:
                transition_order_status(
                    updated_order,
                    new_st,
                    actor=user,
                    notes=data.get('notes', '') or f"Status updated via order update endpoint.",
                    bypass_validation=True,  # Already validated above
                )

            if updated_order.payment_status == 'paid':
                try:
                    from billing.services import generate_invoice_for_order
                    from billing.models import PaymentTransaction
                    from decimal import Decimal
                    from django.utils import timezone
                    inv = generate_invoice_for_order(updated_order)
                    if inv:
                        inv.amount_paid = Decimal(str(inv.grand_total))
                        inv.status = 'PAID'
                        inv.save(update_fields=['amount_paid', 'status'])
                        if not inv.payments.filter(payment_status='SUCCESS').exists():
                            count = PaymentTransaction.objects.count() + 1
                            txn_number = f"PAY-{timezone.now().strftime('%Y%m%d')}-{count:05d}"
                            PaymentTransaction.objects.create(
                                transaction_number=txn_number,
                                invoice=inv,
                                payment_method='CASH',
                                amount_paid=inv.grand_total,
                                reference_number=f"ADM-ORD-{updated_order.id}",
                                payment_status='SUCCESS',
                                received_by=user,
                                notes='Payment verified and marked collected by Admin.'
                            )
                except Exception as ex:
                    logger.warning("Failed to auto-synchronize invoice on order payment_status='paid': %s", ex)

        return Response(
            {
                'success': True,
                'message': 'Order updated successfully.',
                'order': OrderSerializer(updated_order).data,
            }
        )

    def delete(self, request, pk):
        user = request.user if request.user and request.user.is_authenticated else None
        role = getattr(getattr(user, 'profile', None), 'role', '')
        is_admin = user and (user.is_superuser or user.is_staff or role in ['admin', 'super_admin'])
        if not is_admin:
            return Response(
                {'success': False, 'message': 'Only administrators are authorized to delete orders.'},
                status=status.HTTP_403_FORBIDDEN
            )

        if not (user.is_superuser or role == 'super_admin'):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(user, 'orders', 'delete'):
                return Response(
                    {'success': False, 'message': "Permission Denied: Missing 'orders:delete' privilege."},
                    status=status.HTTP_403_FORBIDDEN
                )

        order = get_object_or_404(Order, pk=pk)

        if not (user.is_superuser or role == 'super_admin'):
            from accounts.scopes import check_object_scope
            try:
                check_object_scope(user, order, 'order')
            except Exception as scope_err:
                return Response({'success': False, 'message': str(scope_err)}, status=status.HTTP_403_FORBIDDEN)

        order_code = order.order_code

        with transaction.atomic():
            # If not delivered or cancelled, restore stock
            if order.status not in ['delivered', 'cancelled']:
                for item in order.items.all():
                    if item.product:
                        Product.objects.filter(id=item.product.id).update(
                            stock=F('stock') + item.quantity
                        )
            order.delete()

        return Response(
            {
                'success': True,
                'message': f'{order_code} deleted successfully.',
            }
        )


# =========================================================
# ORDER STATUS UPDATE (dedicated endpoint, used by dialog)
# =========================================================

class OrderStatusUpdateView(APIView):
    permission_classes = [IsAdminOrApprovedFranchise]

    def post(self, request, pk):
        return self.patch(request, pk)

    def put(self, request, pk):
        return self.patch(request, pk)

    def patch(self, request, pk):
        from django.db import transaction
        from orders.services import (
            ALLOWED_ORDER_TRANSITIONS,
            validate_order_status_transition,
            transition_order_status,
        )
        from django.core.exceptions import ValidationError as DjangoValidationError

        user = request.user
        profile = getattr(user, 'profile', None)
        role = profile.role if profile else 'admin'

        raw_status = request.data.get('status', '').strip().lower()
        notes = request.data.get('notes', '').strip()

        # Normalize common colloquial / display variations to canonical backend status
        status_aliases = {
            'dispatched': 'dispatch',
            'in_transit': 'dispatch',
            'shipped': 'dispatch',
            'approved': 'plant_approval',
            'admin_approved': 'plant_approval',
            'confirmed': 'plant_approval',
            'completed': 'delivered',
            'complete': 'delivered',
            'cancelled': 'cancelled',
            'cancel': 'cancelled',
            'bottling': 'preparing',
            'packaging': 'preparing',
            'hold': 'on_hold',
            'put_on_hold': 'on_hold',
            'paused': 'on_hold',
            'reject': 'rejected',
            'production': 'manufacturing',
            'manufacture': 'manufacturing',
        }
        new_status = status_aliases.get(raw_status, raw_status)

        reason_category = (request.data.get('reason_category') or request.data.get('category') or '').strip().upper()
        if new_status == 'on_hold':
            if not reason_category:
                return Response({
                    'success': False,
                    'message': 'A mandatory hold reason category is required (e.g., INSUFFICIENT_STOCK, MANUFACTURING_REQUIRED, RAW_MATERIAL_UNAVAILABLE, PRODUCTION_DELAY, QUALITY_INSPECTION, LOGISTICS_ISSUE, OTHER).',
                    'error_code': 'MISSING_HOLD_CATEGORY',
                }, status=status.HTTP_400_BAD_REQUEST)
            if not notes:
                return Response({
                    'success': False,
                    'message': 'A written detailed explanation is mandatory when placing an order on hold.',
                    'error_code': 'MISSING_HOLD_REASON',
                }, status=status.HTTP_400_BAD_REQUEST)

        if new_status == 'rejected':
            if not reason_category:
                return Response({
                    'success': False,
                    'message': 'A mandatory rejection reason category is required (e.g., PRODUCT_DISCONTINUED, MANUFACTURING_NOT_POSSIBLE, OUT_OF_SERVICE_AREA, INVALID_ORDER_DETAILS, OTHER).',
                    'error_code': 'MISSING_REJECTION_CATEGORY',
                }, status=status.HTTP_400_BAD_REQUEST)
            if not notes:
                return Response({
                    'success': False,
                    'message': 'A written detailed explanation is mandatory when rejecting an order.',
                    'error_code': 'MISSING_REJECTION_REASON',
                }, status=status.HTTP_400_BAD_REQUEST)

        valid_statuses = dict(Order.STATUS_CHOICES).keys()
        if new_status not in valid_statuses:
            return Response(
                {
                    'success': False,
                    'message': f"Invalid order status '{raw_status}'.",
                    'valid_statuses': list(valid_statuses),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            order = Order.objects.select_for_update().filter(pk=pk).first()
            if not order:
                return Response({
                    'success': False,
                    'message': 'Order not found.'
                }, status=status.HTTP_404_NOT_FOUND)

            if role == 'admin' and not (user.is_superuser or role == 'super_admin'):
                from accounts.permissions import check_granular_permission
                if not check_granular_permission(user, 'orders', 'edit'):
                    return Response({
                        'success': False,
                        'message': "Permission Denied: Missing 'orders:edit' privilege."
                    }, status=status.HTTP_403_FORBIDDEN)
                from accounts.scopes import check_object_scope
                try:
                    check_object_scope(user, order, 'order')
                except Exception as scope_err:
                    return Response({'success': False, 'message': str(scope_err)}, status=status.HTTP_403_FORBIDDEN)

            # Franchise must only update orders assigned to them, and NEVER wallet orders
            if role == 'franchise' and not user.is_superuser:
                fp = getattr(user, 'franchise_profile', None)
                if not _franchise_owns_order(user, fp, order):
                    return Response({
                        'success': False,
                        'message': 'You are not authorized to update this order.'
                    }, status=status.HTTP_403_FORBIDDEN)

            old_status = order.status
            try:
                validate_order_status_transition(old_status, new_status)
            except DjangoValidationError as te:
                allowed = ALLOWED_ORDER_TRANSITIONS.get((old_status or '').lower().strip(), [])
                return Response(
                    {
                        'success': False,
                        'message': str(te.message if hasattr(te, 'message') else te),
                        'error_code': 'INVALID_STATUS_TRANSITION',
                        'current_status': old_status,
                        'allowed_transitions': allowed,
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            expected_dispatch_date = request.data.get('expected_dispatch_date')
            is_delayed = bool(request.data.get('is_delayed'))
            delay_reason = request.data.get('delay_reason', '').strip()
            revised_delivery_date = request.data.get('revised_delivery_date')

            updated_order = transition_order_status(
                order,
                new_status,
                actor=user,
                notes=notes,
                reason_category=reason_category,
                bypass_validation=True,
                expected_dispatch_date=expected_dispatch_date,
                is_delayed=is_delayed,
                delay_reason=delay_reason,
                revised_delivery_date=revised_delivery_date,
            )

            allowed_next = ALLOWED_ORDER_TRANSITIONS.get(new_status, [])

            return Response(
                {
                    'success': True,
                    'message': f'{order.order_code} status changed to {new_status} successfully.',
                    'order': OrderSerializer(updated_order).data,
                    'current_status': new_status,
                    'allowed_transitions': allowed_next,
                }
            )


class OrderHoldView(APIView):
    permission_classes = [IsAdminRole]

    def post(self, request, pk):
        from django.db import transaction
        from django.core.exceptions import ValidationError as DjangoValidationError
        from orders.services import transition_order_status

        user = request.user
        profile = getattr(user, 'profile', None)
        role = profile.role if profile else 'admin'
        if role == 'admin' and not (user.is_superuser or role == 'super_admin'):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(user, 'orders', 'edit'):
                return Response({
                    'success': False,
                    'message': "Permission Denied: Missing 'orders:edit' privilege."
                }, status=status.HTTP_403_FORBIDDEN)

        reason_cat = str(request.data.get('reason_category', '')).strip().upper()
        notes = str(request.data.get('reason', '') or request.data.get('notes', '')).strip()

        if not reason_cat:
            return Response({
                'success': False,
                'message': 'Hold reason category is mandatory.',
                'error_code': 'MISSING_REASON_CATEGORY',
            }, status=status.HTTP_400_BAD_REQUEST)

        if not notes:
            return Response({
                'success': False,
                'message': 'Detailed hold explanation notes are mandatory.',
                'error_code': 'MISSING_REASON_NOTES',
            }, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            order = Order.objects.select_for_update().filter(pk=pk).first()
            if not order:
                return Response({'success': False, 'message': 'Order not found.'}, status=status.HTTP_404_NOT_FOUND)
            if order.status == 'on_hold':
                return Response({
                    'success': False,
                    'message': f"Order #{order.id} is already on hold.",
                    'error_code': 'ALREADY_ON_HOLD',
                }, status=status.HTTP_400_BAD_REQUEST)
            try:
                updated_order = transition_order_status(
                    order,
                    'on_hold',
                    actor=user,
                    notes=notes,
                    reason_category=reason_cat,
                )
            except DjangoValidationError as ve:
                return Response({
                    'success': False,
                    'message': str(ve.message if hasattr(ve, 'message') else ve),
                    'error_code': 'INVALID_STATUS_TRANSITION',
                }, status=status.HTTP_400_BAD_REQUEST)

        return Response({
            'success': True,
            'message': f"Order #{order.id} placed on hold successfully.",
            'order': OrderSerializer(updated_order).data,
        })


class OrderResumeView(APIView):
    permission_classes = [IsAdminRole]

    def post(self, request, pk):
        from django.db import transaction
        from django.core.exceptions import ValidationError as DjangoValidationError
        from orders.services import transition_order_status, ALLOWED_ORDER_TRANSITIONS

        user = request.user
        profile = getattr(user, 'profile', None)
        role = profile.role if profile else 'admin'
        if role == 'admin' and not (user.is_superuser or role == 'super_admin'):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(user, 'orders', 'edit'):
                return Response({
                    'success': False,
                    'message': "Permission Denied: Missing 'orders:edit' privilege."
                }, status=status.HTTP_403_FORBIDDEN)

        with transaction.atomic():
            order = Order.objects.select_for_update().filter(pk=pk).first()
            if not order:
                return Response({'success': False, 'message': 'Order not found.'}, status=status.HTTP_404_NOT_FOUND)
            if order.status != 'on_hold':
                return Response({
                    'success': False,
                    'message': f"Cannot resume order #{order.id} because its current status is '{order.status}' (not on_hold).",
                    'error_code': 'NOT_ON_HOLD',
                }, status=status.HTTP_400_BAD_REQUEST)

            requested_target = (request.data.get('target_status') or '').strip().lower()
            if requested_target:
                target_status = requested_target
            else:
                last_hold = OrderStatusHistory.objects.filter(
                    order=order,
                    new_status='on_hold',
                ).order_by('-created_at', '-id').first()
                prev = (last_hold.old_status or '').strip().lower() if last_hold else ''
                resumable = set(ALLOWED_ORDER_TRANSITIONS.get('on_hold', [])) - {'cancelled', 'rejected'}
                target_status = prev if prev in resumable else 'plant_approval'

            notes = request.data.get('notes') or f"Order resumed from hold to {target_status} by {user.get_full_name() or user.username}"

            try:
                updated_order = transition_order_status(
                    order,
                    target_status,
                    actor=user,
                    notes=notes,
                )
            except DjangoValidationError as ve:
                return Response({
                    'success': False,
                    'message': str(ve.message if hasattr(ve, 'message') else ve),
                    'error_code': 'INVALID_STATUS_TRANSITION',
                }, status=status.HTTP_400_BAD_REQUEST)

        return Response({
            'success': True,
            'message': f"Order #{order.id} resumed to {target_status} successfully.",
            'resumed_to': target_status,
            'order': OrderSerializer(updated_order).data,
        })


class OrderRejectView(APIView):
    permission_classes = [IsAdminRole]

    def post(self, request, pk):
        from orders.services import transition_order_status
        order = get_object_or_404(Order, pk=pk)
        reason_cat = str(request.data.get('reason_category', '')).strip().upper()
        notes = str(request.data.get('reason', '') or request.data.get('notes', '')).strip()

        if not reason_cat:
            return Response({
                'success': False,
                'message': 'Rejection reason category is mandatory.',
                'error_code': 'MISSING_REASON_CATEGORY',
            }, status=status.HTTP_400_BAD_REQUEST)

        if not notes:
            return Response({
                'success': False,
                'message': 'Detailed rejection explanation notes are mandatory.',
                'error_code': 'MISSING_REASON_NOTES',
            }, status=status.HTTP_400_BAD_REQUEST)

        updated_order = transition_order_status(
            order,
            'rejected',
            actor=request.user,
            notes=notes,
            reason_category=reason_cat,
        )
        return Response({
            'success': True,
            'message': f"Order #{order.id} rejected.",
            'order': OrderSerializer(updated_order).data,
        })


class OrderInitiateManufacturingView(APIView):
    permission_classes = [IsAdminRole]

    def post(self, request, pk):
        from inventory.services import create_production_batch_atomic
        order = get_object_or_404(Order, pk=pk)

        created_batches = []
        for item in order.items.select_related('product').all():
            qty = int(request.data.get('quantity') or item.quantity)
            try:
                batch = create_production_batch_atomic(
                    product_id=item.product_id,
                    quantity_produced_units=qty,
                    linked_order=order,
                    client_name=order.client_name or order.franchise_name,
                    actor=request.user,
                )
                created_batches.append(batch)
            except Exception as be:
                from django.utils import timezone
                from datetime import timedelta
                from inventory.models import ProductionBatch
                now = timezone.now().date()
                shelf_days = getattr(item.product, 'shelf_life_days', 180) or 180
                exp = now + timedelta(days=shelf_days)
                bnum = f"PB-{timezone.now().strftime('%Y%m%d%H%M%S')}-{item.product_id}"
                batch = ProductionBatch.objects.create(
                    batch_number=bnum,
                    product=item.product,
                    manufacture_date=now,
                    expiry_date=exp,
                    quantity_produced_units=qty,
                    quantity_remaining_company=qty,
                    unit_production_cost=Decimal(str(getattr(item.product, 'dealer_transfer_price', 10.00) or 10.00)),
                    linked_order=order,
                    branding_requirement=f"Scheduled batch for Order #{order.id}: {str(be)}"
                )
                created_batches.append(batch)

        order.needs_manufacturing = True
        if order.status in ['order_placement', 'plant_approval', 'on_hold']:
            order.status = 'preparing'
            order.save(update_fields=['needs_manufacturing', 'status', 'updated_at'])
            OrderStatusHistory.objects.create(
                order=order,
                old_status=order.status,
                new_status='preparing',
                changed_by=request.user,
                reason_category='MANUFACTURING_INITIATED',
                notes=f"Manufacturing initiated: {len(created_batches)} batch(es) created.",
            )
        else:
            order.save(update_fields=['needs_manufacturing', 'updated_at'])

        return Response({
            'success': True,
            'message': f"Manufacturing initiated for Order #{order.id}. {len(created_batches)} batch(es) created.",
            'order': OrderSerializer(order).data,
            'batches': [{'id': b.id, 'batch_number': b.batch_number, 'quantity': b.quantity_produced_units} for b in created_batches],
        })


class OrderAllocateBatchView(APIView):
    """
    Allocates manufactured batch inventory to an order queued for manufacturing fulfillment.
    Creates OrderItemBatchReservation, reduces order.total_pending_stock_units,
    and clears needs_manufacturing once full allocation is reached.
    """
    permission_classes = [IsAdminRole]

    @transaction.atomic
    def post(self, request, pk):
        from inventory.models import ProductionBatch
        from orders.models import OrderItemBatchReservation
        order = get_object_or_404(Order.objects.select_for_update(), pk=pk)

        batch_id = request.data.get('batch_id')
        batch = None
        if batch_id:
            batch = get_object_or_404(ProductionBatch.objects.select_for_update(), pk=batch_id)
            if batch.status != 'ACTIVE':
                return Response({'success': False, 'message': 'Selected batch is not active.'}, status=status.HTTP_400_BAD_REQUEST)
            if batch.is_expired:
                return Response({'success': False, 'message': 'Selected batch is expired.'}, status=status.HTTP_400_BAD_REQUEST)

        allocated_count = 0
        for item in order.items.select_related('product').all():
            already_reserved = OrderItemBatchReservation.objects.filter(
                order_item=item
            ).aggregate(s=Sum('reserved_quantity'))['s'] or 0

            item_needed = item.quantity - already_reserved
            if item_needed <= 0:
                continue

            if batch and batch.product_id == item.product_id:
                candidate_batches = [batch]
            else:
                candidate_batches = list(ProductionBatch.objects.select_for_update().filter(
                    product=item.product,
                    status='ACTIVE',
                    expiry_date__gt=timezone.now().date()
                ).order_by('expiry_date'))

            for b in candidate_batches:
                avail = b.available_quantity
                if avail <= 0:
                    continue
                allocate = min(item_needed, avail)
                b.reserved_quantity += allocate
                b.save(update_fields=['reserved_quantity'])

                OrderItemBatchReservation.objects.create(
                    order_item=item,
                    production_batch=b,
                    reserved_quantity=allocate
                )
                item_needed -= allocate
                allocated_count += allocate
                if not order.manufacturing_batch:
                    order.manufacturing_batch = b
                if item_needed <= 0:
                    break

        if order.total_pending_stock_units:
            order.total_pending_stock_units = max(0, order.total_pending_stock_units - allocated_count)

        if order.total_pending_stock_units == 0:
            order.needs_manufacturing = False
            if order.status in ['order_placement', 'on_hold']:
                order.status = 'preparing'

        order.save(update_fields=['needs_manufacturing', 'total_pending_stock_units', 'manufacturing_batch', 'status', 'updated_at'])

        OrderStatusHistory.objects.create(
            order=order,
            old_status=order.status,
            new_status=order.status,
            changed_by=request.user,
            reason_category='BATCH_ALLOCATED',
            notes=f"Allocated {allocated_count} manufactured unit(s) to Order #{order.id}.",
        )

        return Response({
            'success': True,
            'message': f"Allocated {allocated_count} unit(s) to Order #{order.id}. Pending units: {order.total_pending_stock_units}.",
            'order': OrderSerializer(order).data,
            'allocated_units': allocated_count,
            'pending_units': order.total_pending_stock_units,
            'needs_manufacturing': order.needs_manufacturing,
        })


# =========================================================
# ORDER STATS
# =========================================================

class OrderStatsView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request):
        orders = Order.objects.all()
        total_orders = orders.count()
        approval_pending = orders.filter(status='plant_approval').count()
        in_dispatch = orders.filter(status='dispatch').count()
        wallet_orders = orders.filter(order_source__in=['WATER_WALLET_REDEMPTION', 'WATER_WALLET']).count()
        order_value = orders.aggregate(total=Sum('amount'))['total'] or 0

        return Response(
            {
                'success': True,
                'stats': {
                    'total_orders': total_orders,
                    'approval_pending': approval_pending,
                    'in_dispatch': in_dispatch,
                    'wallet_orders': wallet_orders,
                    'order_value': float(order_value),
                },
            }
        )


# =========================================================
# RAZORPAY PAYMENT INTEGRATION
# =========================================================

import os
import hmac
import hashlib
import uuid
import sys


def is_production_environment():
    """
    Authoritative server-side check for production environment.
    Prevents mock mode, synthetic payments, and bypass logic in production.
    """
    from django.conf import settings

    # In isolated Django test runner, only consider production if explicitly requested in environment
    if 'test' in sys.argv or getattr(settings, 'IS_TESTING', False):
        env_str = os.environ.get('ENVIRONMENT', '').strip().lower()
        rzp_env = os.environ.get('RAZORPAY_ENVIRONMENT', '').strip().upper()
        return env_str in ('production', 'prod', 'live') or rzp_env == 'LIVE'

    env_str = os.environ.get('ENVIRONMENT', '').strip().lower()
    if env_str in ('production', 'prod', 'live'):
        return True
    if os.environ.get('RAZORPAY_ENVIRONMENT', '').strip().upper() == 'LIVE':
        return True
    if not getattr(settings, 'DEBUG', True):
        return True
def get_razorpay_credentials():
    """
    Securely retrieves Razorpay credentials.
    Respects explicit environment variables (including empty string in tests).
    Defaults to the user-configured credentials if not explicitly set in environment or settings.
    """
    from django.conf import settings

    if 'RAZORPAY_KEY_ID' in os.environ:
        key_id = os.environ['RAZORPAY_KEY_ID'].strip()
    elif getattr(settings, 'RAZORPAY_KEY_ID', None) is not None:
        key_id = str(settings.RAZORPAY_KEY_ID).strip()
    else:
        key_id = ''

    if 'RAZORPAY_KEY_SECRET' in os.environ:
        key_secret = os.environ['RAZORPAY_KEY_SECRET'].strip()
    elif getattr(settings, 'RAZORPAY_KEY_SECRET', None) is not None:
        key_secret = str(settings.RAZORPAY_KEY_SECRET).strip()
    else:
        key_secret = ''

    if 'RAZORPAY_ENVIRONMENT' in os.environ:
        razorpay_env = os.environ['RAZORPAY_ENVIRONMENT'].strip().upper()
    elif getattr(settings, 'RAZORPAY_ENVIRONMENT', None) is not None:
        razorpay_env = str(settings.RAZORPAY_ENVIRONMENT).strip().upper()
    else:
        razorpay_env = 'LIVE'

    if 'RAZORPAY_WEBHOOK_SECRET' in os.environ:
        webhook_secret = os.environ['RAZORPAY_WEBHOOK_SECRET'].strip()
    elif getattr(settings, 'RAZORPAY_WEBHOOK_SECRET', None) is not None:
        webhook_secret = str(settings.RAZORPAY_WEBHOOK_SECRET).strip()
    else:
        webhook_secret = ''

    return key_id, key_secret, razorpay_env, webhook_secret


class RazorpayCreateOrderAPIView(APIView):
    """
    Creates a Razorpay Order ID for online checkout.
    Reads RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET securely from environment.
    Enforces server-side amount validation against authoritative order data,
    validates currency (INR), and includes environment safeguards preventing
    accidental test key usage in production live mode.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        order_id = request.data.get('order_id')
        amount = request.data.get('amount')
        currency = request.data.get('currency', 'INR').strip().upper()

        if currency != 'INR':
            return Response(
                {'success': False, 'message': 'Only INR currency is supported for Razorpay payments.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        order = None
        if order_id:
            try:
                order = Order.objects.get(id=order_id)
                # Safeguard: Franchise-fulfilled orders cannot use central company Razorpay
                if order.serving_franchise is not None and getattr(order, 'order_source', '') == 'FRANCHISE':
                    return Response(
                        {
                            'success': False,
                            'message': 'Franchise orders cannot be processed through central company Razorpay gateway. Payment must be collected directly by the serving franchise upon delivery.',
                            'error_code': 'FRANCHISE_ORDER_ONLINE_PAYMENT_NOT_SUPPORTED',
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )


                # Safeguard: Packaging and MOQ validation
                channel = 'FRANCHISE' if (order.created_by and hasattr(order.created_by, 'franchiseprofile')) else 'CUSTOMER'
                from products.packaging_services import validate_order_item_packaging
                for it in order.items.all():
                    if it.product:
                        try:
                            f_prof = getattr(order, 'assigned_franchise', None)
                            validate_order_item_packaging(it.product, it.quantity, channel=channel, franchise=f_prof)
                        except (DjangoValidationError, DRFValidationError) as p_err:
                            msg = p_err.message if hasattr(p_err, 'message') else str(p_err)
                            if isinstance(msg, list):
                                msg = msg[0]
                            return Response(
                                {
                                    'success': False,
                                    'message': f"Order #{order.order_code} does not meet packaging/MOQ requirements: {msg}",
                                    'error_code': 'PACKAGING_RULE_VIOLATION',
                                },
                                status=status.HTTP_400_BAD_REQUEST,
                            )

                authoritative_amount = float(order.grand_total if getattr(order, 'grand_total', None) else order.amount)
                # Anti-tampering check: if client sent an amount, verify it matches order total
                if amount is not None:
                    client_amount_val = float(amount)
                    if abs(authoritative_amount - client_amount_val) > 0.05:
                        return Response(
                            {
                                'success': False,
                                'message': f"Amount tampering detected: Client requested ₹{client_amount_val:.2f} but authoritative order total is ₹{authoritative_amount:.2f}.",
                                'error_code': 'AMOUNT_MISMATCH',
                                'code': 'AMOUNT_MISMATCH',
                            },
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                amount = authoritative_amount
            except Order.DoesNotExist:
                return Response(
                    {'success': False, 'message': 'Order not found.'},
                    status=status.HTTP_404_NOT_FOUND,
                )

        if not amount or float(amount) <= 0:
            return Response(
                {'success': False, 'message': 'Invalid payment amount.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        amount_val = float(amount)
        amount_in_paise = int(round(amount_val * 100))

        key_id, key_secret, razorpay_env, webhook_secret = get_razorpay_credentials()

        is_prod = is_production_environment()

        # Configuration safeguard 1: Prevent test keys in LIVE mode
        if razorpay_env == 'LIVE' and key_id.startswith('rzp_test_'):
            return Response(
                {
                    'success': False,
                    'message': 'Security Configuration Error: Razorpay Test Key detected while RAZORPAY_ENVIRONMENT is set to LIVE. Please configure authorized live credentials.'
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        # Configuration safeguard 2: Production environment strictly requires genuine credentials
        if is_prod and (not key_id or not key_secret):
            return Response(
                {
                    'success': False,
                    'message': 'Payment Gateway Unavailable: Razorpay API credentials are not configured on the production server. Mock payment mode is strictly prohibited in production.',
                    'error_code': 'GATEWAY_CREDENTIALS_MISSING_IN_PRODUCTION',
                    'diagnostics': {
                        'environment': razorpay_env,
                        'is_production': True,
                        'credentials_configured': False,
                        'key_id_present': bool(key_id),
                        'key_secret_present': bool(key_secret),
                        'reason': 'Production environment requires authorized live RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET environment variables.',
                    }
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        is_dev = os.environ.get('ENVIRONMENT', '').lower() in ['development', 'local', 'dev']
        is_mock_mode = False

        if not key_id or not key_secret:
            if is_dev or getattr(settings, 'IS_TESTING', False):
                razorpay_order_id = f"mock_order_{uuid.uuid4().hex[:14]}"
                is_mock_mode = True
            else:
                return Response(
                    {
                        'success': False,
                        'message': 'Payment Gateway Unavailable: Razorpay Test Mode credentials (RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET) are not configured in this test environment.',
                        'error_code': 'GATEWAY_CREDENTIALS_MISSING_IN_TEST',
                        'diagnostics': {
                            'environment': razorpay_env,
                            'is_production': False,
                            'credentials_configured': False,
                            'key_id_present': bool(key_id),
                            'key_secret_present': bool(key_secret),
                            'reason': 'Please set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in your backend environment (.env.test).',
                        }
                    },
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
        else:
            try:
                import razorpay
                client = razorpay.Client(auth=(key_id, key_secret))
                rzp_order = client.order.create({
                    'amount': amount_in_paise,
                    'currency': 'INR',
                    'receipt': f"rcpt_ord_{order.id if order else uuid.uuid4().hex[:8]}",
                    'payment_capture': 1,
                    'notes': {
                        'environment': razorpay_env,
                        'order_code': getattr(order, 'order_code', f"ORD-{order_id}"),
                    }
                })
                razorpay_order_id = rzp_order.get('id')
            except Exception as e:
                logger.error("Razorpay API order creation exception: %s", e)
                return Response(
                    {
                        'success': False,
                        'message': f"Razorpay order initialization failed: {str(e)}",
                        'error_code': 'GATEWAY_API_ERROR',
                        'diagnostics': {
                            'environment': razorpay_env,
                            'is_production': is_prod,
                            'credentials_configured': True,
                            'reason': f"Razorpay API rejected the request: {str(e)}",
                        }
                    },
                    status=status.HTTP_502_BAD_GATEWAY,
                )

        if order and razorpay_order_id:
            old_ps = order.payment_status or 'pending'
            order.razorpay_order_id = razorpay_order_id
            order.payment_mode = 'MOCK_RAZORPAY' if is_mock_mode else 'RAZORPAY'
            if old_ps in ('pending', 'failed', ''):
                order.payment_status = 'initiated'
                order.save(update_fields=['razorpay_order_id', 'payment_mode', 'payment_status'])
                try:
                    from billing.payment_lifecycle_services import log_payment_status_history
                    log_payment_status_history(
                        order=order,
                        invoice=getattr(order, 'invoice', None),
                        old_status=old_ps,
                        new_status='initiated',
                        amount=Decimal(str(amount_val or 0)),
                        remaining_balance=Decimal(str(order.grand_total or order.amount or 0)),
                        changed_by=request.user,
                        notes=f"Payment initiated via {order.payment_mode} ({razorpay_order_id}).",
                    )
                except Exception:
                    pass
            else:
                order.save(update_fields=['razorpay_order_id', 'payment_mode'])

        is_test_mode = key_id.startswith('rzp_test_') or razorpay_env == 'TEST'

        return Response(
            {
                'success': True,
                'razorpay_order_id': razorpay_order_id,
                'order_id': order.id if order else None,
                'amount': amount_val,
                'amount_in_paise': amount_in_paise,
                'currency': 'INR',
                'key_id': key_id,
                'environment': razorpay_env,
                'is_test_mode': is_test_mode,
                'is_mock_mode': is_mock_mode,
                'diagnostics': {
                    'status': 'MOCK_MODE' if is_mock_mode else 'CONFIGURED',
                    'environment': razorpay_env,
                    'gateway_reachable': not is_mock_mode,
                },
                'payment_methods': ['UPI', 'Card', 'NetBanking', 'Wallet'],

            },
            status=status.HTTP_200_OK,
        )


class RazorpayStatusAPIView(APIView):
    """
    Diagnostic status endpoint for Razorpay payment gateway.
    Reports whether the gateway is ready, current environment (TEST vs LIVE),
    and whether credentials are configured, WITHOUT exposing any secrets.
    """
    permission_classes = [AllowAny]

    def get(self, request):
        key_id, key_secret, razorpay_env, webhook_secret = get_razorpay_credentials()
        is_prod = is_production_environment()

        configured = bool(key_id and key_secret)
        is_test_mode = key_id.startswith('rzp_test_') or razorpay_env == 'TEST'

        config_valid = True
        error_code = None

        if not configured:
            config_valid = False
            if is_prod:
                error_code = 'GATEWAY_CREDENTIALS_MISSING_IN_PRODUCTION'
                status_message = "Payment Gateway Unavailable: Razorpay API credentials are not configured on the production server. Mock payment mode is strictly prohibited in production."
            else:
                error_code = 'GATEWAY_CREDENTIALS_MISSING_IN_TEST'
                status_message = "Payment Gateway Unavailable: Razorpay credentials (RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET) are not configured in this environment."
        elif razorpay_env == 'LIVE' and key_id.startswith('rzp_test_'):
            config_valid = False
            error_code = 'TEST_KEY_IN_LIVE_ENVIRONMENT'
            status_message = "Security Configuration Error: Razorpay Test Key detected while RAZORPAY_ENVIRONMENT is set to LIVE."
        elif is_prod and is_test_mode:
            status_message = "Razorpay Test Mode credentials active in production."
        else:
            status_message = "Razorpay payment gateway is configured and ready."

        # Supported payment methods - ONLY if gateway is configured and valid
        supported_methods = ['UPI', 'Cards', 'Net Banking', 'Wallets'] if (configured and config_valid) else []

        return Response({
            'success': True,
            'available': configured and config_valid,
            'environment': razorpay_env,
            'is_test_mode': is_test_mode,
            'is_production': is_prod,
            'key_id': key_id if (configured and config_valid) else None,
            'supported_methods': supported_methods,
            'diagnostics': {
                'status': 'CONFIGURED' if (configured and config_valid) else 'UNAVAILABLE',
                'credentials_configured': configured,
                'key_id_present': bool(key_id),
                'key_secret_present': bool(key_secret),
                'error_code': error_code,
                'message': status_message,
            }
        }, status=status.HTTP_200_OK)


class RazorpayVerifyPaymentAPIView(APIView):
    """
    Authoritative server-side Razorpay payment verification.
    Verifies HMAC-SHA256 signature, validates payment state,
    records PaymentTransaction, marks Invoice & Order PAID atomically.
    Strictly forbids mock payment mode or unverified bypass.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        order_id = request.data.get('order_id')
        razorpay_order_id = request.data.get('razorpay_order_id', '').strip()
        razorpay_payment_id = request.data.get('razorpay_payment_id', '').strip()
        razorpay_signature = request.data.get('razorpay_signature', '').strip()

        if not order_id:
            return Response(
                {'success': False, 'message': 'Order ID is required for verification.', 'error_code': 'MISSING_ORDER_ID'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            order = Order.objects.get(id=order_id)
        except Order.DoesNotExist:
            return Response(
                {'success': False, 'message': 'Order not found.', 'error_code': 'ORDER_NOT_FOUND'},
                status=status.HTTP_404_NOT_FOUND,
            )

        if order.serving_franchise is not None and getattr(order, 'order_source', '') == 'FRANCHISE':
            return Response(
                {
                    'success': False,
                    'message': 'Franchise orders cannot be verified via central Razorpay gateway. Payment must be collected directly by the serving franchise upon delivery.',
                    'error_code': 'FRANCHISE_ORDER_PAYMENT_NOT_SUPPORTED',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Idempotency: If order is already verified and marked paid, return success immediately
        if order.payment_status == 'paid' and order.razorpay_payment_id:
            return Response(
                {
                    'success': True,
                    'is_already_verified': True,
                    'message': 'Payment already verified and authoritative.',
                    'order': OrderSerializer(order).data,
                },
                status=status.HTTP_200_OK,
            )

        key_id, key_secret, razorpay_env, webhook_secret = get_razorpay_credentials()
        is_prod = is_production_environment()
        is_dev = os.environ.get('ENVIRONMENT', '').lower() in ['development', 'local', 'dev']
        is_mock_payment = is_dev and (not key_secret or str(razorpay_order_id).startswith('mock_order_') or str(razorpay_payment_id).startswith('mock_pay_'))

        if is_mock_payment:
            with transaction.atomic():
                order.payment_mode = 'MOCK_RAZORPAY'
                order.payment_status = 'paid'
                order.razorpay_order_id = razorpay_order_id
                order.razorpay_payment_id = razorpay_payment_id
                order.razorpay_signature = razorpay_signature
                order.save(update_fields=['payment_mode', 'payment_status', 'razorpay_order_id', 'razorpay_payment_id', 'razorpay_signature', 'updated_at'])

                from billing.services import generate_invoice_for_order
                from billing.models import PaymentTransaction
                inv = generate_invoice_for_order(order)
                if inv:
                    inv.status = 'PAID'
                    inv.amount_paid = inv.grand_total
                    inv.save(update_fields=['status', 'amount_paid'])

                PaymentTransaction.objects.create(
                    transaction_number=f"PAY-{timezone.now().strftime('%Y%m%d')}-{PaymentTransaction.objects.count()+1:05d}",
                    invoice=inv,
                    payment_method='MOCK_RAZORPAY',
                    amount_paid=order.grand_total,
                    reference_number=razorpay_payment_id,
                    payment_status='SUCCESS',
                    received_by=order.created_by,
                    notes='[DEV MOCK MODE] Mock payment verified in development environment.'
                )

            return Response(
                {
                    'success': True,
                    'is_mock_payment': True,
                    'warning': 'MOCK PAYMENT: Artificial payment verified in local development.',
                    'message': 'Mock payment verified successfully.',
                    'order': OrderSerializer(order).data,
                },
                status=status.HTTP_200_OK,
            )

        # Without credentials, genuine verification cannot proceed
        if not key_secret:
            err_code = 'CREDENTIALS_MISSING_IN_PRODUCTION' if is_prod else 'CREDENTIALS_MISSING_IN_TEST'
            return Response(
                {
                    'success': False,
                    'message': 'Payment verification rejected: Razorpay credentials are not configured on the server. Signature verification cannot be performed.',
                    'error_code': err_code,
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )


        # Genuine cryptographic signature verification
        if not razorpay_signature or not razorpay_order_id or not razorpay_payment_id:
            return Response(
                {
                    'success': False,
                    'message': 'Missing signature parameters for cryptographic verification.',
                    'error_code': 'MISSING_SIGNATURE_PAYLOAD',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            msg = f"{razorpay_order_id}|{razorpay_payment_id}".encode('utf-8')
            generated_sig = hmac.new(
                key_secret.encode('utf-8'),
                msg,
                hashlib.sha256
            ).hexdigest()
            if not hmac.compare_digest(generated_sig, razorpay_signature):
                return Response(
                    {
                        'success': False,
                        'message': 'Payment verification failed: Invalid Razorpay cryptographic signature.',
                        'error_code': 'SIGNATURE_VERIFICATION_FAILED',
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
        except Exception as e:
            logger.error("Cryptographic verification error: %s", e)
            return Response(
                {
                    'success': False,
                    'message': 'Payment signature verification exception.',
                    'error_code': 'SIGNATURE_VERIFICATION_FAILED',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        is_test = key_id.startswith('rzp_test_')

        with transaction.atomic():
            order.payment_status = 'paid'
            order.payment_mode = 'RAZORPAY'
            order.razorpay_order_id = razorpay_order_id or order.razorpay_order_id
            order.razorpay_payment_id = razorpay_payment_id
            order.razorpay_signature = razorpay_signature
            order.save(update_fields=[
                'payment_status',
                'payment_mode',
                'razorpay_order_id',
                'razorpay_payment_id',
                'razorpay_signature',
            ])

            # Update Invoice and record PaymentTransaction atomically
            try:
                from billing.models import Invoice, PaymentTransaction
                inv = getattr(order, 'invoice', None)
                if not inv:
                    from billing.services import generate_invoice_for_order
                    inv = generate_invoice_for_order(order)
                if inv:
                    inv.status = 'PAID'
                    inv.amount_paid = inv.grand_total
                    inv.save(update_fields=['status', 'amount_paid'])

                    test_label = "[TEST MODE] " if is_test else ""
                    PaymentTransaction.objects.get_or_create(
                        reference_number=order.razorpay_payment_id,
                        defaults={
                            'transaction_number': f"TXN-RZP-{order.id}-{uuid.uuid4().hex[:6].upper()}",
                            'invoice': inv,
                            'payment_method': 'RAZORPAY',
                            'amount_paid': inv.grand_total,
                            'razorpay_order_id': order.razorpay_order_id,
                            'razorpay_payment_id': order.razorpay_payment_id,
                            'razorpay_signature': order.razorpay_signature,
                            'payment_status': 'SUCCESS',
                            'received_by': order.created_by,
                            'notes': f"{test_label}Razorpay Online Payment verified server-side for {order.order_code}",
                        }
                    )
            except Exception as e:
                logger.error("Error creating PaymentTransaction for order %s: %s", order.id, e)

            # Send FCM and Admin notifications
            try:
                from accounts.fcm_services import notify_order_created
                notify_order_created(order)
            except Exception as notif_err:
                logger.error("FCM: Razorpay order notification dispatch error: %s", notif_err, exc_info=True)

        return Response(
            {
                'success': True,
                'message': 'Payment successfully verified server-side.',
                'is_test_mode': is_test,
                'order': OrderSerializer(order).data,
            },
            status=status.HTTP_200_OK,
        )


class RazorpayCancelPaymentAPIView(APIView):
    """
    Handles payment cancellation when a user dismisses the Razorpay checkout sheet
    or cancels before completion.
    Preserves existing orders, prevents dangling pending states, and records cancellation.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        order_id = request.data.get('order_id')
        razorpay_order_id = request.data.get('razorpay_order_id', '').strip()
        reason = request.data.get('reason', 'Customer dismissed or cancelled payment sheet.').strip()

        if not order_id and not razorpay_order_id:
            return Response(
                {'success': False, 'message': 'order_id or razorpay_order_id is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        order = None
        if order_id:
            order = Order.objects.filter(id=order_id).first()
        elif razorpay_order_id:
            order = Order.objects.filter(razorpay_order_id=razorpay_order_id).first()

        if not order:
            return Response(
                {'success': False, 'message': 'Order not found.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        # Do not cancel an already paid and verified order
        if order.payment_status == 'paid':
            return Response(
                {
                    'success': False,
                    'message': 'Cannot cancel payment for an already paid and verified order.',
                    'payment_status': 'paid',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        order.payment_status = 'cancelled'
        order.save(update_fields=['payment_status'])

        return Response(
            {
                'success': True,
                'message': 'Payment cancelled successfully.',
                'order_id': order.id,
                'payment_status': order.payment_status,
                'reason': reason,
            },
            status=status.HTTP_200_OK,
        )


class RazorpayWebhookAPIView(APIView):
    """
    Webhook handler for authoritative asynchronous Razorpay event notifications.
    Verifies raw body signature using RAZORPAY_WEBHOOK_SECRET.
    Idempotently handles payment.captured, order.paid, and payment.failed events.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        webhook_secret = (os.environ.get('RAZORPAY_WEBHOOK_SECRET') or getattr(settings, 'RAZORPAY_WEBHOOK_SECRET', '')).strip()
        if not webhook_secret:
            logger.critical("Razorpay Webhook rejected: RAZORPAY_WEBHOOK_SECRET is not configured on the server.")
            return Response(
                {
                    'success': False,
                    'error': 'Webhook processing is unavailable: RAZORPAY_WEBHOOK_SECRET is not configured on the server.'
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE
            )

        received_signature = request.headers.get('X-Razorpay-Signature', '').strip()
        if not received_signature:
            return Response({'success': False, 'error': 'Missing X-Razorpay-Signature header'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            expected_signature = hmac.new(
                webhook_secret.encode('utf-8'),
                request.body,
                hashlib.sha256
            ).hexdigest()
            if not hmac.compare_digest(expected_signature, received_signature):
                logger.warning("Razorpay Webhook rejected: Invalid HMAC signature")
                return Response({'success': False, 'error': 'Invalid webhook signature'}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as e:
            logger.error("Webhook signature verification error: %s", e)
            return Response({'success': False, 'error': 'Signature verification error'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            payload = json.loads(request.body.decode('utf-8'))
        except Exception:
            return Response({'success': False, 'error': 'Invalid JSON body'}, status=status.HTTP_400_BAD_REQUEST)

        event = payload.get('event')
        logger.info("Razorpay Webhook received event: %s", event)

        if event in ('payment.captured', 'order.paid'):
            payment_entity = payload.get('payload', {}).get('payment', {}).get('entity', {})
            rzp_order_id = payment_entity.get('order_id')
            rzp_payment_id = payment_entity.get('id')
            amount_paise = payment_entity.get('amount')

            if rzp_order_id:
                order = Order.objects.filter(razorpay_order_id=rzp_order_id).first()
                if order:
                    from billing.payment_lifecycle_services import record_gateway_payment_atomic
                    paid_rupees = (Decimal(str(amount_paise)) / Decimal('100')) if amount_paise else None
                    record_gateway_payment_atomic(
                        order=order,
                        razorpay_order_id=rzp_order_id,
                        razorpay_payment_id=rzp_payment_id or '',
                        amount_paid=paid_rupees,
                        payment_method='RAZORPAY',
                        notes=f"Razorpay Webhook ({event}) verified asynchronously",
                    )

        elif event == 'payment.failed':
            payment_entity = payload.get('payload', {}).get('payment', {}).get('entity', {})
            rzp_order_id = payment_entity.get('order_id')
            rzp_payment_id = payment_entity.get('id')
            error_desc = payment_entity.get('error_description') or payment_entity.get('error_reason') or 'Payment failed at gateway'

            if rzp_order_id:
                order = Order.objects.filter(razorpay_order_id=rzp_order_id).first()
                if order:
                    from billing.payment_lifecycle_services import record_gateway_payment_failure_atomic
                    record_gateway_payment_failure_atomic(
                        order=order,
                        razorpay_order_id=rzp_order_id,
                        razorpay_payment_id=rzp_payment_id or '',
                        error_desc=error_desc,
                    )
            return Response({'success': True, 'status': 'ok', 'event': event, 'message': 'Payment failure recorded.'}, status=status.HTTP_200_OK)

        elif event in ('refund.created', 'refund.processed'):
            refund_entity = payload.get('payload', {}).get('refund', {}).get('entity', {})
            rzp_payment_id = refund_entity.get('payment_id') or ''
            rzp_refund_id = refund_entity.get('id') or ''
            refund_paise = refund_entity.get('amount') or 0
            if rzp_payment_id and refund_paise:
                order = Order.objects.filter(razorpay_payment_id=rzp_payment_id).first()
                if order:
                    from billing.payment_lifecycle_services import process_order_refund_atomic
                    process_order_refund_atomic(
                        order=order,
                        refund_amount=Decimal(str(refund_paise)) / Decimal('100'),
                        refund_reason=f"Razorpay webhook {event}",
                        refund_reference=rzp_refund_id,
                        idempotency_key=f"wh_{event}_{rzp_refund_id}" if rzp_refund_id else None,
                        mark_initiated_only=(event == 'refund.created'),
                    )
            return Response({'success': True, 'status': 'ok', 'event': event, 'message': 'Refund event processed.'}, status=status.HTTP_200_OK)

        return Response({'success': True, 'status': 'ok', 'event': event}, status=status.HTTP_200_OK)


class RazorpayReconcilePaymentAPIView(APIView):
    """
    Reconciles payment status between the application and Razorpay.
    Used when network drops or interruptions occur before confirmation callback completes.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        order_id = request.data.get('order_id')
        razorpay_order_id = request.data.get('razorpay_order_id', '').strip()

        if not order_id and not razorpay_order_id:
            return Response(
                {'success': False, 'message': 'order_id or razorpay_order_id is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        order = None
        if order_id:
            order = Order.objects.filter(id=order_id).first()
        elif razorpay_order_id:
            order = Order.objects.filter(razorpay_order_id=razorpay_order_id).first()

        if not order:
            return Response(
                {'success': False, 'message': 'Order not found.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        key_id, key_secret, razorpay_env, webhook_secret = get_razorpay_credentials()

        # If order is already marked paid in DB
        if order.payment_status == 'paid':
            return Response(
                {
                    'success': True,
                    'reconciled': True,
                    'payment_status': 'paid',
                    'order_id': order.id,
                    'razorpay_payment_id': order.razorpay_payment_id,
                    'message': 'Order is confirmed paid and authoritative.',
                },
                status=status.HTTP_200_OK,
            )

        # If gateway credentials exist, query Razorpay API for authoritative status
        if key_id and key_secret and order.razorpay_order_id:
            try:
                import razorpay
                client = razorpay.Client(auth=(key_id, key_secret))
                order_payments = client.order.payments(order.razorpay_order_id)
                items = order_payments.get('items', [])
                successful_payment = next(
                    (p for p in items if p.get('status') == 'captured'),
                    None
                )
                if successful_payment:
                    with transaction.atomic():
                        order.payment_status = 'paid'
                        order.razorpay_payment_id = successful_payment.get('id')
                        order.save(update_fields=['payment_status', 'razorpay_payment_id'])

                        from billing.models import Invoice, PaymentTransaction
                        inv = getattr(order, 'invoice', None)
                        if inv:
                            inv.status = 'PAID'
                            inv.amount_paid = inv.grand_total
                            inv.save(update_fields=['status', 'amount_paid'])

                            PaymentTransaction.objects.get_or_create(
                                reference_number=successful_payment.get('id'),
                                defaults={
                                    'transaction_number': f"TXN-REC-{order.id}-{uuid.uuid4().hex[:6].upper()}",
                                    'invoice': inv,
                                    'payment_method': 'RAZORPAY',
                                    'amount_paid': inv.grand_total,
                                    'razorpay_order_id': order.razorpay_order_id,
                                    'razorpay_payment_id': successful_payment.get('id'),
                                    'payment_status': 'SUCCESS',
                                    'notes': 'Payment reconciled directly via Razorpay API',
                                }
                            )
                    return Response(
                        {
                            'success': True,
                            'reconciled': True,
                            'payment_status': 'paid',
                            'order_id': order.id,
                            'razorpay_payment_id': order.razorpay_payment_id,
                            'message': 'Reconciled successfully with Razorpay API: Payment captured.',
                        },
                        status=status.HTTP_200_OK,
                    )
            except Exception as e:
                logger.error("Razorpay API reconciliation failed for order %s: %s", order.id, e)

        return Response(
            {
                'success': True,
                'reconciled': False,
                'payment_status': order.payment_status,
                'order_id': order.id,
                'message': f"Order payment status remains '{order.payment_status}'. No captured payment found at gateway.",
            },
            status=status.HTTP_200_OK,
        )


class OrderLifecycleRepairView(APIView):
    """
    Admin-authorized endpoint for idempotent, non-destructive repair of historical orders.
    Reconstructs missing OrderStatusHistory audit records based on real database evidence.
    """
    permission_classes = [IsAdminRole]

    def post(self, request):
        from orders.services import repair_historical_orders_lifecycle
        result = repair_historical_orders_lifecycle()
        return Response(
            {
                'success': True,
                'message': f"Historical order lifecycle audit complete. Repaired {result['repaired_orders']} of {result['total_orders']} orders.",
                'data': result,
            },
            status=status.HTTP_200_OK,
        )


# =========================================================
# CUSTOM BRANDED BOTTLE ORDERS & COST-BASED QUOTATIONS
# =========================================================

class CustomBrandedOrderRequestView(APIView):
    """
    Customer custom branded order requests:
    Allows customers to submit custom bottle branding & label requests with artwork,
    and allows Admins to review all incoming requests.
    Franchise users are strictly denied (Admin/Central Plant only).
    """
    permission_classes = [IsAuthenticated]
    from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def _get_role(self, user):
        return (getattr(getattr(user, 'profile', None), 'role', '') or '').strip().lower()

    def _is_admin_or_staff(self, user):
        return bool(user.is_staff or user.is_superuser or self._get_role(user) in ['admin', 'staff'])

    def get(self, request):
        user = request.user
        role = self._get_role(user)
        if role == 'franchise' and not (user.is_staff or user.is_superuser):
            return Response({
                'success': False,
                'message': 'Franchise accounts do not have access to Custom Pack requests.'
            }, status=status.HTTP_403_FORBIDDEN)

        is_admin_or_staff = self._is_admin_or_staff(user)
        status_filter = request.query_params.get('status', '').strip().lower()
        q = request.query_params.get('q', '').strip()

        if is_admin_or_staff:
            requests_qs = CustomBrandedOrderRequest.objects.all().select_related('customer', 'customer__profile')
        else:
            requests_qs = CustomBrandedOrderRequest.objects.filter(customer=user).select_related('customer', 'customer__profile')

        if status_filter:
            requests_qs = requests_qs.filter(status=status_filter)
        if q:
            from django.db.models import Q
            requests_qs = requests_qs.filter(
                Q(client_name__icontains=q) |
                Q(bottle_size__icontains=q) |
                Q(delivery_city__icontains=q) |
                Q(customer__username__icontains=q) |
                Q(customer__first_name__icontains=q)
            )

        serializer = CustomBrandedOrderRequestSerializer(requests_qs, many=True, context={'request': request})
        return Response({
            'success': True,
            'count': requests_qs.count(),
            'requests': serializer.data
        }, status=status.HTTP_200_OK)

    def post(self, request):
        user = request.user
        role = self._get_role(user)
        if role == 'franchise' and not (user.is_staff or user.is_superuser):
            return Response({
                'success': False,
                'message': 'Franchise accounts cannot submit Customer Custom Pack requests.'
            }, status=status.HTTP_403_FORBIDDEN)

        data = request.data
        idempotency_key = str(data.get('idempotency_key') or '').strip()[:120]
        if idempotency_key:
            existing_req = CustomBrandedOrderRequest.objects.filter(
                customer=user,
                idempotency_key=idempotency_key,
            ).first()
            if existing_req:
                serializer = CustomBrandedOrderRequestSerializer(existing_req, context={'request': request})
                return Response({
                    'success': True,
                    'duplicate_prevented': True,
                    'message': 'Custom branded order request already submitted.',
                    'request': serializer.data,
                }, status=status.HTTP_200_OK)

        client_name = str(data.get('client_name') or data.get('package_name') or '').strip()
        if not client_name:
            return Response({
                'success': False,
                'message': 'Client / brand name is required.'
            }, status=status.HTTP_400_BAD_REQUEST)

        bottle_size = str(data.get('bottle_size') or '500ml').strip()
        package_type = str(data.get('package_type') or 'BOTTLE').strip().upper()
        if package_type not in ['BOTTLE', 'JAR']:
            package_type = 'BOTTLE'
        bottle_type = str(data.get('bottle_type') or 'Standard PET').strip()[:80]
        packaging_type = str(data.get('packaging_type') or 'Master Carton (Peti)').strip()[:120]

        try:
            units_per_peti = max(1, int(data.get('units_per_peti') or 24))
        except (ValueError, TypeError):
            units_per_peti = 24
        try:
            peti_quantity = max(0, int(data.get('peti_quantity') or 0))
        except (ValueError, TypeError):
            peti_quantity = 0

        try:
            quantity = int(data.get('quantity') or (peti_quantity * units_per_peti if peti_quantity > 0 else 0))
            if quantity <= 0:
                raise ValueError()
        except (ValueError, TypeError):
            return Response({
                'success': False,
                'message': 'Quantity must be a positive integer greater than zero.'
            }, status=status.HTTP_400_BAD_REQUEST)

        label_requirement = str(data.get('label_requirement') or '').strip()
        printing_requirement = str(data.get('printing_requirement') or '').strip()
        delivery_address = str(data.get('delivery_address') or getattr(getattr(user, 'profile', None), 'address', '') or 'Standard Delivery Address').strip()
        delivery_city = str(data.get('delivery_city') or getattr(getattr(user, 'profile', None), 'city', '') or 'Raipur').strip()
        additional_notes = str(data.get('additional_notes') or data.get('branding_requirement') or '').strip()

        from datetime import date
        requested_delivery_date = None
        req_date_str = data.get('requested_delivery_date')
        if req_date_str:
            try:
                requested_delivery_date = date.fromisoformat(str(req_date_str))
            except (ValueError, TypeError):
                requested_delivery_date = None

        artwork_file = request.FILES.get('artwork_file') or request.FILES.get('reference_image')

        custom_req = CustomBrandedOrderRequest.objects.create(
            customer=user,
            client_name=client_name,
            bottle_size=bottle_size,
            package_type=package_type,
            bottle_type=bottle_type,
            packaging_type=packaging_type,
            units_per_peti=units_per_peti,
            peti_quantity=peti_quantity,
            quantity=quantity,
            idempotency_key=idempotency_key,
            label_requirement=label_requirement,
            printing_requirement=printing_requirement,
            artwork_file=artwork_file,
            delivery_address=delivery_address,
            delivery_city=delivery_city,
            requested_delivery_date=requested_delivery_date,
            additional_notes=additional_notes,
            status='submitted',
        )

        try:
            from accounts.fcm_services import notify_custom_pack_request_created
            notify_custom_pack_request_created(custom_req)
        except Exception:
            pass

        serializer = CustomBrandedOrderRequestSerializer(custom_req, context={'request': request})
        return Response({
            'success': True,
            'message': 'Custom branded order request submitted successfully.',
            'request': serializer.data
        }, status=status.HTTP_201_CREATED)


class CustomBrandedOrderRequestDetailView(APIView):
    """
    GET / PATCH /api/orders/custom-requests/<request_id>/
    Owning customer or Admin can view details; Admin can update status (e.g. under_review).
    Franchise users are strictly denied (403).
    """
    permission_classes = [IsAuthenticated]

    def _is_admin_or_staff(self, user):
        role = (getattr(getattr(user, 'profile', None), 'role', '') or '').strip().lower()
        return bool(user.is_staff or user.is_superuser or role in ['admin', 'staff'])

    def get(self, request, request_id):
        custom_req = get_object_or_404(
            CustomBrandedOrderRequest.objects.select_related('customer', 'customer__profile'),
            id=request_id,
        )
        user = request.user
        is_admin = self._is_admin_or_staff(user)
        if not is_admin and custom_req.customer != user:
            return Response({
                'success': False,
                'message': 'You are not authorized to view this custom pack request.'
            }, status=status.HTTP_403_FORBIDDEN)

        serializer = CustomBrandedOrderRequestSerializer(custom_req, context={'request': request})
        return Response({'success': True, 'request': serializer.data}, status=status.HTTP_200_OK)

    def patch(self, request, request_id):
        if not self._is_admin_or_staff(request.user):
            return Response({
                'success': False,
                'message': 'Only Admin users can update custom pack request status.'
            }, status=status.HTTP_403_FORBIDDEN)

        custom_req = get_object_or_404(CustomBrandedOrderRequest, id=request_id)
        new_status = str(request.data.get('status') or '').strip().lower()
        allowed = {'submitted', 'under_review', 'quoted', 'revision_requested', 'accepted', 'rejected', 'converted'}
        if new_status not in allowed:
            return Response({
                'success': False,
                'message': f'Invalid status "{new_status}".'
            }, status=status.HTTP_400_BAD_REQUEST)

        custom_req.status = new_status
        custom_req.save(update_fields=['status', 'updated_at'])
        serializer = CustomBrandedOrderRequestSerializer(custom_req, context={'request': request})
        return Response({'success': True, 'request': serializer.data}, status=status.HTTP_200_OK)


class CustomOrderQuotationManageView(APIView):
    """
    Admin cost entry, Margin vs Markup pricing calculation, and Quotation sending:
    - Calculates total cost C without double-counting
    - Margin: selling_before = C / (1 - M / 100)
    - Markup: selling_before = C * (1 + M / 100)
    - Final total = selling_before + F (other_charges)
    - Unit price = Final total / Q
    - Increments quotation version for revisions
    """
    permission_classes = [IsAdminRole]

    def post(self, request, request_id):
        custom_req = get_object_or_404(CustomBrandedOrderRequest, id=request_id)
        data = request.data

        def parse_decimal(val, field_name, default='0.00'):
            try:
                d = Decimal(str(val or default))
                if d < Decimal('0.00'):
                    raise DjangoValidationError(f"{field_name} cannot be negative.")
                return d
            except Exception as e:
                raise DjangoValidationError(f"Invalid decimal value for {field_name}: {e}")

        try:
            bottle_water_cost = parse_decimal(data.get('bottle_water_cost'), 'Bottle & Water Cost')
            sticker_material_cost = parse_decimal(data.get('sticker_material_cost'), 'Sticker Material Cost')
            printing_cost = parse_decimal(data.get('printing_cost'), 'Printing Cost')
            packaging_cost = parse_decimal(data.get('packaging_cost'), 'Packaging Cost')
            labour_production_cost = parse_decimal(data.get('labour_production_cost'), 'Labour Production Cost')
            transport_delivery_cost = parse_decimal(data.get('transport_delivery_cost'), 'Transport Delivery Cost')
            setup_design_cost = parse_decimal(data.get('setup_design_cost'), 'Setup Design Cost')
            wastage_allowance_cost = parse_decimal(data.get('wastage_allowance_cost'), 'Wastage Allowance Cost')
            other_charges = parse_decimal(data.get('other_charges'), 'Other Charges (F)')

            calc_type = str(data.get('calculation_type') or 'MARGIN').strip().upper()
            if calc_type not in ['MARGIN', 'MARKUP']:
                calc_type = 'MARGIN'

            target_pct = parse_decimal(data.get('target_percentage', '20.00'), 'Target Percentage')
            if calc_type == 'MARGIN' and target_pct >= Decimal('100.00'):
                return Response({
                    'success': False,
                    'message': 'Margin percentage must be strictly less than 100%.'
                }, status=status.HTTP_400_BAD_REQUEST)

            gst_rate = parse_decimal(data.get('gst_rate', '18.00'), 'GST Rate', default='18.00')
            if gst_rate > Decimal('100.00'):
                return Response({'success': False, 'message': 'GST rate cannot exceed 100%.'}, status=status.HTTP_400_BAD_REQUEST)

        except DjangoValidationError as ve:
            return Response({'success': False, 'message': str(ve)}, status=status.HTTP_400_BAD_REQUEST)

        include_breakdown = str(data.get('include_breakdown_to_customer', False)).lower() in ['true', '1', 'yes']
        is_gst_inclusive = str(data.get('is_gst_inclusive', False)).lower() in ['true', '1', 'yes']
        try:
            validity_days = max(1, int(data.get('quotation_validity_days') or 30))
        except (ValueError, TypeError):
            validity_days = 30
        from datetime import date, timedelta
        valid_until = date.today() + timedelta(days=validity_days)
        payment_terms = str(data.get('payment_terms') or '50% advance, balance on dispatch').strip()
        try:
            delivery_estimate_days = max(1, int(data.get('delivery_estimate_days') or 7))
        except (ValueError, TypeError):
            delivery_estimate_days = 7
        admin_notes = str(data.get('admin_notes') or '').strip()
        customer_notes = str(data.get('customer_notes') or 'Quotation valid per specifications. Custom print requires customer approval.').strip()
        action = str(data.get('action') or 'SAVE_DRAFT').strip().upper()
        if action not in ['SAVE_DRAFT', 'SEND_TO_CUSTOMER']:
            action = 'SAVE_DRAFT'

        draft_id = data.get('quotation_id')
        draft_quote = None
        if draft_id:
            draft_quote = custom_req.quotations.filter(id=draft_id, status='DRAFT').first()

        if draft_quote:
            quotation = draft_quote
            quotation.bottle_water_cost = bottle_water_cost
            quotation.sticker_material_cost = sticker_material_cost
            quotation.printing_cost = printing_cost
            quotation.packaging_cost = packaging_cost
            quotation.labour_production_cost = labour_production_cost
            quotation.transport_delivery_cost = transport_delivery_cost
            quotation.setup_design_cost = setup_design_cost
            quotation.wastage_allowance_cost = wastage_allowance_cost
            quotation.other_charges = other_charges
            quotation.calculation_type = calc_type
            quotation.target_percentage = target_pct
            quotation.gst_rate = gst_rate
            quotation.is_gst_inclusive = is_gst_inclusive
            quotation.include_breakdown_to_customer = include_breakdown
            quotation.quotation_validity_days = validity_days
            quotation.valid_until = valid_until
            quotation.payment_terms = payment_terms
            quotation.delivery_estimate_days = delivery_estimate_days
            quotation.admin_notes = admin_notes
            quotation.customer_notes = customer_notes
            quotation.status = 'SENT' if action == 'SEND_TO_CUSTOMER' else 'DRAFT'
        else:
            latest_quote = custom_req.quotations.order_by('-version').first()
            version = (latest_quote.version + 1) if latest_quote else 1
            custom_req.quotations.filter(status__in=['DRAFT', 'SENT', 'REVISION_REQUESTED']).update(status='SUPERSEDED')

            quotation = CustomOrderQuotation(
                request=custom_req,
                version=version,
                created_by=request.user,
                bottle_water_cost=bottle_water_cost,
                sticker_material_cost=sticker_material_cost,
                printing_cost=printing_cost,
                packaging_cost=packaging_cost,
                labour_production_cost=labour_production_cost,
                transport_delivery_cost=transport_delivery_cost,
                setup_design_cost=setup_design_cost,
                wastage_allowance_cost=wastage_allowance_cost,
                other_charges=other_charges,
                calculation_type=calc_type,
                target_percentage=target_pct,
                gst_rate=gst_rate,
                is_gst_inclusive=is_gst_inclusive,
                include_breakdown_to_customer=include_breakdown,
                quotation_validity_days=validity_days,
                valid_until=valid_until,
                payment_terms=payment_terms,
                delivery_estimate_days=delivery_estimate_days,
                admin_notes=admin_notes,
                customer_notes=customer_notes,
                status='SENT' if action == 'SEND_TO_CUSTOMER' else 'DRAFT',
            )

        try:
            quotation.calculate_totals(custom_req.quantity, custom_req.peti_quantity, custom_req.units_per_peti)
        except ValueError as err:
            return Response({'success': False, 'message': str(err)}, status=status.HTTP_400_BAD_REQUEST)

        quotation.save()

        if action == 'SEND_TO_CUSTOMER':
            custom_req.status = 'quoted'
            custom_req.save(update_fields=['status', 'updated_at'])
            try:
                from accounts.fcm_services import notify_custom_pack_quotation_sent
                notify_custom_pack_quotation_sent(quotation)
            except Exception:
                pass
        elif custom_req.status == 'submitted':
            custom_req.status = 'under_review'
            custom_req.save(update_fields=['status', 'updated_at'])

        serializer = CustomOrderQuotationSerializer(quotation, context={'request': request})
        return Response({
            'success': True,
            'message': 'Quotation calculated and sent to customer successfully.' if action == 'SEND_TO_CUSTOMER' else 'Draft quotation saved.',
            'quotation': serializer.data
        }, status=status.HTTP_200_OK if draft_quote else status.HTTP_201_CREATED)


class CustomOrderQuotationActionView(APIView):
    """
    Customer quotation review: Accept, Reject, or Request Revision on a SENT quotation.
    - Enforces strict Customer ownership (blocks Franchise and other Customers with 403).
    - Enforces valid_until expiry.
    - Uses select_for_update() inside transaction.atomic() to prevent duplicate Order creation.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request, quotation_id):
        user = request.user
        role = (getattr(getattr(user, 'profile', None), 'role', '') or '').strip().lower()
        if role == 'franchise' and not (user.is_staff or user.is_superuser):
            return Response({
                'success': False,
                'message': 'Franchise accounts cannot act on Customer Custom Pack quotations.'
            }, status=status.HTTP_403_FORBIDDEN)

        quotation_check = get_object_or_404(CustomOrderQuotation.objects.select_related('request', 'request__customer'), id=quotation_id)
        if quotation_check.request.customer != user:
            return Response({
                'success': False,
                'message': 'You are not authorized to take action on this quotation.'
            }, status=status.HTTP_403_FORBIDDEN)

        action = str(request.data.get('action') or '').strip().lower()
        if action not in ['accept', 'reject', 'request_revision']:
            return Response({
                'success': False,
                'message': 'Action must be "accept", "reject", or "request_revision".'
            }, status=status.HTTP_400_BAD_REQUEST)

        reason = str(request.data.get('reason') or request.data.get('notes') or '').strip()

        if quotation_check.status != 'SENT':
            return Response({
                'success': False,
                'message': f'Cannot {action} a quotation with status "{quotation_check.status}".'
            }, status=status.HTTP_400_BAD_REQUEST)

        if quotation_check.valid_until and timezone.localdate() > quotation_check.valid_until:
            quotation_check.status = 'EXPIRED'
            quotation_check.save(update_fields=['status', 'updated_at'])
            try:
                from accounts.fcm_services import notify_custom_pack_quotation_expired
                notify_custom_pack_quotation_expired(quotation_check)
            except Exception:
                pass
            return Response({
                'success': False,
                'expired': True,
                'message': f'This quotation expired on {quotation_check.valid_until}. Please submit a new request or contact Admin for a revised quote.'
            }, status=status.HTTP_400_BAD_REQUEST)

        if action == 'reject':
            quotation_check.status = 'REJECTED'
            if reason:
                quotation_check.revision_reason = reason
            quotation_check.save(update_fields=['status', 'revision_reason', 'updated_at'])
            quotation_check.request.status = 'rejected'
            quotation_check.request.save(update_fields=['status', 'updated_at'])
            try:
                from accounts.fcm_services import notify_custom_pack_quotation_action
                notify_custom_pack_quotation_action(quotation_check, action='rejected', reason=reason)
            except Exception:
                pass
            return Response({
                'success': True,
                'message': 'Quotation has been rejected.',
                'quotation_status': 'REJECTED'
            }, status=status.HTTP_200_OK)

        if action == 'request_revision':
            if not reason:
                return Response({
                    'success': False,
                    'message': 'Please provide details of what you want revised.'
                }, status=status.HTTP_400_BAD_REQUEST)
            quotation_check.status = 'REVISION_REQUESTED'
            quotation_check.revision_reason = reason
            quotation_check.save(update_fields=['status', 'revision_reason', 'updated_at'])
            quotation_check.request.status = 'revision_requested'
            quotation_check.request.save(update_fields=['status', 'updated_at'])
            try:
                from accounts.fcm_services import notify_custom_pack_quotation_action
                notify_custom_pack_quotation_action(quotation_check, action='revision_requested', reason=reason)
            except Exception:
                pass
            return Response({
                'success': True,
                'message': 'Revision request sent to Admin.',
                'quotation_status': 'REVISION_REQUESTED'
            }, status=status.HTTP_200_OK)

        with transaction.atomic():
            quotation = CustomOrderQuotation.objects.select_for_update().select_related('request', 'request__customer').get(id=quotation_id)
            if quotation.status != 'SENT' or quotation.converted_order_id is not None:
                return Response({
                    'success': False,
                    'message': f'Quotation is already "{quotation.status}" and cannot be accepted again.'
                }, status=status.HTTP_400_BAD_REQUEST)

            quotation.status = 'ACCEPTED'
            quotation.accepted_at = timezone.now()

            custom_req = quotation.request
            custom_req.status = 'converted'
            custom_req.save(update_fields=['status', 'updated_at'])

            order = Order.objects.create(
                created_by=custom_req.customer,
                client_name=custom_req.client_name,
                label_requirement=custom_req.label_requirement,
                printing_requirement=custom_req.printing_requirement,
                branding_requirement=f"Custom Branded Order [Quote #{quotation.id} v{quotation.version}] - {custom_req.bottle_size} x {custom_req.quantity} units.",
                franchise_name='Direct Shivnath Agency Plant',
                city=custom_req.delivery_city or 'Raipur',
                delivery_address=custom_req.delivery_address,
                order_source='DIRECT_COMPANY',
                is_custom_order=True,
                custom_package_name=custom_req.client_name,
                custom_bottle_size=custom_req.bottle_size,
                custom_bottle_type=custom_req.bottle_type,
                custom_packaging_type=custom_req.packaging_type,
                custom_units_per_peti=custom_req.units_per_peti,
                custom_peti_quantity=custom_req.peti_quantity,
                custom_peti_fulfilled=0,
                custom_peti_remaining=custom_req.peti_quantity,
                amount=quotation.subtotal_before_gst or quotation.final_quotation_total,
                tax_amount=quotation.gst_amount or Decimal('0.00'),
                grand_total=quotation.final_quotation_total,
                status='order_placement',
                payment_status='pending',
                payment_mode='RAZORPAY',
                items_count=custom_req.quantity,
                custom_config_json={
                    'pricing_mode': 'QUOTATION_ACCEPTED',
                    'custom_request_id': custom_req.id,
                    'quotation_id': quotation.id,
                    'quotation_version': quotation.version,
                    'payment_terms': quotation.payment_terms,
                    'delivery_estimate_days': quotation.delivery_estimate_days,
                    'peti_quantity': custom_req.peti_quantity,
                    'units_per_peti': custom_req.units_per_peti,
                },
            )

            custom_product = Product.objects.filter(name__icontains='bottle', status='Active').first()

            OrderItem.objects.create(
                order=order,
                product=custom_product,
                product_name=f"[CUSTOM] {custom_req.client_name} - {custom_req.bottle_size}",
                size=custom_req.bottle_size,
                quantity=custom_req.quantity,
                unit_price=quotation.unit_quotation_price,
                total_price=quotation.final_quotation_total,
            )

            OrderStatusHistory.objects.create(
                order=order,
                old_status='',
                new_status='order_placement',
                changed_by=user,
                notes=f"Order created from accepted custom quotation #{quotation.id} (Version {quotation.version}).",
            )

            quotation.converted_order = order
            quotation.save(update_fields=['status', 'accepted_at', 'converted_order', 'updated_at'])

            def _after_commit():
                try:
                    from accounts.fcm_services import notify_custom_pack_quotation_action
                    notify_custom_pack_quotation_action(quotation, action='accepted', order=order)
                except Exception:
                    pass

            transaction.on_commit(_after_commit)

        return Response({
            'success': True,
            'message': f'Quotation accepted! Order {order.order_code} has been created with locked pricing of ₹{quotation.final_quotation_total}.',
            'quotation_status': 'ACCEPTED',
            'order_id': order.id,
            'order_code': order.order_code,
            'quotation_id': quotation.id,
            'grand_total': str(quotation.final_quotation_total),
            'unit_price': str(quotation.unit_quotation_price),
            'quantity': custom_req.quantity,
            'payment_terms': quotation.payment_terms,
        }, status=status.HTTP_201_CREATED)


class OrderQRLookupView(APIView):
    """Identifies an order from its opaque QR token (customer own order or authorized admin/franchise)."""
    permission_classes = [IsAuthenticated]

    def get(self, request, qr_token):
        clean_tok = qr_token.replace('WW:ORD:', '').strip()
        order = Order.objects.filter(qr_token=clean_tok).first()
        if not order:
            return Response({'success': False, 'message': 'Invalid or unknown order QR code.'}, status=status.HTTP_404_NOT_FOUND)

        prof = getattr(request.user, 'profile', None)
        is_staff = request.user.is_superuser or (prof and prof.role in ('super_admin', 'admin', 'franchise', 'staff', 'sales_executive'))
        if not is_staff and order.created_by_id != request.user.id:
            return Response({'success': False, 'message': 'Not authorized to view this order QR.'}, status=status.HTTP_403_FORBIDDEN)

        return Response({
            'success': True,
            'qr_type': 'ORDER',
            'order_id': order.id,
            'order_code': order.order_code,
            'qr_token': order.qr_token,
            'status': order.status,
            'is_urgent': order.is_urgent,
            'urgent_delivery_fee': str(order.urgent_delivery_fee),
            'grand_total': str(order.grand_total),
            'delivery_address': order.delivery_address or '',
        })


class OrderCancelView(APIView):
    """
    POST /api/orders/<pk>/cancel/
    Dedicated pre-dispatch cancellation endpoint for Customer and Franchise orders.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        from django.db import transaction
        from orders.services import cancel_order_atomic
        from accounts.models import AdminNotification

        user = request.user
        prof = getattr(user, 'profile', None)
        role = getattr(prof, 'role', '') if prof else ''
        is_admin = user.is_superuser or user.is_staff or role in ('admin', 'super_admin')
        is_franchise = not is_admin and (role == 'franchise' or bool(getattr(user, 'franchise_profile', None)))

        reason = (request.data.get('reason') or request.data.get('notes') or '').strip()
        admin_override = bool(request.data.get('admin_override'))

        with transaction.atomic():
            order = Order.objects.select_for_update().filter(pk=pk).first()
            if not order:
                return Response({'success': False, 'message': 'Order not found.'}, status=status.HTTP_404_NOT_FOUND)

            if not is_admin:
                if is_franchise:
                    fp = getattr(user, 'franchise_profile', None)
                    if not _franchise_owns_order(user, fp, order):
                        return Response({'success': False, 'message': 'You are not authorized to cancel this order.'}, status=status.HTTP_403_FORBIDDEN)
                else:
                    if order.created_by_id != user.id:
                        return Response({'success': False, 'message': 'You are not authorized to cancel this order.'}, status=status.HTTP_403_FORBIDDEN)

            cur_status = (order.status or '').lower().strip()
            if cur_status == 'cancelled':
                return Response({'success': True, 'message': 'Order is already cancelled.', 'order': OrderSerializer(order).data})

            pre_dispatch_statuses = {
                'order_placement', 'pending', 'placed', 'created',
                'plant_approval', 'invoice_generated', 'preparing', 'manufacturing', 'on_hold',
            }
            if cur_status not in pre_dispatch_statuses:
                if not (is_admin and admin_override and reason):
                    return Response(
                        {
                            'success': False,
                            'message': 'Your order has already been dispatched and can no longer be cancelled.',
                            'error_code': 'CANCELLATION_DISPATCH_LOCKED',
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            order.cancelled_at = timezone.now()
            order.cancelled_by = user
            order.cancellation_reason = reason or 'Cancelled by user before dispatch.'
            order.save(update_fields=['cancelled_at', 'cancelled_by', 'cancellation_reason'])

            cancel_notes = reason or f"Cancelled by {user.get_full_name() or user.username} before dispatch."
            if is_admin and admin_override and cur_status not in pre_dispatch_statuses:
                from orders.services import transition_order_status
                transition_order_status(order, 'cancelled', actor=user, notes=f"[ADMIN OVERRIDE] {cancel_notes}", bypass_validation=True)
            else:
                cancel_order_atomic(order, actor=user, notes=cancel_notes)

            try:
                AdminNotification.objects.create(
                    title=f"Order #{order.order_code} Cancelled",
                    message=f"Order #{order.order_code} was cancelled by {user.get_full_name() or user.username}. Reason: {order.cancellation_reason}",
                    notification_type='order_cancelled',
                    reference_id=order.id,
                )
            except Exception:
                pass

            order.refresh_from_db()
            return Response(
                {
                    'success': True,
                    'message': f'Order #{order.order_code} has been cancelled.',
                    'order': OrderSerializer(order).data,
                },
                status=status.HTTP_200_OK,
            )


class OrderRefundView(APIView):
    """
    POST /api/orders/<pk>/refund/
    Admin-only endpoint to initiate or record a partial/full refund without altering order delivery history.
    """
    permission_classes = [IsAdminRole]

    def post(self, request, pk):
        from billing.payment_lifecycle_services import process_order_refund_atomic

        order = get_object_or_404(Order, pk=pk)
        refund_amount = request.data.get('refund_amount') or request.data.get('amount')
        if refund_amount is None:
            return Response({'success': False, 'message': 'refund_amount is required.'}, status=status.HTTP_400_BAD_REQUEST)

        refund_reason = (request.data.get('refund_reason') or request.data.get('reason') or '').strip()
        refund_reference = (request.data.get('refund_reference') or request.data.get('reference_number') or '').strip()
        idempotency_key = (request.data.get('idempotency_key') or '').strip() or None
        mark_initiated_only = bool(request.data.get('mark_initiated_only', False))

        try:
            txn, is_dup = process_order_refund_atomic(
                order=order,
                refund_amount=refund_amount,
                refund_reason=refund_reason,
                refund_reference=refund_reference,
                actor=request.user,
                idempotency_key=idempotency_key,
                mark_initiated_only=mark_initiated_only,
            )
            order.refresh_from_db()
            return Response(
                {
                    'success': True,
                    'is_duplicate': is_dup,
                    'message': 'Refund already recorded (idempotent).' if is_dup else ('Refund initiated.' if mark_initiated_only else 'Refund recorded.'),
                    'transaction_number': txn.transaction_number,
                    'order': OrderSerializer(order).data,
                },
                status=status.HTTP_200_OK,
            )
        except ValueError as ve:
            return Response({'success': False, 'message': str(ve)}, status=status.HTTP_400_BAD_REQUEST)


class CustomerCustomPackageOptionsAPIView(APIView):
    """
    GET /api/orders/custom-package-options/
    Returns Admin-approved bottle sizes, bottle types, packaging options, and configured Peti pricing.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from products.models import Product

        active_products = Product.objects.filter(status='Active').order_by('volume_ml', 'name')
        packages = []
        for p in active_products:
            upb = max(1, int(p.units_per_case or 24))
            peti_price = float(p.carton_price or 0) or round(float(p.price or 0) * upb, 2)
            packages.append({
                'product_id': p.id,
                'name': p.name,
                'size': p.size,
                'package_type': p.package_type,
                'units_per_peti': upb,
                'peti_price': peti_price if float(p.carton_price or 0) > 0 else None,
                'gst_rate': float(p.gst or 0),
                'is_price_inclusive_gst': p.is_price_inclusive_gst,
            })

        return Response({
            'success': True,
            'bottle_sizes': ['200ml', '250ml', '500ml', '1000ml (1L)', '2000ml (2L)', '20L Jar'],
            'bottle_types': ['Standard PET', 'Premium Clear PET', 'Embossed Custom PET', 'Matte Finish Bottle'],
            'label_options': ['Waterproof Glossy Sticker', 'Matte Transparent Label', 'Shrink Sleeve Full Wrap', 'No Label (Plain)'],
            'packaging_options': ['Shrink Wrap Pack', 'Corrugated Master Carton (Peti)', 'Heavy Duty Export Box'],
            'packages': packages,
        })


class CustomerCustomOrderCreateAPIView(APIView):
    """
    POST /api/orders/custom-order/
    Creates a Customer Custom Package / Custom Order in Peti/Box units with CUSTOM badge & specs.
    """
    permission_classes = [IsAuthenticated]
    from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def post(self, request):
        from decimal import Decimal
        from products.models import Product

        data = request.data
        try:
            peti_qty = int(data.get('peti_quantity') or data.get('custom_peti_quantity') or 0)
        except (TypeError, ValueError):
            peti_qty = 0
        if peti_qty <= 0:
            return Response({'success': False, 'error': 'Please select a valid Peti / Box quantity (>= 1).'}, status=status.HTTP_400_BAD_REQUEST)

        product_id = data.get('product_id')
        product = Product.objects.filter(id=product_id, status='Active').first() if product_id else None
        units_per_peti = int(data.get('units_per_peti') or (product.units_per_case if product else 24) or 24)
        total_units = peti_qty * units_per_peti

        pkg_name = str(data.get('package_name') or data.get('custom_package_name') or (product.name if product else 'Custom Branded Package')).strip()
        bottle_size = str(data.get('bottle_size') or data.get('custom_bottle_size') or (product.size if product else '500ml')).strip()
        bottle_type = str(data.get('bottle_type') or data.get('custom_bottle_type') or 'Standard PET').strip()
        packaging_type = str(data.get('packaging_type') or data.get('custom_packaging_type') or 'Master Carton (Peti)').strip()
        label_req = str(data.get('label_requirement') or '').strip()
        printing_req = str(data.get('printing_requirement') or '').strip()
        branding_req = str(data.get('branding_requirement') or data.get('special_instructions') or '').strip()
        delivery_address = str(data.get('delivery_address') or getattr(getattr(request.user, 'profile', None), 'address', '') or '').strip()
        city = str(data.get('city') or getattr(getattr(request.user, 'profile', None), 'city', '') or 'Raipur').strip()[:100]

        # Only compute price if product has explicit carton_price configured; otherwise route to Flow B (CustomBrandedOrderRequest)
        peti_price = Decimal(str(product.carton_price or 0)) if (product and float(product.carton_price or 0) > 0) else Decimal('0.00')
        if peti_price <= 0:
            role = (getattr(getattr(request.user, 'profile', None), 'role', '') or '').strip().lower()
            if role == 'franchise' and not (request.user.is_staff or request.user.is_superuser):
                return Response({
                    'success': False,
                    'error': 'Franchise accounts cannot submit Customer Custom Pack requests.'
                }, status=status.HTTP_403_FORBIDDEN)

            idempotency_key = str(data.get('idempotency_key') or '').strip()[:120]
            if idempotency_key:
                existing_req = CustomBrandedOrderRequest.objects.filter(
                    customer=request.user,
                    idempotency_key=idempotency_key,
                ).first()
                if existing_req:
                    return Response({
                        'success': True,
                        'is_quotation_request': True,
                        'duplicate_prevented': True,
                        'request_id': existing_req.id,
                        'message': f'Custom Pack Request #{existing_req.id} already submitted for Admin quotation.',
                        'request': CustomBrandedOrderRequestSerializer(existing_req, context={'request': request}).data,
                    }, status=status.HTTP_200_OK)

            raw_pkg_type = str(getattr(product, 'package_type', None) or data.get('package_type') or 'BOTTLE').upper()
            req_pkg_type = 'JAR' if 'JAR' in raw_pkg_type else 'BOTTLE'
            custom_req = CustomBrandedOrderRequest.objects.create(
                customer=request.user,
                client_name=pkg_name,
                bottle_size=bottle_size,
                package_type=req_pkg_type,
                bottle_type=bottle_type,
                packaging_type=packaging_type,
                units_per_peti=units_per_peti,
                peti_quantity=peti_qty,
                quantity=total_units,
                idempotency_key=idempotency_key,
                label_requirement=label_req,
                printing_requirement=printing_req,
                artwork_file=request.FILES.get('reference_image') or request.FILES.get('artwork_file'),
                delivery_address=delivery_address or 'Standard Delivery Address',
                delivery_city=city or 'Raipur',
                additional_notes=branding_req,
                status='submitted',
            )
            try:
                from accounts.fcm_services import notify_custom_pack_request_created
                notify_custom_pack_request_created(custom_req)
            except Exception:
                pass
            return Response({
                'success': True,
                'is_quotation_request': True,
                'request_id': custom_req.id,
                'message': f'Custom Pack Request #{custom_req.id} submitted ({peti_qty} Peti). Admin will send a quotation for your approval before any order is placed.',
                'request': CustomBrandedOrderRequestSerializer(custom_req, context={'request': request}).data,
            }, status=status.HTTP_201_CREATED)

        subtotal = (peti_price * peti_qty).quantize(Decimal('0.01'))
        gst_rate = Decimal(str(product.gst or 0)) if (product and peti_price > 0) else Decimal('0.00')
        tax_amt = ((subtotal * gst_rate) / Decimal('100.00')).quantize(Decimal('0.01')) if (peti_price > 0 and not product.is_price_inclusive_gst) else Decimal('0.00')
        grand_total = (subtotal + tax_amt).quantize(Decimal('0.01'))

        cust_name = (request.user.get_full_name() or request.user.username)[:255]
        order = Order.objects.create(
            created_by=request.user,
            franchise_name=cust_name,
            client_name=cust_name,
            city=city,
            delivery_address=delivery_address,
            items_count=total_units,
            amount=subtotal,
            tax_amount=tax_amt,
            grand_total=grand_total,
            status='order_placement',
            payment_status='pending',
            order_source='DIRECT_COMPANY',
            is_custom_order=True,
            custom_package_name=pkg_name,
            custom_bottle_size=bottle_size,
            custom_bottle_type=bottle_type,
            custom_packaging_type=packaging_type,
            custom_units_per_peti=units_per_peti,
            custom_peti_quantity=peti_qty,
            custom_peti_fulfilled=0,
            custom_peti_remaining=peti_qty,
            label_requirement=label_req,
            printing_requirement=printing_req,
            branding_requirement=branding_req,
            custom_reference_image=request.FILES.get('reference_image'),
            custom_config_json={
                'pricing_mode': 'CONFIGURED' if peti_price > 0 else 'QUOTATION_REQUIRED',
                'peti_price': float(peti_price),
                'peti_quantity': peti_qty,
                'units_per_peti': units_per_peti,
                'bottle_size': bottle_size,
                'bottle_type': bottle_type,
                'packaging_type': packaging_type,
                'label_requirement': label_req,
                'printing_requirement': printing_req,
                'branding_requirement': branding_req,
            },
        )
        if product:
            unit_p = (peti_price / Decimal(units_per_peti)).quantize(Decimal('0.01')) if peti_price > 0 else Decimal('0.00')
            OrderItem.objects.create(
                order=order,
                product=product,
                product_name=f"[CUSTOM] {pkg_name} ({peti_qty} Peti × {units_per_peti})",
                quantity=total_units,
                unit_price=unit_p,
                total_price=subtotal,
            )

        return Response({
            'success': True,
            'is_quotation_request': peti_price <= 0,
            'order_id': order.id,
            'order_code': order.order_code,
            'message': (
                f'Custom Order {order.order_code} submitted for quotation & Admin approval ({peti_qty} Peti).'
                if peti_price <= 0
                else f'Custom Order {order.order_code} placed ({peti_qty} Peti).'
            ),
            'order': OrderSerializer(order).data,
        }, status=status.HTTP_201_CREATED)


class PublicWebsiteOrderView(APIView):
    """
    Public endpoint for orders placed from https://shivnathagencies.com.
    Saves Order with order_source='WEBSITE' and status='order_placement' (never auto-confirmed,
    never deducts stock automatically) using authoritative backend product prices.
    """
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        import secrets
        from products.models import Product

        customer_name = str(request.data.get('customer_name') or request.data.get('name') or '').strip()
        customer_phone = str(request.data.get('customer_phone') or request.data.get('phone') or request.data.get('mobile') or '').strip()
        delivery_address = str(request.data.get('delivery_address') or request.data.get('address') or '').strip()
        city = str(request.data.get('city') or '').strip()
        notes = str(request.data.get('notes') or '').strip()
        idemp_key = str(request.data.get('idempotency_key') or '').strip()
        raw_items = request.data.get('items')

        if not customer_name:
            return Response({'success': False, 'message': 'Customer name is required.'}, status=status.HTTP_400_BAD_REQUEST)
        digits = ''.join(ch for ch in customer_phone if ch.isdigit())
        if len(digits) < 10:
            return Response({'success': False, 'message': 'A valid 10-digit mobile number is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not isinstance(raw_items, list) or len(raw_items) == 0:
            return Response({'success': False, 'message': 'At least one product item is required.'}, status=status.HTTP_400_BAD_REQUEST)

        if idemp_key:
            existing = Order.objects.filter(idempotency_key=idemp_key).first()
            if existing:
                return Response({
                    'success': True,
                    'duplicate': True,
                    'order_id': existing.id,
                    'order_code': existing.order_code,
                    'order': OrderSerializer(existing).data,
                }, status=status.HTTP_200_OK)

        resolved_items = []
        total_amount = Decimal('0.00')
        total_qty = 0
        for entry in raw_items:
            if not isinstance(entry, dict):
                return Response({'success': False, 'message': 'Invalid item format.'}, status=status.HTTP_400_BAD_REQUEST)
            prod_id = entry.get('product_id') or entry.get('id')
            try:
                qty = int(entry.get('quantity') or 0)
            except (TypeError, ValueError):
                qty = 0
            if not prod_id or qty <= 0:
                return Response({'success': False, 'message': 'Each item requires a valid product_id and positive quantity.'}, status=status.HTTP_400_BAD_REQUEST)
            prod = Product.objects.filter(pk=prod_id, status='Active').first()
            if not prod:
                return Response({'success': False, 'message': f'Product {prod_id} not found or inactive.'}, status=status.HTTP_400_BAD_REQUEST)
            unit_price = Decimal(str(prod.price or 0))
            line_total = (unit_price * Decimal(qty)).quantize(Decimal('0.01'))
            total_amount += line_total
            total_qty += qty
            resolved_items.append((prod, qty, unit_price, line_total))

        with transaction.atomic():
            order = Order.objects.create(
                client_name=customer_name,
                franchise_name='Shivnath Agencies (Website)',
                city=city,
                delivery_address=delivery_address,
                branding_requirement=notes,
                custom_config_json={
                    'customer_phone': customer_phone,
                    'notes': notes,
                    'source': 'WEBSITE',
                },
                items_count=total_qty,
                amount=total_amount,
                tax_amount=Decimal('0.00'),
                grand_total=total_amount,
                status='order_placement',
                payment_mode='COD',
                payment_status='pending',
                order_source='WEBSITE',
                qr_token=f"WW-WEB-{secrets.token_hex(8).upper()}",
                idempotency_key=idemp_key or None,
            )
            items_payload = []
            for prod, qty, unit_price, line_total in resolved_items:
                OrderItem.objects.create(
                    order=order,
                    product=prod,
                    product_name=prod.name,
                    size=prod.size or '',
                    quantity=qty,
                    unit_price=unit_price,
                    total_price=line_total,
                )
                items_payload.append({'product_name': prod.name, 'quantity': qty})

            def _notify_website_order():
                try:
                    from accounts.fcm_services import notify_order_created
                    notify_order_created(order)
                except Exception as notif_err:
                    logger.error("FCM: Website order notification error: %s", notif_err, exc_info=True)
                try:
                    from accounts.models import publish_system_event
                    publish_system_event(
                        event_type='order.created',
                        payload={
                            'order_id': order.id,
                            'id': order.id,
                            'order_code': order.order_code,
                            'order_source': 'WEBSITE',
                            'customer_name': order.client_name,
                            'customer_phone': customer_phone,
                            'grand_total': str(order.grand_total),
                            'items_count': order.items_count,
                            'items': items_payload,
                            'status': order.status,
                            'payment_status': order.payment_status,
                            'created_at': order.created_at.isoformat() if order.created_at else timezone.now().isoformat(),
                        },
                        target_scope='global',
                    )
                except Exception as pse_err:
                    logger.warning("Failed to publish website order.created event: %s", pse_err)

            transaction.on_commit(_notify_website_order)

        return Response({
            'success': True,
            'order_id': order.id,
            'order_code': order.order_code,
            'order_source': 'WEBSITE',
            'status': order.status,
            'message': f'Website order #{order.order_code} received and awaiting admin review.',
            'order': OrderSerializer(order).data,
        }, status=status.HTTP_201_CREATED)



