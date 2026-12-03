from django.db import models
from django.contrib.auth.models import User
from products.models import Product


class Quotation(models.Model):
    STATUS_CHOICES = [
        ("draft", "Draft"),
        ("published", "Published"),
        ("accepted", "Accepted"),
        ("rejected", "Rejected"),
        ("expired", "Expired"),
        ("withdrawn", "Withdrawn"),
    ]

    QUOTATION_TYPE_CHOICES = [
        ("franchise", "Franchise Quotation"),
        ("bottle", "Bottle Quotation"),
        ("jar", "Jar Quotation"),
        ("bulk", "Bulk Quantity Quotation"),
        ("custom", "Custom Quotation"),
    ]

    TARGET_AUDIENCE_CHOICES = [
        ("franchise", "Franchise"),
    ]

    title = models.CharField(max_length=200)
    quotation_number = models.CharField(
        max_length=50,
        blank=True,
        default="",
        db_index=True,
        help_text="Official unique reference code e.g. Q-FRN-2026-001"
    )
    status = models.CharField(
        max_length=30,
        choices=STATUS_CHOICES,
        default="published",
        db_index=True,
    )
    franchise = models.ForeignKey(
        "accounts.FranchiseProfile",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="quotations",
        help_text="Target franchise for this quotation (Exclusively for Franchises)."
    )
    quotation_type = models.CharField(
        max_length=50,
        choices=QUOTATION_TYPE_CHOICES,
        default="franchise",
    )
    product = models.ForeignKey(
        Product,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="quotations",
    )
    quantity_tier = models.CharField(
        max_length=100,
        blank=True,
        default="1 Unit",
        help_text="e.g. 50+ Jars, 100+ Boxes, 500+ Bottles",
    )
    unit_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=0.0,
    )
    total_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=0.0,
    )
    discount_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=0.0,
    )
    additional_charges = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=0.0,
    )
    final_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=0.0,
    )
    items_json = models.JSONField(default=list, blank=True)
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    taxable_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    gst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=18.00)
    cgst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=9.00)
    sgst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=9.00)
    igst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=0.00)
    cgst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    sgst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    igst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    total_tax = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    round_off_amount = models.DecimalField(max_digits=8, decimal_places=2, default=0.00)
    is_price_inclusive_gst = models.BooleanField(default=False)
    gst_state_name = models.CharField(max_length=100, blank=True, default="")
    place_of_supply = models.CharField(max_length=100, blank=True, default="Chhattisgarh")
    is_intra_state = models.BooleanField(default=True)
    financial_snapshot = models.JSONField(default=dict, blank=True)
    version = models.PositiveIntegerField(default=1)
    parent_quotation = models.ForeignKey(
        "self",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="revisions",
    )
    applicable_terms = models.TextField(
        blank=True,
        default="Standard delivery, purity warranty, and franchise operating terms apply.",
    )
    notes = models.TextField(blank=True, default="")
    validity = models.CharField(
        max_length=100,
        blank=True,
        default="Valid for 30 days from generation",
    )
    published_at = models.DateTimeField(null=True, blank=True)
    valid_until = models.DateField(null=True, blank=True)
    accepted_at = models.DateTimeField(null=True, blank=True)
    accepted_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="accepted_quotations",
    )
    rejection_reason = models.TextField(blank=True, default="")
    status_history = models.JSONField(default=list, blank=True)
    is_read_by_franchise = models.BooleanField(default=False)
    target_audience = models.CharField(
        max_length=30,
        choices=TARGET_AUDIENCE_CHOICES,
        default="franchise",
    )
    pdf_file = models.FileField(
        upload_to="quotations/",
        null=True,
        blank=True,
        help_text="Uploaded official quotation PDF file",
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]

    def save(self, *args, **kwargs):
        is_new = self.pk is None
        # Recalculate final_amount if 0
        from decimal import Decimal
        if not self.final_amount or self.final_amount == 0:
            base = Decimal(str(self.total_price if self.total_price > 0 else self.unit_price))
            disc_pct = Decimal(str(self.discount_percent or 0))
            discount = base * (disc_pct / Decimal('100'))
            add_charges = Decimal(str(self.additional_charges or 0))
            self.final_amount = max(Decimal('0.00'), base - discount + add_charges)

        super().save(*args, **kwargs)

        if not self.quotation_number:
            year = self.created_at.year if self.created_at else 2026
            self.quotation_number = f"Q-FRN-{year}-{self.id:04d}"
            if self.version and self.version > 1:
                self.quotation_number = f"{self.quotation_number}-V{self.version}"
            Quotation.objects.filter(pk=self.pk).update(quotation_number=self.quotation_number)

    def recalculate_with_gst(self, gst_config=None, force=False):
        """
        Recalculates quotation base, discount, taxable amount, GST split (CGST+SGST vs IGST),
        round-off, and final_amount using centralized CompanyBillingProfile GST configuration.
        Historical published/accepted quotes keep their saved snapshot unless force=True (explicit revision).
        """
        from decimal import Decimal, ROUND_HALF_UP
        from billing.tax_calculator import get_active_gst_config, calculate_order_tax_and_totals, resolve_is_intra_state

        if self.status in ('published', 'accepted') and self.financial_snapshot and not force:
            return self

        cfg = gst_config or get_active_gst_config()
        items = list(self.items_json or [])
        if items:
            base = sum(
                Decimal(str(it.get('total_price') if it.get('total_price') is not None else (Decimal(str(it.get('unit_price', 0))) * Decimal(str(it.get('quantity', 1))))))
                for it in items
            )
        else:
            base = Decimal(str(self.total_price if self.total_price and self.total_price > 0 else self.unit_price or 0))
        base = base.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
        if not items and (not self.total_price or Decimal(str(self.total_price)) == Decimal('0.00')):
            self.total_price = base
        elif items:
            self.total_price = base

        disc_pct = Decimal(str(self.discount_percent or 0))
        disc_amt = (base * (disc_pct / Decimal('100.00'))).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
        add_charges = Decimal(str(self.additional_charges or 0)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

        buyer_state = self.gst_state_name or self.place_of_supply or (getattr(self.franchise, 'city', '') if self.franchise else '')
        buyer_gstin = getattr(self.franchise, 'gst_number', '') if self.franchise else ''
        intra = resolve_is_intra_state(cfg.get('profile'), buyer_state=buyer_state, buyer_gstin=buyer_gstin, place_of_supply=self.place_of_supply)

        tax_res = calculate_order_tax_and_totals(
            subtotal=base,
            delivery_fee=add_charges,
            promo_discount=disc_amt,
            is_intra_state=intra,
            gst_rate=cfg['effective_gst_rate'],
            is_price_inclusive_gst=cfg.get('is_price_inclusive_gst', False),
            is_delivery_taxable=True,
            round_off_enabled=cfg.get('round_off_enabled', False),
            gst_enabled=cfg.get('gst_enabled', True),
        )

        self.discount_amount = disc_amt
        self.taxable_amount = tax_res['taxable_amount']
        self.gst_rate = tax_res['gst_rate']
        self.cgst_rate = tax_res['cgst_rate']
        self.sgst_rate = tax_res['sgst_rate']
        self.igst_rate = tax_res['igst_rate']
        self.cgst_amount = tax_res['cgst_amount']
        self.sgst_amount = tax_res['sgst_amount']
        self.igst_amount = tax_res['igst_amount']
        self.total_tax = tax_res['total_tax']
        self.round_off_amount = tax_res.get('round_off_amount', Decimal('0.00'))
        self.is_price_inclusive_gst = cfg.get('is_price_inclusive_gst', False)
        self.is_intra_state = intra
        self.final_amount = tax_res['grand_total']
        self.financial_snapshot = {
            'company_name': cfg.get('company_name', 'Shivnath Agency'),
            'legal_name': cfg.get('legal_name', ''),
            'gstin': cfg.get('gstin', ''),
            'address': cfg.get('registered_address', ''),
            'state_name': cfg.get('state_name', 'Chhattisgarh'),
            'state_code': cfg.get('state_code', '22'),
            'phone': cfg.get('phone', ''),
            'email': cfg.get('email', ''),
            'base_amount': str(base),
            'discount_percent': str(disc_pct),
            'discount_amount': str(disc_amt),
            'additional_charges': str(add_charges),
            'taxable_amount': str(self.taxable_amount),
            'gst_rate': str(self.gst_rate),
            'cgst_rate': str(self.cgst_rate),
            'sgst_rate': str(self.sgst_rate),
            'igst_rate': str(self.igst_rate),
            'cgst_amount': str(self.cgst_amount),
            'sgst_amount': str(self.sgst_amount),
            'igst_amount': str(self.igst_amount),
            'total_tax': str(self.total_tax),
            'round_off_amount': str(self.round_off_amount),
            'is_price_inclusive_gst': bool(self.is_price_inclusive_gst),
            'is_intra_state': bool(intra),
            'final_amount': str(self.final_amount),
            'version': self.version,
        }
        self.save()
        return self

    def __str__(self):
        franchise_name = self.franchise.business_name if self.franchise else "Unassigned"
        return f"{self.quotation_number or self.title} [{franchise_name}] (₹{self.final_amount or self.total_price or self.unit_price})"


class ChatbotOption(models.Model):
    INQUIRY_TYPE_CHOICES = [
        ("customer", "Customer / Product Inquiry"),
        ("franchise", "Franchise Inquiry"),
        ("both", "Both"),
    ]

    title = models.CharField(max_length=200)
    inquiry_type = models.CharField(
        max_length=30,
        choices=INQUIRY_TYPE_CHOICES,
        default="customer",
    )
    parent = models.ForeignKey(
        "self",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="children",
    )
    order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    is_lead_trigger = models.BooleanField(
        default=False,
        help_text="Triggers lead capture qualification when selected",
    )
    lead_inquiry_type = models.CharField(
        max_length=30,
        choices=INQUIRY_TYPE_CHOICES,
        blank=True,
        default="",
    )
    answer_text = models.TextField(
        blank=True,
        default="",
        help_text="Leaf response or informational message returned to user",
    )
    product = models.ForeignKey(
        Product,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="chatbot_options",
    )
    quotation = models.ForeignKey(
        Quotation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="chatbot_options",
    )
    keywords = models.TextField(
        blank=True,
        default="",
        help_text="Comma-separated keywords for natural language search matching",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["order", "title"]

    def __str__(self):
        if self.parent:
            return f"{self.parent.title} -> {self.title}"
        return f"[{self.inquiry_type.upper()}] {self.title}"

    @property
    def has_children(self):
        return self.children.filter(is_active=True).exists()


class ChatSession(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, null=True, blank=True, related_name='chat_sessions')
    session_id = models.CharField(max_length=100, blank=True, default='')
    customer_name = models.CharField(max_length=150, blank=True, default='')
    customer_phone = models.CharField(max_length=30, blank=True, default='')
    customer_email = models.CharField(max_length=150, blank=True, default='')
    app_type = models.CharField(max_length=30, default='customer')
    chatbot_mode = models.CharField(max_length=30, default='public')
    inquiry_type = models.CharField(max_length=30, blank=True, default='customer')
    lead = models.ForeignKey('leads.Lead', on_delete=models.SET_NULL, null=True, blank=True, related_name='chat_sessions')
    lead_capture_completed = models.BooleanField(default=False)
    status = models.CharField(max_length=30, default='active')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at']

    def __str__(self):
        user_str = self.user.username if self.user else (self.customer_name or self.session_id or f"Guest-{self.id}")
        return f"ChatSession {self.id}: {user_str} ({self.app_type})"


class ChatMessage(models.Model):
    session = models.ForeignKey(ChatSession, on_delete=models.CASCADE, related_name='messages')
    role = models.CharField(max_length=20)  # user, assistant, system
    content = models.TextField()
    timestamp = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['timestamp']

    def __str__(self):
        return f"{self.role}: {self.content[:30]}..."

