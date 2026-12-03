"""
Authoritative, decimal-safe centralized tax and pricing calculator for Shivnath Agency / Water Wala.
Complies with Indian GST Law (CGST Act, 2017) and Admin-configured centralized GST rules:
- Single source of truth in billing.CompanyBillingProfile (+ GSTConfigurationAuditLog).
- Decimal-safe arithmetic using Python `decimal.Decimal` and `ROUND_HALF_UP`.
- Supports GST-Exclusive (add tax once) and GST-Inclusive (extract tax without double-charging).
- Intra-state (CGST = GST/2, SGST = GST/2) vs Inter-state (IGST = GST). Never mixes CGST/SGST with IGST.
"""
from decimal import Decimal, ROUND_HALF_UP
from typing import Dict, Any, Optional


GST_STATE_CODE_MAP = {
    '22': 'chhattisgarh',
    '23': 'madhya pradesh',
    '27': 'maharashtra',
    '21': 'odisha',
    '07': 'delhi',
    '29': 'karnataka',
    '24': 'gujarat',
    '08': 'rajasthan',
    '09': 'uttar pradesh',
    '36': 'telangana',
    '19': 'west bengal',
    '33': 'tamil nadu',
    '20': 'jharkhand',
    '10': 'bihar',
    '06': 'haryana',
    '03': 'punjab',
}

CHHATTISGARH_HINTS = {
    'chhattisgarh', 'cg', 'c.g', 'c.g.', 'raipur', 'bilaspur', 'durg',
    'bhilai', 'korba', 'raigarh', 'rajnandgaon', 'jagdalpur', 'ambikapur',
    'dhamtari', 'mahasamund', 'janjgir', 'kanker', 'kabirdham', 'kawardha',
}


def to_decimal(val: Any) -> Decimal:
    if val is None or val == '':
        return Decimal('0.00')
    if isinstance(val, Decimal):
        return val
    try:
        return Decimal(str(val))
    except Exception:
        return Decimal('0.00')


