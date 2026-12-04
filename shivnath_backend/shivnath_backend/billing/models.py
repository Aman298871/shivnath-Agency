from decimal import Decimal
from django.db import models
from django.contrib.auth.models import User
import uuid


class CompanyBillingProfile(models.Model):
    """
    Authoritative company billing/tax configuration for Shivnath Agency.
    Governs invoice prefixes, registered address, GSTIN, PAN, and tax percentages.
    """
    legal_name = models.CharField(max_length=255, blank=True, default='')
    trade_name = models.CharField(max_length=255, blank=True, default='')
    gstin = models.CharField(max_length=30, blank=True, default='')
    pan = models.CharField(max_length=20, blank=True, default='')
    registered_address = models.TextField(blank=True, default='')
    state_name = models.CharField(max_length=100, blank=True, default='')
    state_code = models.CharField(max_length=10, blank=True, default='')
    invoice_prefix = models.CharField(max_length=30, default='SHV/2026/')
    default_gst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('18.00'), help_text="Authoritative GST rate (%) configured by Admin")
    cgst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('9.00'))
    sgst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('9.00'))
    igst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('18.00'))
    is_price_inclusive_gst = models.BooleanField(default=True, help_text="True if product prices already include GST, False if added on top (exclusive)")
    is_delivery_taxable = models.BooleanField(default=False, help_text="True if delivery charges are subject to GST")
    gst_enabled = models.BooleanField(default=True, help_text="Master toggle for applying GST across new transactions")
    gst_effective_date = models.DateField(null=True, blank=True, help_text="Effective date from which this GST configuration applies")
    round_off_enabled = models.BooleanField(default=False, help_text="Auto round-off final payable totals to nearest rupee")
    bank_name = models.CharField(max_length=150, blank=True, default='')
    bank_account_number = models.CharField(max_length=50, blank=True, default='')
    bank_ifsc_code = models.CharField(max_length=30, blank=True, default='')
    upi_id = models.CharField(max_length=100, blank=True, default='')
    phone = models.CharField(max_length=20, blank=True, default='')
    email = models.EmailField(blank=True, default='')
    is_configured = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Company Billing Profile'
        verbose_name_plural = 'Company Billing Profiles'

    def save(self, *args, **kwargs):
        if self.default_gst_rate is not None:
            rate_dec = Decimal(str(self.default_gst_rate))
            half = (rate_dec / Decimal('2.00')).quantize(Decimal('0.01'))
            self.cgst_rate = half
            self.sgst_rate = half
            self.igst_rate = rate_dec
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.trade_name or self.legal_name or 'Unconfigured Company Profile'} ({self.gstin or 'No GST'})"


class DeliveryOriginSetting(models.Model):
    """
    Authoritative dispatch origin for distance-based delivery calculations.
    """
    name = models.CharField(max_length=150, default="Shivnath Agency Central Dispatch")
    city = models.CharField(max_length=100, default="Raipur", blank=True, help_text="Hub City/District")
    address = models.TextField(default="Ekta Nagar, Pragati Nagar, LIC Colony, near Mowa Thana, Raipur, Chhattisgarh")
    latitude = models.DecimalField(max_digits=9, decimal_places=6, default=Decimal('21.267800'), help_text="Origin Latitude")
    longitude = models.DecimalField(max_digits=9, decimal_places=6, default=Decimal('81.671100'), help_text="Origin Longitude")
    phone = models.CharField(max_length=20, blank=True, default='')
    free_delivery_radius_km = models.DecimalField(max_digits=6, decimal_places=2, default=Decimal('0.00'), help_text="Free delivery within this radius (km)")
    max_serviceable_radius_km = models.DecimalField(max_digits=6, decimal_places=2, default=Decimal('500.00'), help_text="Maximum serviceable radius (km)")
    default_delivery_charge = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('30.00'), help_text="Default base delivery fee")
    is_active = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Delivery Origin Setting'
        verbose_name_plural = 'Delivery Origin Settings'

    def __str__(self):
        return f"{self.name} ({self.latitude}, {self.longitude}) [{'Active' if self.is_active else 'Inactive'}]"

    @classmethod
    def get_active_origin(cls):
        origin = cls.objects.filter(is_active=True).first()
        if not origin:
            origin = cls.objects.create(
                name="Shivnath Agency Central Dispatch",
                address="Ekta Nagar, Pragati Nagar, LIC Colony, near Mowa Thana, Raipur, Chhattisgarh",
                latitude=Decimal('21.267800'),
                longitude=Decimal('81.671100'),
                is_active=True
            )
        return origin


