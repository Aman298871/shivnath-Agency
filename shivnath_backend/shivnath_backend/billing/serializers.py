from decimal import Decimal
from rest_framework import serializers
from billing.models import (
    CompanyBillingProfile,
    DealerCreditProfile,
    Invoice,
    PaymentTransaction,
    GSTConfigurationAuditLog,
    FranchisePayment,
    FranchisePaymentAllocation,
    FranchiseLedgerEntry,
    FranchiseCreditLimitAudit,
)


class GSTConfigurationAuditLogSerializer(serializers.ModelSerializer):
    changed_by_name = serializers.SerializerMethodField()

    def get_changed_by_name(self, obj):
        if obj.changed_by:
            return obj.changed_by.get_full_name() or obj.changed_by.username or obj.changed_by.email
        return 'System'

    class Meta:
        model = GSTConfigurationAuditLog
        fields = [
            'id',
            'old_rate',
            'new_rate',
            'old_gst_enabled',
            'new_gst_enabled',
            'old_is_inclusive',
            'new_is_inclusive',
            'effective_date',
            'notes',
            'changed_by',
            'changed_by_name',
            'changed_at',
        ]


class CompanyBillingProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = CompanyBillingProfile
        fields = '__all__'


class DealerCreditProfileSerializer(serializers.ModelSerializer):
    dealer = serializers.PrimaryKeyRelatedField(read_only=True)
    dealer_name = serializers.CharField(source='dealer.business_name', read_only=True)
    dealer_code = serializers.CharField(source='dealer.dealer_code', read_only=True)
    current_balance = serializers.DecimalField(source='current_outstanding', max_digits=12, decimal_places=2, read_only=True)
    available_credit = serializers.SerializerMethodField()
    credit_utilization_percent = serializers.SerializerMethodField()

    def get_available_credit(self, obj):
        limit = obj.credit_limit or Decimal('0.00')
        out = obj.current_outstanding or Decimal('0.00')
        return max(Decimal('0.00'), limit - out)

    def get_credit_utilization_percent(self, obj):
        limit = obj.credit_limit or Decimal('0.00')
        out = obj.current_outstanding or Decimal('0.00')
        if limit <= Decimal('0.00'):
            return 0.0
        return round(float((out / limit) * Decimal('100.00')), 2)

    class Meta:
        model = DealerCreditProfile
        fields = [
            'id',
            'dealer',
            'dealer_name',
            'dealer_code',
            'credit_limit',
            'payment_terms_days',
            'current_outstanding',
            'current_balance',
            'unallocated_advance',
            'available_credit',
            'credit_utilization_percent',
            'credit_status',
            'last_payment_date',
            'updated_at',
        ]


class PaymentTransactionSerializer(serializers.ModelSerializer):
    recorded_by_name = serializers.CharField(source='received_by.get_full_name', read_only=True)
    invoice_number = serializers.CharField(source='invoice.invoice_number', read_only=True)
    order_code = serializers.SerializerMethodField()
    franchise_name = serializers.SerializerMethodField()

    def get_order_code(self, obj):
        if obj.invoice and obj.invoice.order:
            return obj.invoice.order.order_code
        return ''

    def get_franchise_name(self, obj):
        if not obj.invoice:
            return 'SHIVNATH AGENCIES Central'
        inv = obj.invoice
        if inv.order and inv.order.order_source == 'DIRECT_COMPANY':
            return 'Direct (SHIVNATH AGENCIES)'
        if inv.stock_request and inv.stock_request.dealer:
            return inv.stock_request.dealer.business_name
        if inv.order and inv.order.serving_franchise:
            return inv.order.serving_franchise.business_name
        if obj.received_by and hasattr(obj.received_by, 'franchise_profile'):
            return obj.received_by.franchise_profile.business_name
        if inv.invoice_type == 'DEALER_PURCHASE_INVOICE':
            return inv.billed_to_name or 'Dealer'
        return 'Direct (SHIVNATH AGENCIES)'

    class Meta:
        model = PaymentTransaction
        fields = [
            'id',
            'transaction_number',
            'invoice',
            'invoice_number',
            'order_code',
            'franchise_name',
            'payment_method',
            'amount_paid',
            'reference_number',
            'payment_status',
            'receipt_file',
            'received_by',
            'recorded_by_name',
            'notes',
            'payment_date',
        ]


