from decimal import Decimal
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import UrgentDeliveryConfig, UrgentDeliverySlab, UrgentDeliveryConfigAuditLog
from .urgent_delivery_services import (
    calculate_urgent_delivery_fee,
    calculate_urgent_fee_for_distance,
    validate_slab_bounds,
)


def _is_admin(user):
    prof = getattr(user, 'profile', None)
    return user.is_superuser or user.is_staff or (prof and prof.role in ('super_admin', 'admin'))


def _serialize_slab(s):
    return {
        'id': s.id,
        'min_distance_km': str(s.min_distance_km),
        'max_distance_km': str(s.max_distance_km),
        'charge_amount': str(s.charge_amount),
        'is_active': s.is_active,
        'sort_order': s.sort_order,
        'description': s.description,
    }


def _serialize_config(cfg):
    return {
        'is_enabled': cfg.is_enabled,
        'pricing_method': cfg.pricing_method,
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
        'distance_method': cfg.distance_method,
        'reference_rule': cfg.reference_rule,
        'updated_at': cfg.updated_at.isoformat() if cfg.updated_at else None,
        'slabs': [_serialize_slab(s) for s in cfg.slabs.all().order_by('sort_order', 'min_distance_km', 'id')],
        'audit_logs': [
            {
                'id': a.id,
                'action': a.action,
                'details': a.details,
                'changed_by': (a.changed_by.get_full_name() or a.changed_by.username) if a.changed_by else 'System',
                'created_at': a.created_at.isoformat() if a.created_at else None,
            }
            for a in UrgentDeliveryConfigAuditLog.objects.all()[:15]
        ],
    }