class DeliveryDistanceBand(models.Model):
    """
    Admin-configurable distance bands and delivery pricing.
    Example:
    0 to 2 km: ₹30
    >2 to 5 km: ₹60
    >5 to 10 km: ₹120
    >10 km: Unsupported / Custom Admin quote
    """
    CHANNEL_CHOICES = [
        ('ALL', 'All Orders'),
        ('CUSTOMER', 'Customer Orders Only'),
        ('FRANCHISE', 'Franchise Orders Only'),
    ]

    name = models.CharField(max_length=100, help_text="e.g. '0-2 km Standard Local Delivery'")
    min_distance_km = models.DecimalField(max_digits=6, decimal_places=2, default=Decimal('0.00'), help_text="Lower bound in km (inclusive for band 0, exclusive for higher bands)")
    max_distance_km = models.DecimalField(max_digits=6, decimal_places=2, null=True, blank=True, help_text="Upper bound in km (null for open-ended final band)")
    delivery_charge = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'), help_text="Authoritative delivery fee in INR")
    is_active = models.BooleanField(default=True)
    is_supported = models.BooleanField(default=True, help_text="Set to False if orders beyond this distance are not serviceable")
    applies_to = models.CharField(max_length=20, choices=CHANNEL_CHOICES, default='ALL')
    order = models.PositiveIntegerField(default=0, help_text="Display/evaluation order")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['order', 'min_distance_km']
        verbose_name = 'Delivery Distance Band'
        verbose_name_plural = 'Delivery Distance Bands'

    def __str__(self):
        upper = f"{self.max_distance_km} km" if self.max_distance_km is not None else "Above"
        return f"{self.name}: {self.min_distance_km} to {upper} -> ₹{self.delivery_charge} ({self.applies_to})"