class InvoiceSerializer(serializers.ModelSerializer):
    payments = PaymentTransactionSerializer(many=True, read_only=True)
    outstanding_balance = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    total_amount = serializers.DecimalField(source='grand_total', max_digits=12, decimal_places=2, read_only=True)
    invoice_date = serializers.DateTimeField(source='issued_at', read_only=True)
    dealer_name = serializers.SerializerMethodField()
    franchise_name = serializers.SerializerMethodField()
    customer_name = serializers.SerializerMethodField()
    order_source = serializers.SerializerMethodField()
    order_number = serializers.SerializerMethodField()
    latest_pending_payment = serializers.SerializerMethodField()

    class Meta:
        model = Invoice
        fields = [
            'id',
            'invoice_number',
            'dealer',
            'order',
            'order_number',
            'order_source',
            'stock_request',
            'invoice_type',
            'billed_to_name',
            'billed_to_gstin',
            'billed_to_address',
            'customer_name',
            'dealer_name',
            'franchise_name',
            'subtotal',
            'taxable_amount',
            'tax_rate',
            'cgst_rate',
            'sgst_rate',
            'igst_rate',
            'cgst_amount',
            'sgst_amount',
            'igst_amount',
            'round_off_amount',
            'delivery_charges',
            'discount_amount',
            'points_discount_amount',
            'wallet_amount_debited',
            'grand_total',
            'total_amount',
            'amount_paid',
            'outstanding_balance',
            'status',
            'is_gst_invoice',
            'place_of_supply',
            'state_code',
            'financial_snapshot',
            'issued_at',
            'invoice_date',
            'due_date',
            'payments',
            'latest_pending_payment',
        ]

    def get_order_number(self, obj):
        if obj.order:
            return obj.order.order_code
        return ''

    def get_order_source(self, obj):
        if obj.order:
            return obj.order.order_source
        return 'DIRECT_COMPANY' if obj.invoice_type == 'DIRECT_COMPANY_SALE_INVOICE' else 'FRANCHISE'

    def get_customer_name(self, obj):
        return obj.billed_to_name or (
            obj.order.created_by.get_full_name() if obj.order and obj.order.created_by else 'Customer'
        )

    def get_franchise_name(self, obj):
        if obj.order:
            if obj.order.order_source == 'DIRECT_COMPANY':
                return None
            if obj.order.serving_franchise:
                return obj.order.serving_franchise.business_name
            if obj.order.franchise_name and 'Shivnath' not in obj.order.franchise_name and 'Direct' not in obj.order.franchise_name:
                return obj.order.franchise_name
            return None
        if obj.stock_request and obj.stock_request.dealer:
            return obj.stock_request.dealer.business_name
        if obj.invoice_type == 'DEALER_PURCHASE_INVOICE':
            return obj.billed_to_name
        return None

    def get_dealer_name(self, obj):
        return self.get_franchise_name(obj)

    def get_latest_pending_payment(self, obj):
        pending = obj.payments.filter(payment_status='PENDING').order_by('-payment_date').first()
        if pending:
            return PaymentTransactionSerializer(pending).data
        return None

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        try:
            amt_paid = Decimal(str(ret.get('amount_paid') or '0.00'))
            grand_tot = Decimal(str(ret.get('grand_total') or '0.00'))
            is_order_paid = False
            if instance.order and getattr(instance.order, 'payment_status', '').lower() == 'paid':
                is_order_paid = True
            if grand_tot > Decimal('0.00') and (
                amt_paid >= grand_tot or 
                is_order_paid or 
                (amt_paid > Decimal('0.00') and (grand_tot - amt_paid) <= Decimal('0.05'))
            ):
                ret['status'] = 'PAID'
                ret['amount_paid'] = str(grand_tot)
                ret['outstanding_balance'] = '0.00'
            elif amt_paid > Decimal('0.00') and ret.get('status') == 'UNPAID':
                ret['status'] = 'PARTIALLY_PAID'
        except Exception:
            pass
        return ret


