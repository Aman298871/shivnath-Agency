from rest_framework import serializers
import datetime

from .models import (
    InventoryItem,
    StockRequest,
)


class InventoryItemSerializer(serializers.ModelSerializer):

    type_display = serializers.CharField(
        source='get_item_type_display',
        read_only=True,
    )

    unit_display = serializers.CharField(
        source='get_unit_display',
        read_only=True,
    )

    is_low_stock = serializers.SerializerMethodField()
    stock_value = serializers.SerializerMethodField()

    class Meta:
        model = InventoryItem

        fields = [
            'id',
            'name',
            'item_type',
            'type_display',
            'sku',
            'unit',
            'unit_display',
            'stock',
            'min_stock',
            'purchase_rate',
            'batch',
            'supplier',
            'is_low_stock',
            'stock_value',
            'created_at',
            'updated_at',
        ]

        read_only_fields = [
            'id',
            'type_display',
            'unit_display',
            'is_low_stock',
            'stock_value',
            'created_at',
            'updated_at',
        ]

    def get_is_low_stock(self, obj):
        return obj.stock <= obj.min_stock

    def get_stock_value(self, obj):
        return float(obj.stock * obj.purchase_rate)

    def validate_name(self, value):
        value = value.strip()

        if not value:
            raise serializers.ValidationError(
                'Item name is required.'
            )

        return value

    def validate_stock(self, value):
        if value < 0:
            raise serializers.ValidationError(
                'Stock cannot be negative.'
            )
        return value

    def validate_min_stock(self, value):
        if value < 0:
            raise serializers.ValidationError(
                'Minimum stock cannot be negative.'
            )
        return value

    def validate_purchase_rate(self, value):
        if value < 0:
            raise serializers.ValidationError(
                'Purchase rate cannot be negative.'
            )
        return value


class StockRequestSerializer(serializers.ModelSerializer):

    item_id = serializers.PrimaryKeyRelatedField(
        source='item',
        queryset=InventoryItem.objects.all(),
    )

    item_name = serializers.CharField(
        source='item.name',
        read_only=True,
    )

    type_display = serializers.CharField(
        source='get_request_type_display',
        read_only=True,
    )

    status_display = serializers.CharField(
        source='get_status_display',
        read_only=True,
    )

    requested_by_name = serializers.SerializerMethodField()

    class Meta:
        model = StockRequest

        fields = [
            'id',
            'item_id',
            'item_name',
            'request_type',
            'type_display',
            'quantity',
            'reason',
            'rejection_reason',
            'status',
            'status_display',
            'requested_by_name',
            'created_at',
            'approved_at',
        ]

        read_only_fields = [
            'id',
            'item_name',
            'type_display',
            'status_display',
            'requested_by_name',
            'status',
            'rejection_reason',
            'approved_at',
            'created_at',
        ]

    def get_requested_by_name(self, obj):
        if not obj.requested_by:
            return ''

        return (
            obj.requested_by.get_full_name()
            or obj.requested_by.username
        )

    def validate_quantity(self, value):
        if value <= 0:
            raise serializers.ValidationError(
                'Quantity must be greater than zero.'
            )
        return value


# =====================================================================
# AUTHORITATIVE ERP SERIALIZERS
# =====================================================================

from .models import (
    RawMaterial,
    ProductionBatch,
    ProductionBatchComponentCost,
    ProductionBatchPriceAuditLog,
    DealerStockBatch,
    DealerStockRequest,
    DealerStockRequestAllocation,
    DealerStockRequestStatusHistory,
    InventoryTransactionLedger,
    Expense,
    DailyBusinessReport,
    ExpiryAlertLog,
)


class ProductionBatchComponentCostSerializer(serializers.ModelSerializer):
    raw_material_name = serializers.CharField(source='raw_material.name', read_only=True)

    class Meta:
        model = ProductionBatchComponentCost
        fields = [
            'id',
            'component_name',
            'raw_material',
            'raw_material_name',
            'quantity_per_unit',
            'unit_price',
            'cost_per_unit',
            'total_component_cost',
            'remarks',
            'created_at',
            'updated_at',
        ]