class DealerCreditProfile(models.Model):
    """
    Tracks credit limit, payment terms, and outstanding balances per wholesale dealer.
    """
    STATUS_CHOICES = [
        ('GOOD_STANDING', 'Good Standing'),
        ('PAYMENT_DUE', 'Payment Due'),
        ('CREDIT_BLOCKED', 'Credit Blocked'),
    ]

    dealer = models.OneToOneField(
        'accounts.FranchiseProfile',
        on_delete=models.CASCADE,
        related_name='credit_profile'
    )
    credit_limit = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00')
    )
    payment_terms_days = models.PositiveIntegerField(
        default=15,
        help_text="Configurable payment terms (e.g. 0/Immediate, 7, 15, 30, custom days)"
    )
    current_outstanding = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00')
    )
    unallocated_advance = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00'),
        help_text="Advance / unallocated credit balance available to adjust against invoices"
    )

    credit_status = models.CharField(
        max_length=30,
        choices=STATUS_CHOICES,
        default='GOOD_STANDING'
    )
    last_payment_date = models.DateField(
        null=True,
        blank=True
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Dealer Credit Profile'
        verbose_name_plural = 'Dealer Credit Profiles'

    def __str__(self):
        return f"{self.dealer.business_name} - Outstanding: ₹{self.current_outstanding} / Limit: ₹{self.credit_limit} ({self.credit_status})"


class Invoice(models.Model):
    """
    Authoritative financial and billing record for customer sales and dealer wholesale stock transfers.
    """
    INVOICE_TYPE_CHOICES = [
        ('DEALER_PURCHASE_INVOICE', 'Dealer Purchase Invoice (Wholesale Transfer)'),
        ('CUSTOMER_SALE_INVOICE', 'Customer Sale Invoice (Dealer Fulfilled)'),
        ('DIRECT_COMPANY_SALE_INVOICE', 'Direct Company Sale Invoice'),
    ]

    STATUS_CHOICES = [
        ('UNPAID', 'Unpaid'),
        ('PARTIALLY_PAID', 'Partially Paid'),
        ('PAYMENT_PENDING_VERIFICATION', 'Payment Submitted (Pending Verification)'),
        ('PAID', 'Paid'),
        ('CANCELLED', 'Cancelled'),
    ]

    invoice_number = models.CharField(
        max_length=100,
        unique=True,
        db_index=True
    )
    order = models.OneToOneField(
        'orders.Order',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='invoice'
    )
    stock_request = models.OneToOneField(
        'inventory.DealerStockRequest',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='invoice'
    )
    dealer = models.ForeignKey(
        'accounts.FranchiseProfile',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='invoices',
        help_text="Associated franchise account for wholesale/dealer invoices"
    )
    invoice_type = models.CharField(
        max_length=40,
        choices=INVOICE_TYPE_CHOICES,
        default='CUSTOMER_SALE_INVOICE'
    )
    billed_to_name = models.CharField(max_length=255)
    billed_to_gstin = models.CharField(max_length=30, blank=True, default='')
    billed_to_address = models.TextField(blank=True, default='')
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    cgst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('0.00'))
    sgst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('0.00'))
    igst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('0.00'))
    cgst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    sgst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    igst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    round_off_amount = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('0.00'))
    delivery_charges = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('18.00'), help_text="Authoritative GST rate (%) applied to this invoice")
    taxable_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'), help_text="Net taxable value before tax")
    is_price_inclusive_gst = models.BooleanField(default=False, help_text="True if item prices are inclusive of GST")
    is_delivery_taxable = models.BooleanField(default=True, help_text="True if delivery charges were included in taxable value")
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    points_discount_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    wallet_amount_debited = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    grand_total = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    amount_paid = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    is_gst_invoice = models.BooleanField(default=False)
    place_of_supply = models.CharField(max_length=100, blank=True, default='Chhattisgarh')
    state_code = models.CharField(max_length=10, blank=True, default='22')
    financial_snapshot = models.JSONField(default=dict, blank=True)
    status = models.CharField(
        max_length=40,
        choices=STATUS_CHOICES,
        default='UNPAID'
    )
    issued_at = models.DateTimeField(auto_now_add=True)
    due_date = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ['-issued_at']
        verbose_name = 'Invoice'
        verbose_name_plural = 'Invoices'

    def __str__(self):
        return f"{self.invoice_number} - {self.billed_to_name} (₹{self.grand_total}) [{self.status}]"

    @property
    def outstanding_balance(self):
        if self.status == 'PAID' or self.amount_paid >= self.grand_total:
            return Decimal('0.00')
        if self.amount_paid > Decimal('0.00') and (self.grand_total - self.amount_paid) <= Decimal('0.05'):
            return Decimal('0.00')
        return max(Decimal('0.00'), self.grand_total - self.amount_paid)

    @property
    def order_source(self):
        return self.order.order_source if self.order else 'DIRECT_COMPANY'

    @property
    def serving_franchise(self):
        return self.order.serving_franchise if self.order else None

    @property
    def payment_status(self):
        return self.status

    @property
    def tax_amount(self):
        return (self.cgst_amount or Decimal('0.00')) + (self.sgst_amount or Decimal('0.00')) + (self.igst_amount or Decimal('0.00'))

    def record_payment(self, amount, payment_method='CASH', reference_number='', notes='', actor=None):
        from billing.services import record_payment_transaction
        txn = record_payment_transaction(
            invoice_id=self.id,
            amount_paid=amount,
            payment_method=payment_method,
            reference_number=reference_number,
            actor=actor,
            notes=notes,
        )
        self.refresh_from_db()
        return txn


