import math
from decimal import Decimal
from .models import UrgentDeliveryConfig, UrgentDeliverySlab


def haversine_km(lat1, lon1, lat2, lon2):
    """Great-circle distance between two GPS coordinates in kilometers."""
    r = 6371.0
    p1 = math.radians(float(lat1))
    p2 = math.radians(float(lat2))
    dp = math.radians(float(lat2) - float(lat1))
    dl = math.radians(float(lon2) - float(lon1))
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * (2 * math.atan2(math.sqrt(a), math.sqrt(1 - a)))


def validate_gps_coords(lat, lng, label="GPS coordinates"):
    """Validates that latitude and longitude are finite numbers within [-90,90] and [-180,180]."""
    try:
        lat_f = float(lat)
        lng_f = float(lng)
    except (TypeError, ValueError):
        raise ValueError(f"Invalid {label}: latitude and longitude must be numeric.")
    if not (math.isfinite(lat_f) and math.isfinite(lng_f)):
        raise ValueError(f"Invalid {label}: coordinates must be finite numbers.")
    if lat_f < -90.0 or lat_f > 90.0 or lng_f < -180.0 or lng_f > 180.0:
        raise ValueError(f"Invalid {label}: latitude must be in [-90, 90] and longitude in [-180, 180].")
    return Decimal(str(lat_f)), Decimal(str(lng_f))


def validate_slab_bounds(config, min_km, max_km, charge_amount, exclude_slab_id=None):
    """Validates non-negative values, min < max, and no overlapping active slabs."""
    min_d = Decimal(str(min_km))
    max_d = Decimal(str(max_km))
    chg = Decimal(str(charge_amount))
    if min_d < Decimal('0.00') or max_d <= Decimal('0.00') or chg < Decimal('0.00'):
        raise ValueError("Distance and charge values cannot be negative, and max distance must be > 0.")
    if min_d >= max_d:
        raise ValueError("Minimum distance must be strictly less than maximum distance.")

    qs = UrgentDeliverySlab.objects.filter(config=config)
    if exclude_slab_id:
        qs = qs.exclude(id=exclude_slab_id)
    for other in qs:
        # Open-closed intervals (min, max] overlap iff min_d < other.max and other.min < max_d
        if min_d < other.max_distance_km and other.min_distance_km < max_d:
            raise ValueError(
                f"Slab {min_d}–{max_d} km overlaps with existing slab {other.min_distance_km}–{other.max_distance_km} km."
            )
    return min_d, max_d, chg


def _match_slab(cfg, dist_km):
    """Finds the matching active slab for dist_km with deterministic boundary handling."""
    slabs = list(cfg.slabs.filter(is_active=True).order_by('sort_order', 'min_distance_km', 'id'))
    for idx, slab in enumerate(slabs):
        if slab.min_distance_km == Decimal('0.00'):
            if slab.min_distance_km <= dist_km <= slab.max_distance_km:
                return slab
        else:
            if slab.min_distance_km < dist_km <= slab.max_distance_km:
                return slab
    return None