class DeliveryOriginSettingSerializer(serializers.ModelSerializer):
    class Meta:
        from billing.models import DeliveryOriginSetting
        model = DeliveryOriginSetting
        fields = [
            'id',
            'name',
            'city',
            'address',
            'latitude',
            'longitude',
            'phone',
            'free_delivery_radius_km',
            'max_serviceable_radius_km',
            'default_delivery_charge',
            'is_active',
            'updated_at',
        ]
        read_only_fields = ['id', 'updated_at']

    def validate(self, attrs):
        free_r = attrs.get('free_delivery_radius_km')
        max_r = attrs.get('max_serviceable_radius_km')
        fee = attrs.get('default_delivery_charge')

        inst = self.instance
        if free_r is None and inst:
            free_r = inst.free_delivery_radius_km
        if max_r is None and inst:
            max_r = inst.max_serviceable_radius_km

        if free_r is not None and free_r < Decimal('0.00'):
            raise serializers.ValidationError({'free_delivery_radius_km': 'Free delivery radius cannot be negative.'})
        if max_r is not None and max_r < Decimal('0.00'):
            raise serializers.ValidationError({'max_serviceable_radius_km': 'Maximum serviceable radius cannot be negative.'})
        if fee is not None and fee < Decimal('0.00'):
            raise serializers.ValidationError({'default_delivery_charge': 'Default delivery charge cannot be negative.'})

        if free_r is not None and max_r is not None and free_r > max_r:
            raise serializers.ValidationError({
                'free_delivery_radius_km': f'Free delivery radius ({free_r} km) cannot exceed maximum serviceable radius ({max_r} km).'
            })
        return attrs


class DeliveryDistanceBandSerializer(serializers.ModelSerializer):
    class Meta:
        from billing.models import DeliveryDistanceBand
        model = DeliveryDistanceBand
        fields = [
            'id',
            'name',
            'min_distance_km',
            'max_distance_km',
            'delivery_charge',
            'is_active',
            'is_supported',
            'applies_to',
            'order',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def to_internal_value(self, data):
        if isinstance(data, dict):
            data = data.copy()
            name_val = (data.get('name') or data.get('label') or '').strip()
            if not name_val:
                min_k = data.get('min_distance_km', '0')
                max_k = data.get('max_distance_km')
                if max_k is not None and str(max_k).strip() != '':
                    name_val = f"{min_k} - {max_k} km Delivery"
                else:
                    name_val = f"Above {min_k} km Delivery"
            data['name'] = name_val
        return super().to_internal_value(data)

    def validate(self, attrs):
        instance = self.instance
        min_k = attrs.get('min_distance_km', getattr(instance, 'min_distance_km', Decimal('0.00')) if instance else Decimal('0.00'))
        max_k = attrs.get('max_distance_km', getattr(instance, 'max_distance_km', None) if instance else None)
        delivery_charge = attrs.get('delivery_charge', getattr(instance, 'delivery_charge', Decimal('0.00')) if instance else Decimal('0.00'))
        is_active = attrs.get('is_active', getattr(instance, 'is_active', True) if instance else True)
        applies_to = attrs.get('applies_to', getattr(instance, 'applies_to', 'ALL') if instance else 'ALL')

        if min_k is not None and min_k < Decimal('0.00'):
            raise serializers.ValidationError({'min_distance_km': 'Minimum distance cannot be negative.'})

        if max_k is not None:
            if min_k is not None and max_k <= min_k:
                raise serializers.ValidationError({'max_distance_km': f'Maximum distance ({max_k} km) must be strictly greater than minimum distance ({min_k} km).'})

        if delivery_charge is not None and delivery_charge < Decimal('0.00'):
            raise serializers.ValidationError({'delivery_charge': 'Delivery charge cannot be negative.'})

        if is_active:
            from billing.models import DeliveryDistanceBand
            from django.db import models
            existing_bands = DeliveryDistanceBand.objects.filter(is_active=True)
            if instance:
                existing_bands = existing_bands.exclude(pk=instance.pk)
            if applies_to != 'ALL':
                existing_bands = existing_bands.filter(models.Q(applies_to=applies_to) | models.Q(applies_to='ALL'))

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
                    raise serializers.ValidationError({
                        'non_field_errors': [
                            f"Overlapping distance band detected with '{ex.name}' ({ex_min} to {upper_str}). Please adjust band boundaries to prevent overlap."
                        ]
                    })

        return attrs