class PaymentTransaction(models.Model):
    """
    Authoritative payment receipt record. Updates Invoice and DealerCreditProfile atomically.
    """
    PAYMENT_METHOD_CHOICES = [
        ('CASH', 'Cash'),
        ('UPI', 'UPI'),
        ('RAZORPAY', 'Razorpay Online Payment'),
        ('NEFT_RTGS', 'NEFT / RTGS / Bank Transfer'),
        ('CHEQUE', 'Cheque'),
        ('CREDIT_ADJUSTMENT', 'Credit / Ledger Adjustment'),
    ]

    TRANSACTION_TYPE_CHOICES = [
        ('PAYMENT', 'Payment'),
        ('REFUND', 'Refund / Reversal'),
    ]

    STATUS_CHOICES = [
        ('INITIATED', 'Initiated'),
        ('SUCCESS', 'Success'),
        ('PENDING', 'Pending Verification'),
        ('REJECTED', 'Rejected'),
        ('FAILED', 'Failed'),
        ('REFUND_INITIATED', 'Refund Initiated'),
        ('PARTIALLY_REFUNDED', 'Partially Refunded'),
        ('REFUNDED', 'Refunded'),
    ]

    transaction_number = models.CharField(
        max_length=100,
        unique=True,
        db_index=True
    )
    invoice = models.ForeignKey(
        Invoice,
        on_delete=models.CASCADE,
        related_name='payments'
    )
    payment_method = models.CharField(
        max_length=30,
        choices=PAYMENT_METHOD_CHOICES,
        default='RAZORPAY'
    )
    amount_paid = models.DecimalField(
        max_digits=12,
        decimal_places=2
    )
    reference_number = models.CharField(
        max_length=100,
        blank=True,
        default='',
        help_text="UTR / Cheque No / Payment Gateway Reference ID"
    )
    razorpay_order_id = models.CharField(
        max_length=100,
        blank=True,
        default='',
        help_text="Razorpay Order ID"
    )
    razorpay_payment_id = models.CharField(
        max_length=100,
        blank=True,
        default='',
        help_text="Razorpay Payment ID"
    )
    razorpay_signature = models.CharField(
        max_length=255,
        blank=True,
        default='',
        help_text="Razorpay Signature"
    )
    payment_status = models.CharField(
        max_length=30,
        choices=STATUS_CHOICES,
        default='SUCCESS'
    )
    receipt_file = models.FileField(
        upload_to='payment_receipts/',
        null=True,
        blank=True
    )
    received_by = models.ForeignKey(
        User,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='recorded_payments'
    )
    transaction_type = models.CharField(
        max_length=20,
        choices=TRANSACTION_TYPE_CHOICES,
        default='PAYMENT',
        db_index=True,
    )
    refund_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    refund_reason = models.TextField(blank=True, default='')
    refunded_at = models.DateTimeField(null=True, blank=True)
    refund_reference = models.CharField(max_length=120, blank=True, default='')
    parent_transaction = models.ForeignKey(
        'self',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='refund_transactions',
    )
    idempotency_key = models.CharField(
        max_length=120,
        unique=True,
        null=True,
        blank=True,
        db_index=True,
    )
    notes = models.TextField(blank=True, default='')
    payment_date = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-payment_date']
        verbose_name = 'Payment Transaction'
        verbose_name_plural = 'Payment Transactions'

    def __str__(self):
        return f"PAY-{self.transaction_number} -> {self.invoice.invoice_number} (₹{self.amount_paid}) [{self.payment_status}]"


class GSTConfigurationAuditLog(models.Model):
    """Immutable audit log whenever centralized GST configuration changes."""
    old_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('18.00'))
    new_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('18.00'))
    old_gst_enabled = models.BooleanField(default=True)
    new_gst_enabled = models.BooleanField(default=True)
    old_is_inclusive = models.BooleanField(default=True)
    new_is_inclusive = models.BooleanField(default=True)
    effective_date = models.DateField(null=True, blank=True)
    changed_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='gst_audit_changes')
    changed_at = models.DateTimeField(auto_now_add=True)
    notes = models.TextField(blank=True, default='')

    class Meta:
        ordering = ['-changed_at']

    def __str__(self):
        return f"GST {self.old_rate}% -> {self.new_rate}% (Effective: {self.effective_date})"