class ProductionBatchPriceAuditLogSerializer(serializers.ModelSerializer):
    changed_by_name = serializers.SerializerMethodField()

    def get_changed_by_name(self, obj):
        if obj.changed_by:
            return obj.changed_by.get_full_name() or obj.changed_by.username
        return 'System'

    class Meta:
        model = ProductionBatchPriceAuditLog
        fields = [
            'id',
            'action',
            'old_summary',
            'new_summary',
            'notes',
            'changed_by',
            'changed_by_name',
            'changed_at',
        ]


class DealerStockRequestStatusHistorySerializer(serializers.ModelSerializer):
    changed_by_name = serializers.SerializerMethodField()

    def get_changed_by_name(self, obj):
        if obj.changed_by:
            return obj.changed_by.get_full_name() or obj.changed_by.username
        return 'System'

    class Meta:
        model = DealerStockRequestStatusHistory
        fields = [
            'id',
            'old_status',
            'new_status',
            'changed_by',
            'changed_by_name',
            'notes',
            'reason',
            'created_at',
        ]


class RawMaterialSerializer(serializers.ModelSerializer):
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    is_low_stock = serializers.SerializerMethodField()

    class Meta:
        model = RawMaterial
        fields = [
            'id',
            'sku',
            'name',
            'category',
            'category_display',
            'unit_of_measure',
            'unit_cost',
            'current_stock',
            'reorder_level',
            'is_low_stock',
            'is_active',
            'created_at',
            'updated_at',
        ]

    def get_is_low_stock(self, obj):
        return obj.current_stock <= obj.reorder_level

    def to_internal_value(self, data):
        data = data.copy() if hasattr(data, 'copy') else dict(data)
        cat_map = {
            'pet_preforms': 'preform',
            'pet_preform': 'preform',
            'preforms': 'preform',
            'caps': 'cap',
            'labels': 'label',
            'corrugated_boxes': 'packaging',
            'packaging': 'packaging',
            'chemicals': 'chemical',
            'chemical': 'chemical',
            'water': 'raw_water',
            'raw_water': 'raw_water',
            'bottles': 'bottle',
            'bottle': 'bottle',
            'jars': 'jar',
            'jar': 'jar',
        }
        if 'category' in data and data['category']:
            raw_cat = str(data['category']).lower().strip()
            data['category'] = cat_map.get(raw_cat, raw_cat)

        unit_map = {
            'pieces': 'pcs',
            'piece': 'pcs',
            'liter': 'litres',
            'litre': 'litres',
            'liters': 'litres',
            'box': 'boxes',
            'carton': 'boxes',
            'cartons': 'boxes',
            'roll': 'rolls',
            'kgs': 'kg',
        }
        if 'unit_of_measure' in data and data['unit_of_measure']:
            raw_unit = str(data['unit_of_measure']).lower().strip()
            data['unit_of_measure'] = unit_map.get(raw_unit, raw_unit)

        if 'minimum_stock_level' in data and 'reorder_level' not in data:
            data['reorder_level'] = data['minimum_stock_level']

        if not data.get('sku'):
            import time
            cat_prefix = str(data.get('category', 'RM'))[:3].upper()
            data['sku'] = f"RM-{cat_prefix}-{int(time.time())}"

        return super().to_internal_value(data)

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        request = self.context.get('request')
        if request and hasattr(request, 'user'):
            user = request.user
            is_admin = user.is_superuser or (hasattr(user, 'profile') and user.profile.role in ['super_admin', 'admin'])
            if not is_admin:
                ret.pop('unit_cost', None)
        return ret


class ProductionBatchSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_sku = serializers.CharField(source='product.sku', read_only=True)
    available_quantity = serializers.IntegerField(read_only=True)
    is_expired = serializers.SerializerMethodField()
    linked_order_code = serializers.SerializerMethodField()
    order_name = serializers.SerializerMethodField()
    order_number = serializers.SerializerMethodField()
    client_name = serializers.SerializerMethodField()
    order_details = serializers.SerializerMethodField()
    quantity_taken = serializers.IntegerField(read_only=True)
    quantity_pending_collection = serializers.IntegerField(read_only=True)
    dynamic_remaining_company = serializers.IntegerField(read_only=True)
    unit_of_measure = serializers.CharField(read_only=True)
    dynamic_quantity_received = serializers.IntegerField(read_only=True)
    dynamic_quantity_sold = serializers.IntegerField(read_only=True)
    remaining_usable_stock = serializers.IntegerField(read_only=True)
    quantity_expired = serializers.IntegerField(read_only=True)
    component_costs = ProductionBatchComponentCostSerializer(many=True, read_only=True)
    price_audit_logs = ProductionBatchPriceAuditLogSerializer(many=True, read_only=True)
    balance_due = serializers.SerializerMethodField()

    class Meta:
        model = ProductionBatch
        fields = [
            'id',
            'batch_number',
            'product',
            'product_name',
            'product_sku',
            'unit_of_measure',
            'client_name',
            'client_contact',
            'client_email',
            'linked_customer',
            'linked_quotation',
            'linked_order',
            'linked_order_code',
            'order_name',
            'order_number',
            'order_details',
            'package_name',
            'bottle_type',
            'bottle_size',
            'bottle_specification',
            'cap_specification',
            'label_requirement',
            'printing_requirement',
            'packaging_type',
            'carton_type',
            'units_per_box',
            'total_boxes',
            'costing_unit',
            'pricing_basis',
            'entered_price',
            'cost_per_peti',
            'selling_price_per_peti',
            'peti_produced',
            'peti_reserved',
            'peti_dispatched',
            'peti_remaining',
            'peti_damaged',
            'peti_expired',
            'required_delivery_date',
            'packaging_requirement',
            'branding_requirement',
            'special_instructions',
            'custom_workflow_status',
            'discount_amount',
            'shelf_life_days',
            'manufacture_date',
            'expiry_date',
            'quantity_produced_units',
            'quantity_remaining_company',
            'reserved_quantity',
            'quantity_dispatched',
            'quantity_received',
            'dynamic_quantity_received',
            'quantity_sold',
            'dynamic_quantity_sold',
            'quantity_taken',
            'quantity_pending_collection',
            'dynamic_remaining_company',
            'quantity_damaged',
            'quantity_returned',
            'quantity_expired',
            'remaining_usable_stock',
            'adjustment_reason',
            'available_quantity',
            'unit_production_cost',
            'is_custom_batch',
            'additional_charges',
            'per_unit_additional_charges',
            'margin_type',
            'margin_value',
            'selling_price_per_unit',
            'total_order_amount',
            'gst_rate',
            'gst_amount',
            'final_order_amount',
            'amount_received',
            'balance_due',
            'component_costs',
            'price_audit_logs',
            'status',
            'is_expired',
            'created_at',
        ]

    def get_balance_due(self, obj):
        from decimal import Decimal
        total = Decimal(str(obj.final_order_amount or obj.total_order_amount or '0.00'))
        rec = Decimal(str(obj.amount_received or '0.00'))
        return float(max(Decimal('0.00'), total - rec))

    def get_client_name(self, obj):
        if obj.client_name and obj.client_name.strip():
            return obj.client_name.strip()
        if obj.linked_order:
            return (obj.linked_order.client_name or obj.linked_order.franchise_name or f"Order #{obj.linked_order.id}").strip()
        return ""

    def get_order_name(self, obj):
        if obj.linked_order:
            name = (obj.linked_order.client_name or obj.linked_order.franchise_name or "").strip()
            code = obj.linked_order.order_code
            if name:
                return f"{code} - {name}"
            return code
        if obj.client_name and obj.client_name.strip():
            return obj.client_name.strip()
        return ""

    def get_order_number(self, obj):
        if obj.linked_order:
            try:
                return obj.linked_order.order_code
            except Exception:
                return f"ORD-{1000 + obj.linked_order.id}"
        if obj.client_name:
            import re
            m = re.search(r'(ORD-?\d+)', obj.client_name, re.IGNORECASE)
            if m:
                return m.group(1).upper()
        return ""

    def get_order_details(self, obj):
        if not obj.linked_order:
            return None
        ord_obj = obj.linked_order
        return {
            'id': ord_obj.id,
            'order_code': ord_obj.order_code,
            'client_name': ord_obj.client_name or '',
            'franchise_name': ord_obj.franchise_name or '',
            'status': ord_obj.status,
            'payment_status': ord_obj.payment_status,
            'items_count': ord_obj.items_count,
            'grand_total': float(ord_obj.grand_total or 0),
            'order_source': ord_obj.order_source,
        }

    def get_linked_order_code(self, obj):
        if obj.linked_order:
            return obj.linked_order.order_code
        return None

    def get_is_expired(self, obj):
        try:
            return bool(obj.is_expired)
        except Exception:
            try:
                from django.utils import timezone
                from django.utils.dateparse import parse_date
                exp = obj.expiry_date
                if isinstance(exp, str):
                    exp = parse_date(exp.strip().split('T')[0])
                elif isinstance(exp, datetime.datetime):
                    exp = exp.date()
                if not exp:
                    return False
                return timezone.now().date() >= exp
            except Exception:
                return False

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        request = self.context.get('request')
        if request and hasattr(request, 'user'):
            user = request.user
            is_admin = user.is_superuser or (hasattr(user, 'profile') and user.profile.role in ['super_admin', 'admin'])
            if not is_admin:
                ret.pop('unit_production_cost', None)
        return ret


class DealerStockBatchSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_sku = serializers.CharField(source='product.sku', read_only=True)
    dealer_name = serializers.CharField(source='dealer.business_name', read_only=True)
    available_quantity = serializers.IntegerField(read_only=True)
    is_expired = serializers.SerializerMethodField()

    class Meta:
        model = DealerStockBatch
        fields = [
            'id',
            'dealer',
            'dealer_name',
            'product',
            'product_name',
            'product_sku',
            'batch_number',
            'manufacture_date',
            'expiry_date',
            'received_quantity',
            'remaining_quantity',
            'reserved_quantity',
            'available_quantity',
            'damaged_quantity',
            'unit_transfer_price',
            'is_active',
            'is_expired',
            'created_at',
            'updated_at',
        ]

    def get_is_expired(self, obj):
        try:
            return bool(obj.is_expired)
        except Exception:
            try:
                from django.utils import timezone
                from django.utils.dateparse import parse_date
                exp = obj.expiry_date
                if isinstance(exp, str):
                    exp = parse_date(exp.strip().split('T')[0])
                elif isinstance(exp, datetime.datetime):
                    exp = exp.date()
                if not exp:
                    return False
                return timezone.now().date() >= exp
            except Exception:
                return False


class DealerStockRequestAllocationSerializer(serializers.ModelSerializer):
    batch_number = serializers.CharField(source='production_batch.batch_number', read_only=True)
    expiry_date = serializers.SerializerMethodField()

    class Meta:
        model = DealerStockRequestAllocation
        fields = [
            'id',
            'stock_request',
            'production_batch',
            'batch_number',
            'expiry_date',
            'allocated_quantity',
            'prepared_quantity',
            'dispatched_quantity',
            'received_quantity',
            'damaged_quantity',
            'created_at',
            'updated_at',
        ]

    def get_expiry_date(self, obj):
        try:
            exp = obj.production_batch.expiry_date
            if not exp:
                return None
            if isinstance(exp, str):
                from django.utils.dateparse import parse_date
                exp = parse_date(exp.strip().split('T')[0])
            elif isinstance(exp, datetime.datetime):
                exp = exp.date()
            return exp.isoformat() if exp else None
        except Exception:
            return None