def get_active_gst_config(profile: Optional[Any] = None) -> Dict[str, Any]:
    """
    Returns the single authoritative centralized GST configuration from CompanyBillingProfile.
    Always falls back cleanly to 18.00% if unconfigured in DB.
    """
    from django.utils import timezone

    if profile is None:
        from billing.models import CompanyBillingProfile
        profile = (
            CompanyBillingProfile.objects.filter(is_configured=True).first()
            or CompanyBillingProfile.objects.order_by('id').first()
        )

    today = timezone.localdate()
    if profile is None:
        return {
            'profile': None,
            'gst_rate': Decimal('18.00'),
            'configured_gst_rate': Decimal('18.00'),
            'effective_gst_rate': Decimal('18.00'),
            'cgst_rate': Decimal('9.00'),
            'sgst_rate': Decimal('9.00'),
            'igst_rate': Decimal('18.00'),
            'gst_enabled': True,
            'gst_effective_date': None,
            'is_price_inclusive_gst': True,
            'is_delivery_taxable': False,
            'round_off_enabled': False,
            'state_name': 'Chhattisgarh',
            'state_code': '22',
            'company_name': 'Shivnath Agency',
            'legal_name': 'Shivnath Agencies',
            'gstin': '22AQNPK7620D1Z3',
            'registered_address': 'Ekta Nagar, Pragati Nagar, LIC Colony, Near Mowa Thana, Raipur, Chhattisgarh',
            'phone': '+91 89669 25257',
            'email': 'support@shivnathagencies.com',
        }

    configured_rate = to_decimal(getattr(profile, 'default_gst_rate', Decimal('18.00'))).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    gst_enabled = bool(getattr(profile, 'gst_enabled', True))
    effective_date = getattr(profile, 'gst_effective_date', None)

    if not gst_enabled:
        effective_rate = Decimal('0.00')
    elif effective_date and effective_date > today:
        from billing.models import GSTConfigurationAuditLog
        prev_log = GSTConfigurationAuditLog.objects.filter(
            effective_date__isnull=True
        ).order_by('-changed_at').first() or GSTConfigurationAuditLog.objects.filter(
            effective_date__lte=today
        ).order_by('-changed_at').first()
        effective_rate = to_decimal(prev_log.new_rate if prev_log else Decimal('18.00')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    else:
        effective_rate = configured_rate

    half = (effective_rate / Decimal('2.00')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    return {
        'profile': profile,
        'gst_rate': effective_rate,
        'configured_gst_rate': configured_rate,
        'effective_gst_rate': effective_rate,
        'cgst_rate': half,
        'sgst_rate': half,
        'igst_rate': effective_rate,
        'gst_enabled': gst_enabled,
        'gst_effective_date': effective_date,
        'is_price_inclusive_gst': bool(getattr(profile, 'is_price_inclusive_gst', True)),
        'is_delivery_taxable': bool(getattr(profile, 'is_delivery_taxable', False)),
        'round_off_enabled': bool(getattr(profile, 'round_off_enabled', False)),
        'state_name': (getattr(profile, 'state_name', '') or 'Chhattisgarh').strip(),
        'state_code': (getattr(profile, 'state_code', '') or (getattr(profile, 'gstin', '')[:2] if len(getattr(profile, 'gstin', '') or '') >= 2 else '22')).strip(),
        'company_name': (getattr(profile, 'trade_name', '') or getattr(profile, 'legal_name', '') or 'Shivnath Agency').strip(),
        'legal_name': (getattr(profile, 'legal_name', '') or getattr(profile, 'trade_name', '') or 'Shivnath Agencies').strip(),
        'gstin': (getattr(profile, 'gstin', '') or '22AQNPK7620D1Z3').strip(),
        'registered_address': (getattr(profile, 'registered_address', '') or 'Ekta Nagar, Pragati Nagar, LIC Colony, Near Mowa Thana, Raipur, Chhattisgarh').strip(),
        'phone': (getattr(profile, 'phone', '') or '+91 89669 25257').strip(),
        'email': (getattr(profile, 'email', '') or 'support@shivnathagencies.com').strip(),
    }


def resolve_is_intra_state(
    company_profile: Optional[Any] = None,
    buyer_state: Optional[str] = None,
    buyer_gstin: Optional[str] = None,
    place_of_supply: Optional[str] = None,
) -> bool:
    """
    Determines Intra-State (CGST + SGST) vs Inter-State (IGST) supply cleanly from
    company profile state/GSTIN vs customer/franchise GSTIN / state / place of supply.
    """
    comp_gstin = (getattr(company_profile, 'gstin', '') or '').strip() if company_profile else ''
    comp_code = (getattr(company_profile, 'state_code', '') or (comp_gstin[:2] if len(comp_gstin) >= 2 else '22')).strip()
    comp_state = (getattr(company_profile, 'state_name', '') or GST_STATE_CODE_MAP.get(comp_code, 'Chhattisgarh')).strip().lower()

    b_gstin = (buyer_gstin or '').strip()
    if len(b_gstin) >= 2 and b_gstin[:2].isdigit() and comp_code.isdigit():
        return b_gstin[:2] == comp_code

    raw_loc = (place_of_supply or buyer_state or '').strip().lower()
    if not raw_loc:
        return True

    if raw_loc in GST_STATE_CODE_MAP:
        return GST_STATE_CODE_MAP[raw_loc] == comp_state

    if comp_state in ('chhattisgarh', 'cg'):
        if any(hint in raw_loc for hint in CHHATTISGARH_HINTS):
            return True
        for state_label in GST_STATE_CODE_MAP.values():
            if state_label != 'chhattisgarh' and state_label in raw_loc:
                return False
        if raw_loc in {'mp', 'mh', 'od', 'orissa', 'dl', 'up', 'gj', 'rj', 'ka', 'tn', 'wb', 'ts', 'jh', 'br', 'hr', 'pb'}:
            return False
        return True

    return raw_loc == comp_state or comp_state in raw_loc


def calculate_order_tax_and_totals(
    subtotal: Any,
    delivery_fee: Any = Decimal('0.00'),
    promo_discount: Any = Decimal('0.00'),
    points_discount: Any = Decimal('0.00'),
    wallet_debited: Any = Decimal('0.00'),
    is_intra_state: bool = True,
    gst_rate: Any = None,
    is_price_inclusive_gst: Optional[bool] = None,
    is_delivery_taxable: Optional[bool] = None,
    profile: Optional[Any] = None,
    billing_profile: Optional[Any] = None,
    gst_enabled: Optional[bool] = None,
    round_off_enabled: Optional[bool] = None,
) -> Dict[str, Any]:
    active_prof = profile or billing_profile
    if active_prof is not None:
        cfg = get_active_gst_config(active_prof)
        if gst_rate is None:
            gst_rate = cfg['effective_gst_rate']
        if is_price_inclusive_gst is None:
            is_price_inclusive_gst = cfg['is_price_inclusive_gst']
        if is_delivery_taxable is None:
            is_delivery_taxable = cfg['is_delivery_taxable']
        if gst_enabled is None:
            gst_enabled = cfg['gst_enabled']
        if round_off_enabled is None:
            round_off_enabled = cfg['round_off_enabled']
    else:
        if gst_rate is None or is_price_inclusive_gst is None or is_delivery_taxable is None or gst_enabled is None or round_off_enabled is None:
            cfg = get_active_gst_config()
            if gst_rate is None:
                gst_rate = cfg['effective_gst_rate']
            if is_price_inclusive_gst is None:
                is_price_inclusive_gst = cfg['is_price_inclusive_gst']
            if is_delivery_taxable is None:
                is_delivery_taxable = cfg['is_delivery_taxable']
            if gst_enabled is None:
                gst_enabled = cfg['gst_enabled']
            if round_off_enabled is None:
                round_off_enabled = cfg['round_off_enabled']

    subtotal_d = to_decimal(subtotal).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    delivery_d = to_decimal(delivery_fee).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    promo_d = to_decimal(promo_discount).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    points_d = to_decimal(points_discount).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    wallet_d = to_decimal(wallet_debited).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    rate_d = Decimal('0.00') if (gst_enabled is False) else to_decimal(gst_rate).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

    total_discount = promo_d + points_d
    net_product_val = max(Decimal('0.00'), subtotal_d - total_discount)

    if is_intra_state:
        cgst_rate = (rate_d / Decimal('2.00')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
        sgst_rate = (rate_d / Decimal('2.00')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
        igst_rate = Decimal('0.00')
    else:
        cgst_rate = Decimal('0.00')
        sgst_rate = Decimal('0.00')
        igst_rate = rate_d

    if rate_d <= Decimal('0.00'):
        taxable_base = (net_product_val + (delivery_d if is_delivery_taxable else Decimal('0.00'))).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
        cgst_amount = Decimal('0.00')
        sgst_amount = Decimal('0.00')
        igst_amount = Decimal('0.00')
        total_tax = Decimal('0.00')
        raw_grand = (net_product_val + delivery_d).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    elif is_price_inclusive_gst:
        divisor = Decimal('1.00') + (rate_d / Decimal('100.00'))

        if is_delivery_taxable:
            gross_total = (net_product_val + delivery_d).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            taxable_base = (gross_total / divisor).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            total_tax = (gross_total - taxable_base).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            raw_grand = gross_total
        else:
            taxable_base_product = (net_product_val / divisor).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            total_tax = (net_product_val - taxable_base_product).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            taxable_base = taxable_base_product
            raw_grand = (net_product_val + delivery_d).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

        if is_intra_state:
            cgst_amount = (total_tax / Decimal('2.00')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            sgst_amount = (total_tax - cgst_amount).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            igst_amount = Decimal('0.00')
        else:
            cgst_amount = Decimal('0.00')
            sgst_amount = Decimal('0.00')
            igst_amount = total_tax
    else:
        if is_delivery_taxable:
            taxable_base = (net_product_val + delivery_d).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
        else:
            taxable_base = net_product_val.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

        if is_intra_state:
            cgst_amount = ((taxable_base * cgst_rate) / Decimal('100.00')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            sgst_amount = ((taxable_base * sgst_rate) / Decimal('100.00')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            igst_amount = Decimal('0.00')
        else:
            cgst_amount = Decimal('0.00')
            sgst_amount = Decimal('0.00')
            igst_amount = ((taxable_base * igst_rate) / Decimal('100.00')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

        total_tax = cgst_amount + sgst_amount + igst_amount
        raw_grand = (net_product_val + delivery_d + total_tax).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

    if round_off_enabled:
        grand_total = raw_grand.quantize(Decimal('1'), rounding=ROUND_HALF_UP).quantize(Decimal('0.01'))
        round_off_amount = (grand_total - raw_grand).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    else:
        grand_total = raw_grand
        round_off_amount = Decimal('0.00')

    net_payable = max(Decimal('0.00'), grand_total - wallet_d)

    return {
        'subtotal': subtotal_d,
        'delivery_charges': delivery_d,
        'promotional_discount': promo_d,
        'points_discount': points_d,
        'total_discount': total_discount,
        'wallet_amount_debited': wallet_d,
        'taxable_amount': taxable_base,
        'gst_rate': rate_d,
        'cgst_rate': cgst_rate,
        'sgst_rate': sgst_rate,
        'igst_rate': igst_rate,
        'cgst_amount': cgst_amount,
        'sgst_amount': sgst_amount,
        'igst_amount': igst_amount,
        'total_tax': total_tax,
        'tax_amount': total_tax,
        'round_off_amount': round_off_amount,
        'grand_total': grand_total,
        'net_payable': net_payable,
        'is_price_inclusive_gst': bool(is_price_inclusive_gst),
        'is_delivery_taxable': bool(is_delivery_taxable),
        'is_intra_state': bool(is_intra_state),
        'gst_enabled': bool(gst_enabled),
    }