class FranchisePayment(models.Model):
    """Franchise payment receipt supporting partial, multi-invoice allocations, and advance balances."""
    PAYMENT_MODE_CHOICES = [
        ('CASH', 'Cash'),
        ('UPI', 'UPI'),
        ('BANK_TRANSFER', 'Bank Transfer'),
        ('CHEQUE', 'Cheque'),
        ('OTHER', 'Other'),
    ]
    STATUS_CHOICES = [
        ('ACTIVE', 'Active'),
        ('REVERSED', 'Reversed'),
    ]

    payment_number = models.CharField(max_length=80, unique=True, db_index=True)
    dealer = models.ForeignKey('accounts.FranchiseProfile', on_delete=models.CASCADE, related_name='franchise_payments')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    allocated_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    unallocated_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    payment_mode = models.CharField(max_length=30, choices=PAYMENT_MODE_CHOICES, default='BANK_TRANSFER')
    payment_date = models.DateTimeField()
    reference_number = models.CharField(max_length=120, blank=True, default='')
    receipt_file = models.FileField(upload_to='franchise_payment_receipts/', null=True, blank=True)
    remarks = models.TextField(blank=True, default='')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='ACTIVE', db_index=True)
    recorded_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='recorded_franchise_payments')
    reversed_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='reversed_franchise_payments')
    reversed_at = models.DateTimeField(null=True, blank=True)
    reversal_reason = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-payment_date', '-id']

    def __str__(self):
        return f"{self.payment_number} - {self.dealer.business_name} (₹{self.amount}) [{self.status}]"


class FranchisePaymentAllocation(models.Model):
    """Auditable allocation linking a FranchisePayment (or advance) to specific Invoice(s)."""
    payment = models.ForeignKey(FranchisePayment, on_delete=models.CASCADE, related_name='allocations')
    invoice = models.ForeignKey(Invoice, on_delete=models.CASCADE, related_name='franchise_allocations')
    allocated_amount = models.DecimalField(max_digits=12, decimal_places=2)
    allocated_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='franchise_payment_allocations')
    allocated_at = models.DateTimeField(auto_now_add=True)
    is_reversed = models.BooleanField(default=False, db_index=True)
    notes = models.TextField(blank=True, default='')

    class Meta:
        ordering = ['-allocated_at', '-id']


class FranchiseLedgerEntry(models.Model):
    """Persisted chronological financial statement & double-entry ledger per Franchise."""
    ENTRY_TYPE_CHOICES = [
        ('DEBIT_INVOICE', 'Invoice / Debit'),
        ('CREDIT_PAYMENT', 'Payment Receipt'),
        ('CREDIT_ADVANCE', 'Advance Credit'),
        ('ADJUSTMENT_CREDIT', 'Credit Adjustment / Return'),
        ('ADJUSTMENT_DEBIT', 'Debit Adjustment'),
        ('REVERSAL', 'Payment Reversal'),
        ('CREDIT_LIMIT_CHANGE', 'Credit Limit Updated'),
    ]

    dealer = models.ForeignKey('accounts.FranchiseProfile', on_delete=models.CASCADE, related_name='ledger_entries')
    entry_date = models.DateTimeField(db_index=True)
    entry_type = models.CharField(max_length=30, choices=ENTRY_TYPE_CHOICES, db_index=True)
    reference_type = models.CharField(max_length=40, blank=True, default='')
    reference_id = models.PositiveIntegerField(null=True, blank=True)
    document_number = models.CharField(max_length=100, blank=True, default='')
    description = models.TextField(blank=True, default='')
    debit_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    credit_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    running_balance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    created_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='franchise_ledger_entries')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['entry_date', 'id']
        indexes = [
            models.Index(fields=['dealer', 'entry_date']),
        ]


class FranchiseCreditLimitAudit(models.Model):
    """Audit log of all changes to Franchise credit limit, terms, and status."""
    dealer = models.ForeignKey('accounts.FranchiseProfile', on_delete=models.CASCADE, related_name='credit_limit_audits')
    old_limit = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    new_limit = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    old_terms_days = models.PositiveIntegerField(default=15)
    new_terms_days = models.PositiveIntegerField(default=15)
    old_status = models.CharField(max_length=30, blank=True, default='')
    new_status = models.CharField(max_length=30, blank=True, default='')
    changed_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='credit_limit_changes')
    changed_at = models.DateTimeField(auto_now_add=True)
    notes = models.TextField(blank=True, default='')

    class Meta:
        ordering = ['-changed_at']