class UrgentDeliveryConfigAPIView(APIView):
    """GET/PUT admin-configurable urgent delivery pricing rules & slabs."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        cfg = UrgentDeliveryConfig.get_active()
        return Response({'success': True, 'config': _serialize_config(cfg)})

    def put(self, request):
        if not _is_admin(request.user):
            return Response({'success': False, 'message': 'Admin permission required.'}, status=status.HTTP_403_FORBIDDEN)

        cfg = UrgentDeliveryConfig.get_active()
        try:
            for field in ('fixed_charge', 'base_charge', 'per_km_charge', 'min_charge', 'max_charge', 'max_urgent_radius_km', 'min_order_amount'):
                if field in request.data and request.data[field] is not None and str(request.data[field]).strip() != '':
                    val = Decimal(str(request.data[field]))
                    if val < Decimal('0.00'):
                        return Response({'success': False, 'message': f'{field} cannot be negative.'}, status=status.HTTP_400_BAD_REQUEST)
                    setattr(cfg, field, val)
        except Exception:
            return Response({'success': False, 'message': 'Invalid numeric value in configuration.'}, status=status.HTTP_400_BAD_REQUEST)

        for bfield in ('is_enabled', 'allowed_for_customers', 'allowed_for_franchises'):
            if bfield in request.data:
                setattr(cfg, bfield, bool(request.data[bfield]))

        if 'pricing_method' in request.data and request.data['pricing_method'] in ('SLAB', 'FIXED', 'BASE_PLUS_PER_KM'):
            cfg.pricing_method = request.data['pricing_method']
        if 'currency' in request.data and request.data['currency']:
            cfg.currency = str(request.data['currency']).strip()[:10]
        if 'distance_method' in request.data and request.data['distance_method']:
            cfg.distance_method = str(request.data['distance_method']).strip()[:30]
        if 'reference_rule' in request.data and request.data['reference_rule']:
            cfg.reference_rule = str(request.data['reference_rule']).strip()[:50]

        cfg.save()
        UrgentDeliveryConfigAuditLog.objects.create(
            changed_by=request.user,
            action='CONFIG_UPDATED',
            details={'is_enabled': cfg.is_enabled, 'pricing_method': cfg.pricing_method, 'max_urgent_radius_km': str(cfg.max_urgent_radius_km)},
        )
        return Response({'success': True, 'config': _serialize_config(cfg)})


class UrgentDeliverySlabListCreateAPIView(APIView):
    """GET/POST distance-based urgent delivery slabs."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        cfg = UrgentDeliveryConfig.get_active()
        return Response({'success': True, 'slabs': [_serialize_slab(s) for s in cfg.slabs.all()]})

    def post(self, request):
        if not _is_admin(request.user):
            return Response({'success': False, 'message': 'Admin permission required.'}, status=status.HTTP_403_FORBIDDEN)
        cfg = UrgentDeliveryConfig.get_active()
        try:
            min_d, max_d, chg = validate_slab_bounds(
                cfg,
                request.data.get('min_distance_km'),
                request.data.get('max_distance_km'),
                request.data.get('charge_amount'),
            )
        except Exception as e:
            return Response({'success': False, 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)

        slab = UrgentDeliverySlab.objects.create(
            config=cfg,
            min_distance_km=min_d,
            max_distance_km=max_d,
            charge_amount=chg,
            is_active=bool(request.data.get('is_active', True)),
            sort_order=int(request.data.get('sort_order') or (cfg.slabs.count() + 1)),
            description=str(request.data.get('description') or f"{min_d}–{max_d} km").strip(),
        )
        UrgentDeliveryConfigAuditLog.objects.create(
            changed_by=request.user,
            action='SLAB_CREATED',
            details=_serialize_slab(slab),
        )
        return Response({'success': True, 'slab': _serialize_slab(slab), 'slabs': [_serialize_slab(s) for s in cfg.slabs.all()]}, status=status.HTTP_201_CREATED)


class UrgentDeliverySlabDetailAPIView(APIView):
    """PUT/PATCH/DELETE a single urgent delivery slab."""
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        return self.put(request, pk)

    def put(self, request, pk):
        if not _is_admin(request.user):
            return Response({'success': False, 'message': 'Admin permission required.'}, status=status.HTTP_403_FORBIDDEN)
        slab = get_object_or_404(UrgentDeliverySlab, pk=pk)
        cfg = slab.config
        min_raw = request.data.get('min_distance_km', slab.min_distance_km)
        max_raw = request.data.get('max_distance_km', slab.max_distance_km)
        chg_raw = request.data.get('charge_amount', slab.charge_amount)
        try:
            min_d, max_d, chg = validate_slab_bounds(cfg, min_raw, max_raw, chg_raw, exclude_slab_id=slab.id)
        except Exception as e:
            return Response({'success': False, 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)

        slab.min_distance_km = min_d
        slab.max_distance_km = max_d
        slab.charge_amount = chg
        if 'is_active' in request.data:
            slab.is_active = bool(request.data['is_active'])
        if 'sort_order' in request.data:
            slab.sort_order = int(request.data['sort_order'])
        if 'description' in request.data:
            slab.description = str(request.data['description']).strip()
        slab.save()

        UrgentDeliveryConfigAuditLog.objects.create(
            changed_by=request.user,
            action='SLAB_UPDATED',
            details=_serialize_slab(slab),
        )
        return Response({'success': True, 'slab': _serialize_slab(slab), 'slabs': [_serialize_slab(s) for s in cfg.slabs.all()]})

    def delete(self, request, pk):
        if not _is_admin(request.user):
            return Response({'success': False, 'message': 'Admin permission required.'}, status=status.HTTP_403_FORBIDDEN)
        slab = get_object_or_404(UrgentDeliverySlab, pk=pk)
        cfg = slab.config
        snap = _serialize_slab(slab)
        slab.delete()
        UrgentDeliveryConfigAuditLog.objects.create(
            changed_by=request.user,
            action='SLAB_DELETED',
            details=snap,
        )
        return Response({'success': True, 'slabs': [_serialize_slab(s) for s in cfg.slabs.all()]})


class UrgentDeliveryPreviewAPIView(APIView):
    """Calculates urgent delivery fee preview before order confirmation or for admin distance testing."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        test_dist = request.data.get('test_distance_km')
        order_amount = request.data.get('order_amount')
        if test_dist is not None and str(test_dist).strip() != '':
            try:
                res = calculate_urgent_fee_for_distance(
                    test_dist,
                    user=request.user,
                    order_amount=order_amount,
                    check_role=False,
                )
                return Response({
                    'success': True,
                    'eligible': True,
                    'distance_km': float(res['distance_km']),
                    'urgent_delivery_fee': float(res['urgent_fee']),
                    'slab_label': res['slab_label'],
                    'pricing_method': res['pricing_method'],
                    'config': res['config'],
                })
            except ValueError as err:
                return Response({'success': False, 'eligible': False, 'message': str(err)}, status=status.HTTP_400_BAD_REQUEST)

        dest_lat = request.data.get('delivery_latitude') or request.data.get('latitude')
        dest_lng = request.data.get('delivery_longitude') or request.data.get('longitude')
        try:
            res = calculate_urgent_delivery_fee(request.user, dest_lat, dest_lng, order_amount=order_amount)
            return Response({
                'success': True,
                'eligible': True,
                'distance_km': float(res['distance_km']),
                'urgent_delivery_fee': float(res['urgent_fee']),
                'slab_label': res['slab_label'],
                'pricing_method': res['pricing_method'],
                'ref_latitude': res['ref_latitude'],
                'ref_longitude': res['ref_longitude'],
                'config': res['config'],
            })
        except ValueError as err:
            return Response({'success': False, 'eligible': False, 'message': str(err)}, status=status.HTTP_400_BAD_REQUEST)