class DealerStockRequestSerializer(serializers.ModelSerializer):
    dealer_name = serializers.CharField(source='dealer.business_name', read_only=True)
    dealer_code = serializers.CharField(source='dealer.dealer_code', read_only=True)
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_sku = serializers.CharField(source='product.sku', read_only=True)
    allocations = DealerStockRequestAllocationSerializer(many=True, read_only=True)
    status_history = DealerStockRequestStatusHistorySerializer(many=True, read_only=True)
    status_label = serializers.CharField(source='get_status_display', read_only=True)
    pending_dispatch_quantity = serializers.IntegerField(read_only=True)
    pending_approval_quantity = serializers.IntegerField(read_only=True)
    invoice_summary = serializers.SerializerMethodField()
    can_cancel = serializers.SerializerMethodField()
    cancellation_locked_reason = serializers.SerializerMethodField()
    payment_status = serializers.SerializerMethodField()
    payment_transactions = serializers.SerializerMethodField()
    payment_status_history = serializers.SerializerMethodField()

    def get_invoice_summary(self, obj):
        try:
            inv = obj.invoice
        except Exception:
            inv = None
        if not inv:
            return None
        return {
            'id': inv.id,
            'invoice_number': inv.invoice_number,
            'grand_total': float(inv.grand_total or 0),
            'amount_paid': float(inv.amount_paid or 0),
            'outstanding_balance': float(inv.outstanding_balance or 0),
            'status': inv.status,
            'tax_rate': float(inv.tax_rate or 0),
        }

    def get_can_cancel(self, obj):
        st = (obj.status or '').upper().strip()
        return st in {
            'REQUESTED', 'UNDER_REVIEW', 'APPROVED',
            'PRODUCTION_PENDING', 'PRODUCTION_IN_PROGRESS', 'PRODUCTION_COMPLETED',
            'PREPARED', 'READY_FOR_DISPATCH', 'ON_HOLD',
        }

    def get_cancellation_locked_reason(self, obj):
        st = (obj.status or '').upper().strip()
        if st in {'DISPATCHED', 'RECEIVED', 'COMPLETED', 'PARTIALLY_FULFILLED'}:
            return 'Your order has already been dispatched and can no longer be cancelled.'
        return ''

    def get_payment_status(self, obj):
        try:
            inv = obj.invoice
        except Exception:
            inv = None
        if not inv:
            return 'pending'
        if inv.status == 'PAID':
            return 'paid'
        if inv.status == 'PARTIALLY_PAID':
            return 'partial'
        if inv.status == 'PAYMENT_PENDING_VERIFICATION':
            return 'initiated'
        return 'pending'

    def get_payment_transactions(self, obj):
        try:
            inv = obj.invoice
        except Exception:
            inv = None
        if not inv:
            return []
        return [
            {
                'id': t.id,
                'transaction_number': t.transaction_number,
                'transaction_type': t.transaction_type,
                'payment_method': t.payment_method,
                'amount_paid': float(t.amount_paid or 0),
                'refund_amount': float(t.refund_amount or 0),
                'refund_reason': t.refund_reason,
                'reference_number': t.reference_number or '',
                'payment_status': t.payment_status,
                'payment_date': t.payment_date.isoformat() if t.payment_date else None,
                'notes': t.notes,
            }
            for t in inv.payments.all().order_by('-payment_date', '-id')
        ]

    def get_payment_status_history(self, obj):
        try:
            from billing.models import PaymentStatusHistory
            from django.db.models import Q
            inv = getattr(obj, 'invoice', None)
            q = Q(stock_request=obj)
            if inv:
                q |= Q(invoice=inv)
            return [
                {
                    'id': h.id,
                    'old_status': h.old_status,
                    'new_status': h.new_status,
                    'amount': float(h.amount or 0),
                    'remaining_balance': float(h.remaining_balance or 0),
                    'changed_by_name': (h.changed_by.get_full_name() or h.changed_by.username) if h.changed_by else 'System',
                    'notes': h.notes,
                    'created_at': h.created_at.isoformat() if h.created_at else None,
                }
                for h in PaymentStatusHistory.objects.filter(q).select_related('changed_by').order_by('created_at', 'id')
            ]
        except Exception:
            return []

    class Meta:
        model = DealerStockRequest
        fields = [
            'id',
            'request_number',
            'dealer',
            'dealer_name',
            'dealer_code',
            'product',
            'product_name',
            'product_sku',
            'requested_quantity',
            'approved_quantity',
            'prepared_quantity',
            'dispatched_quantity',
            'received_quantity',
            'damaged_in_transit_quantity',
            'pending_dispatch_quantity',
            'pending_approval_quantity',
            'status',
            'status_label',
            'dealer_notes',
            'admin_notes',
            'received_at',
            'created_at',
            'allocations',
            'status_history',
            'invoice_summary',
            'can_cancel',
            'cancellation_locked_reason',
            'payment_status',
            'payment_transactions',
            'payment_status_history',
            'cancelled_at',
            'cancellation_reason',
            'is_urgent',
            'urgent_delivery_fee',
            'urgent_distance_km',
            'urgent_slab_label',
        ]


class InventoryTransactionLedgerSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    raw_material_name = serializers.CharField(source='raw_material.name', read_only=True)
    dealer_name = serializers.CharField(source='dealer.business_name', read_only=True)
    actor_name = serializers.CharField(source='actor.get_full_name', read_only=True)

    class Meta:
        model = InventoryTransactionLedger
        fields = [
            'transaction_id',
            'transaction_type',
            'material_type',
            'location_type',
            'dealer',
            'dealer_name',
            'product',
            'product_name',
            'raw_material',
            'raw_material_name',
            'production_batch',
            'dealer_batch',
            'quantity',
            'balance_after',
            'unit_cost_or_price',
            'reference_type',
            'reference_id',
            'actor',
            'actor_name',
            'notes',
            'timestamp',
        ]

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        request = self.context.get('request')
        if request and hasattr(request, 'user'):
            user = request.user
            is_admin = user.is_superuser or (hasattr(user, 'profile') and user.profile.role in ['super_admin', 'admin'])
            if not is_admin:
                ret.pop('unit_cost_or_price', None)
        return ret


class ExpenseSerializer(serializers.ModelSerializer):
    recorded_by_name = serializers.CharField(source='recorded_by.get_full_name', read_only=True)

    class Meta:
        model = Expense
        fields = [
            'id',
            'expense_number',
            'category',
            'description',
            'amount',
            'payment_method',
            'receipt_image',
            'paid_date',
            'recorded_by',
            'recorded_by_name',
            'created_at',
        ]


class DailyBusinessReportSerializer(serializers.ModelSerializer):
    # ── Flutter-compatible aliases ───────────────────────────────────────────
    # The model uses verbose field names (total_gross_revenue_inr etc.) but
    # the Flutter screen and synthetic report entries expect the short names.
    gross_revenue = serializers.SerializerMethodField()
    cogs = serializers.SerializerMethodField()
    total_operating_expenses = serializers.SerializerMethodField()
    net_profit_or_loss = serializers.SerializerMethodField()
    total_units_produced = serializers.SerializerMethodField()
    total_units_dispatched = serializers.SerializerMethodField()
    direct_company_revenue = serializers.SerializerMethodField()
    franchise_revenue = serializers.SerializerMethodField()
    gross_profit = serializers.SerializerMethodField()

    class Meta:
        model = DailyBusinessReport
        fields = '__all__'

    def get_gross_revenue(self, obj):
        return float(obj.total_gross_revenue_inr or 0)

    def get_cogs(self, obj):
        return float(obj.total_cogs_inr or 0)

    def get_total_operating_expenses(self, obj):
        return float(obj.total_expenses_inr or 0)

    def get_net_profit_or_loss(self, obj):
        return float(obj.net_profit_inr or 0)

    def get_total_units_produced(self, obj):
        return int(obj.total_production_volume_units or 0)

    def get_total_units_dispatched(self, obj):
        return int(obj.total_dealer_dispatch_units or 0)

    def get_direct_company_revenue(self, obj):
        return float(obj.total_direct_company_revenue_inr or 0)

    def get_franchise_revenue(self, obj):
        return float(obj.total_dealer_sales_revenue_inr or 0)

    def get_gross_profit(self, obj):
        gross = float(obj.total_gross_revenue_inr or 0)
        cogs = float(obj.total_cogs_inr or 0)
        return round(gross - cogs, 2)