class UrgentDeliveryConfig(models.Model):
    """Admin-configurable urgent delivery pricing using customer's registered GPS as reference."""
    PRICING_METHOD_CHOICES = [
        ('SLAB', 'Distance Slabs'),
        ('FIXED', 'Fixed Charge'),
        ('BASE_PLUS_PER_KM', 'Base + Per-KM Charge'),
    ]

    is_enabled = models.BooleanField(default=True)
    pricing_method = models.CharField(max_length=30, choices=PRICING_METHOD_CHOICES, default='SLAB')
    fixed_charge = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('50.00'))
    base_charge = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('50.00'))
    per_km_charge = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('15.00'))
    min_charge = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('50.00'))
    max_charge = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('500.00'))
    max_urgent_radius_km = models.DecimalField(max_digits=6, decimal_places=2, default=Decimal('50.00'))
    min_order_amount = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))
    currency = models.CharField(max_length=10, default='INR')
    allowed_for_customers = models.BooleanField(default=True)
    allowed_for_franchises = models.BooleanField(default=True)
    distance_method = models.CharField(max_length=30, default='HAVERSINE')
    reference_rule = models.CharField(max_length=50, default='CUSTOMER_REGISTERED_GPS')
    updated_at = models.DateTimeField(auto_now=True)

    @classmethod
    def get_active(cls):
        obj = cls.objects.first()
        if not obj:
            obj = cls.objects.create()
        if not obj.slabs.exists():
            defaults = [
                (Decimal('0.00'), Decimal('1.00'), Decimal('50.00'), 1, '0–1 km'),
                (Decimal('1.00'), Decimal('3.00'), Decimal('70.00'), 2, 'Above 1–3 km'),
                (Decimal('3.00'), Decimal('5.00'), Decimal('100.00'), 3, 'Above 3–5 km'),
                (Decimal('5.00'), Decimal('10.00'), Decimal('130.00'), 4, 'Above 5–10 km'),
                (Decimal('10.00'), Decimal('20.00'), Decimal('160.00'), 5, 'Above 10–20 km'),
                (Decimal('20.00'), Decimal('50.00'), Decimal('200.00'), 6, 'Above 20–50 km'),
            ]
            for mn, mx, chg, order, desc in defaults:
                UrgentDeliverySlab.objects.create(
                    config=obj,
                    min_distance_km=mn,
                    max_distance_km=mx,
                    charge_amount=chg,
                    sort_order=order,
                    description=desc,
                    is_active=True,
                )
        return obj


class UrgentDeliverySlab(models.Model):
    """Distance-based pricing slab for Urgent Delivery."""
    config = models.ForeignKey(UrgentDeliveryConfig, on_delete=models.CASCADE, related_name='slabs')
    min_distance_km = models.DecimalField(max_digits=7, decimal_places=2)
    max_distance_km = models.DecimalField(max_digits=7, decimal_places=2)
    charge_amount = models.DecimalField(max_digits=8, decimal_places=2)
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)
    description = models.CharField(max_length=200, blank=True, default='')

    class Meta:
        ordering = ['sort_order', 'min_distance_km', 'id']

    def __str__(self):
        return f"{self.min_distance_km}–{self.max_distance_km} km: ₹{self.charge_amount}"


class UrgentDeliveryConfigAuditLog(models.Model):
    """Audit trail of admin changes to urgent delivery configuration and slabs."""
    changed_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='urgent_config_audits')
    action = models.CharField(max_length=80)
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class PaymentStatusHistory(models.Model):
    """Separate immutable audit timeline for payment & refund status changes."""
    order = models.ForeignKey(
        'orders.Order',
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name='payment_status_history',
    )
    invoice = models.ForeignKey(
        Invoice,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name='payment_status_history',
    )
    stock_request = models.ForeignKey(
        'inventory.DealerStockRequest',
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name='payment_status_history',
    )
    transaction = models.ForeignKey(
        PaymentTransaction,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='status_history',
    )
    old_status = models.CharField(max_length=40, blank=True, default='')
    new_status = models.CharField(max_length=40)
    amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    remaining_balance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    changed_by = models.ForeignKey(
        User,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='payment_status_changes',
    )
    notes = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']
        verbose_name = 'Payment Status History'
        verbose_name_plural = 'Payment Status Histories'

    def __str__(self):
        target = self.order.order_code if self.order else (self.invoice.invoice_number if self.invoice else 'Payment')
        return f"{target}: {self.old_status} -> {self.new_status}"