def calculate_urgent_fee_for_distance(distance_km, *, user=None, order_amount=None, check_role=True):
    """
    Core backend authority for urgent delivery eligibility and pricing for a given distance_km.
    """
    cfg = UrgentDeliveryConfig.get_active()
    if not cfg.is_enabled:
        raise ValueError("Urgent delivery is currently disabled by administrator.")

    if check_role and user is not None:
        prof = getattr(user, 'profile', None)
        role = getattr(prof, 'role', '') if prof else ''
        is_franchise = role == 'franchise' or bool(getattr(user, 'franchise_profile', None))
        is_admin = user.is_superuser or user.is_staff or role in ('admin', 'super_admin')
        if not is_admin:
            if is_franchise and not cfg.allowed_for_franchises:
                raise ValueError("Urgent delivery is not enabled for franchise orders.")
            if not is_franchise and not cfg.allowed_for_customers:
                raise ValueError("Urgent delivery is not enabled for customer orders.")

    if order_amount is not None and cfg.min_order_amount > Decimal('0.00'):
        amt_dec = Decimal(str(order_amount))
        if amt_dec < cfg.min_order_amount:
            raise ValueError(
                f"Minimum order amount of ₹{cfg.min_order_amount} is required for urgent delivery."
            )

    dist_km = Decimal(str(round(float(distance_km), 2)))
    if dist_km < Decimal('0.00'):
        raise ValueError("Distance cannot be negative.")

    if dist_km > cfg.max_urgent_radius_km:
        raise ValueError(
            f"Urgent delivery is available within {cfg.max_urgent_radius_km} km of your registered location (calculated {dist_km} km)."
        )

    method = (cfg.pricing_method or 'SLAB').upper()
    slab_label = ''
    slab_id = None

    if method == 'FIXED':
        fee = Decimal(str(cfg.fixed_charge)).quantize(Decimal('0.01'))
        slab_label = f"Fixed Urgent Fee (0–{cfg.max_urgent_radius_km} km)"
    elif method == 'SLAB':
        slab = _match_slab(cfg, dist_km)
        if not slab:
            raise ValueError(
                f"No active urgent delivery pricing slab covers {dist_km} km. Please contact support."
            )
        fee = Decimal(str(slab.charge_amount)).quantize(Decimal('0.01'))
        slab_id = slab.id
        slab_label = slab.description or f"{slab.min_distance_km}–{slab.max_distance_km} km"
    else:
        raw_fee = cfg.base_charge + (dist_km * cfg.per_km_charge)
        fee = min(cfg.max_charge, max(cfg.min_charge, raw_fee)).quantize(Decimal('0.01'))
        slab_label = f"Base ₹{cfg.base_charge} + ₹{cfg.per_km_charge}/km"

    return {
        'eligible': True,
        'distance_km': dist_km,
        'urgent_fee': fee,
        'pricing_method': method,
        'slab_id': slab_id,
        'slab_label': slab_label,
        'currency': cfg.currency,
        'config': {
            'is_enabled': cfg.is_enabled,
            'pricing_method': method,
            'fixed_charge': str(cfg.fixed_charge),
            'base_charge': str(cfg.base_charge),
            'per_km_charge': str(cfg.per_km_charge),
            'min_charge': str(cfg.min_charge),
            'max_charge': str(cfg.max_charge),
            'max_urgent_radius_km': str(cfg.max_urgent_radius_km),
            'min_order_amount': str(cfg.min_order_amount),
            'currency': cfg.currency,
            'allowed_for_customers': cfg.allowed_for_customers,
            'allowed_for_franchises': cfg.allowed_for_franchises,
        },
    }


def calculate_urgent_delivery_fee(user, dest_latitude=None, dest_longitude=None, order_amount=None):
    """
    Calculates urgent delivery fee using the customer's registered delivery GPS
    as the reference point, bounded by UrgentDeliveryConfig rules.
    """
    cfg = UrgentDeliveryConfig.get_active()
    if not cfg.is_enabled:
        raise ValueError("Urgent delivery is currently disabled by administrator.")

    prof = getattr(user, 'profile', None)
    ref_lat = getattr(prof, 'registered_latitude', None) if prof else None
    ref_lng = getattr(prof, 'registered_longitude', None) if prof else None

    if ref_lat is None or ref_lng is None:
        if dest_latitude is not None and dest_longitude is not None:
            ref_lat, ref_lng = dest_latitude, dest_longitude
        else:
            # Website / text-address checkout without GPS coordinates: apply base urgent fee without blocking
            base_fee = Decimal(str(getattr(cfg, 'base_fee', None) or getattr(cfg, 'surcharge', None) or 0))
            return {
                'urgent_fee': base_fee.quantize(Decimal('0.01')),
                'surcharge': base_fee.quantize(Decimal('0.01')),
                'slab_label': 'Priority Delivery (Text Address)',
                'rule_id': None,
                'distance_km': 0.0,
            }

    ref_lat_d, ref_lng_d = validate_gps_coords(ref_lat, ref_lng, "registered GPS location")

    if dest_latitude is not None or dest_longitude is not None:
        if dest_latitude is None or dest_longitude is None:
            raise ValueError("Both delivery_latitude and delivery_longitude must be provided together.")
        d_lat_d, d_lng_d = validate_gps_coords(dest_latitude, dest_longitude, "delivery GPS location")
    else:
        d_lat_d, d_lng_d = ref_lat_d, ref_lng_d

    dist_km = round(haversine_km(ref_lat_d, ref_lng_d, d_lat_d, d_lng_d), 2)
    res = calculate_urgent_fee_for_distance(dist_km, user=user, order_amount=order_amount, check_role=True)
    res['ref_latitude'] = str(ref_lat_d)
    res['ref_longitude'] = str(ref_lng_d)
    return res
