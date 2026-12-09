from decimal import Decimal
from django.shortcuts import get_object_or_404
from django.db import transaction
from django.db.models import Q, F, Sum, DecimalField, ExpressionWrapper
from django.utils import timezone
import logging

logger = logging.getLogger(__name__)

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAdminRole, IsProductMasterAdmin, IsStockManagerOrAdmin

from .models import InventoryItem, StockRequest
from .serializers import InventoryItemSerializer, StockRequestSerializer


# =========================================================
# INVENTORY ITEM LIST + CREATE
# =========================================================

class InventoryItemListCreateView(APIView):

    permission_classes = [IsStockManagerOrAdmin]

    def get(self, request):

        items = InventoryItem.objects.all()

        search = request.query_params.get(
            'search', ''
        ).strip()

        if search:
            items = items.filter(
                Q(name__icontains=search)
                | Q(sku__icontains=search)
                | Q(supplier__icontains=search)
            )

        item_type = request.query_params.get(
            'type', ''
        ).strip()

        if item_type:
            items = items.filter(
                item_type=item_type
            )

        serializer = InventoryItemSerializer(
            items, many=True
        )

        return Response(
            {
                'success': True,
                'count': items.count(),
                'items': serializer.data,
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request):

        serializer = InventoryItemSerializer(
            data=request.data
        )

        if not serializer.is_valid():
            return Response(
                {
                    'success': False,
                    'errors': serializer.errors,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        item = serializer.save(
            created_by=request.user
        )

        return Response(
            {
                'success': True,
                'message': 'Inventory item added successfully.',
                'item': InventoryItemSerializer(item).data,
            },
            status=status.HTTP_201_CREATED,
        )


# =========================================================
# INVENTORY ITEM DETAIL + UPDATE + DELETE
# =========================================================

class InventoryItemDetailView(APIView):

    permission_classes = [IsStockManagerOrAdmin]

    def get(self, request, pk):
        item = get_object_or_404(InventoryItem, pk=pk)

        return Response(
            {
                'success': True,
                'item': InventoryItemSerializer(item).data,
            }
        )

    def put(self, request, pk):
        return self._update(request, pk, partial=False)

    def patch(self, request, pk):
        return self._update(request, pk, partial=True)

    def _update(self, request, pk, partial):

        item = get_object_or_404(InventoryItem, pk=pk)

        serializer = InventoryItemSerializer(
            item,
            data=request.data,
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

        updated_item = serializer.save()

        return Response(
            {
                'success': True,
                'message': 'Inventory item updated successfully.',
                'item': InventoryItemSerializer(updated_item).data,
            }
        )

    def delete(self, request, pk):
        item = get_object_or_404(InventoryItem, pk=pk)
        name = item.name
        item.delete()

        return Response(
            {
                'success': True,
                'message': f'{name} deleted successfully.',
            }
        )


# =========================================================
# STOCK REQUEST LIST + CREATE
# =========================================================

class StockRequestListCreateView(APIView):

    permission_classes = [IsStockManagerOrAdmin]

    def get(self, request):

        requests_qs = (
            StockRequest.objects
            .select_related('item', 'requested_by')
            .all()
        )

        req_status = request.query_params.get(
            'status', ''
        ).strip()

        if req_status:
            requests_qs = requests_qs.filter(
                status=req_status
            )

        serializer = StockRequestSerializer(
            requests_qs, many=True
        )

        return Response(
            {
                'success': True,
                'count': requests_qs.count(),
                'requests': serializer.data,
            }
        )

    def post(self, request):

        serializer = StockRequestSerializer(
            data=request.data
        )

        if not serializer.is_valid():
            return Response(
                {
                    'success': False,
                    'errors': serializer.errors,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        item = serializer.validated_data['item']
        request_type = serializer.validated_data['request_type']
        quantity = serializer.validated_data['quantity']

        if request_type == 'stock_out' and quantity > item.stock:
            return Response(
                {
                    'success': False,
                    'message': 'Stock out quantity is greater than available stock.',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        stock_request = serializer.save(
            requested_by=request.user
        )

        # If created by admin/staff or auto_approve requested, apply stock immediately
        auto_apply = request.data.get('auto_approve', True)
        if auto_apply or request.user.is_superuser or getattr(getattr(request.user, 'profile', None), 'role', '') == 'admin':
            if request_type == 'stock_in':
                item.stock = F('stock') + quantity
            else:
                item.stock = F('stock') - quantity

            item.save()
            item.refresh_from_db()

            stock_request.status = 'approved'
            stock_request.approved_by = request.user
            stock_request.approved_at = timezone.now()
            stock_request.save()

            # Sync matching Product if exists
            try:
                from products.models import Product
                if item.sku:
                    Product.objects.filter(sku__iexact=item.sku).update(stock=item.stock)
                else:
                    Product.objects.filter(name__iexact=item.name).update(stock=item.stock)
            except Exception:
                pass

        return Response(
            {
                'success': True,
                'message': 'Stock entry recorded and inventory updated successfully.',
                'request': StockRequestSerializer(stock_request).data,
                'item': InventoryItemSerializer(item).data,
            },
            status=status.HTTP_201_CREATED,
        )


# =========================================================
# STOCK REQUEST APPROVE
# =========================================================

class StockRequestApproveView(APIView):

    permission_classes = [IsStockManagerOrAdmin]

    def patch(self, request, pk):

        stock_request = get_object_or_404(StockRequest, pk=pk)

        if stock_request.status != 'pending':
            return Response(
                {
                    'success': False,
                    'message': 'This request has already been processed.',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        item = stock_request.item

        if (
            stock_request.request_type == 'stock_out'
            and stock_request.quantity > item.stock
        ):
            return Response(
                {
                    'success': False,
                    'message': 'Available stock is insufficient for this request.',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if stock_request.request_type == 'stock_in':
            item.stock = F('stock') + stock_request.quantity
        else:
            item.stock = F('stock') - stock_request.quantity

        item.save()
        item.refresh_from_db()

        stock_request.status = 'approved'
        stock_request.approved_by = request.user
        stock_request.approved_at = timezone.now()
        stock_request.save()

        # Sync matching Product if exists
        try:
            from products.models import Product
            if item.sku:
                Product.objects.filter(sku__iexact=item.sku).update(stock=item.stock)
            else:
                Product.objects.filter(name__iexact=item.name).update(stock=item.stock)
        except Exception:
            pass

        # If requested by a franchise user, deliver directly to FranchiseRawMaterial
        if stock_request.request_type == 'stock_out':
            req_user = stock_request.requested_by
            if req_user and hasattr(req_user, 'franchise_profile'):
                fp = req_user.franchise_profile
                from .models import FranchiseRawMaterial, FranchiseInventoryTransaction
                frm, _ = FranchiseRawMaterial.objects.get_or_create(
                    franchise=fp,
                    item=item,
                    defaults={'unit': item.unit, 'current_stock': 0}
                )
                frm.current_stock += stock_request.quantity
                frm.save()
                FranchiseInventoryTransaction.objects.create(
                    franchise=fp,
                    item=item,
                    transaction_type='stock_in_transfer',
                    quantity=stock_request.quantity,
                    reference_id=stock_request.id,
                    notes=f"Approved raw material transfer from central inventory: {item.name}",
                    created_by=request.user,
                )

        return Response(
            {
                'success': True,
                'message': 'Stock request approved successfully.',
                'request': StockRequestSerializer(stock_request).data,
                'item': InventoryItemSerializer(item).data,
            }
        )


# =========================================================
# STOCK REQUEST REJECT
# =========================================================

class StockRequestRejectView(APIView):

    permission_classes = [IsStockManagerOrAdmin]

    def patch(self, request, pk):

        stock_request = get_object_or_404(StockRequest, pk=pk)

        if stock_request.status != 'pending':
            return Response(
                {
                    'success': False,
                    'message': 'This request has already been processed.',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        reason = request.data.get(
            'rejection_reason', ''
        ).strip()

        if not reason:
            return Response(
                {
                    'success': False,
                    'message': 'Rejection reason is required.',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        stock_request.status = 'rejected'
        stock_request.rejection_reason = reason
        stock_request.approved_by = request.user
        stock_request.approved_at = timezone.now()
        stock_request.save()

        return Response(
            {
                'success': True,
                'message': 'Stock request rejected.',
                'request': StockRequestSerializer(stock_request).data,
            }
        )


# =========================================================
# INVENTORY STATS
# =========================================================

class InventoryStatsView(APIView):

    permission_classes = [IsStockManagerOrAdmin]

    def get(self, request):

        items = InventoryItem.objects.all()

        total_items = items.count()

        low_stock = items.filter(
            stock__lte=F('min_stock')
        ).count()

        pending_approvals = StockRequest.objects.filter(
            status='pending'
        ).count()

        value_expr = ExpressionWrapper(
            F('stock') * F('purchase_rate'),
            output_field=DecimalField(
                max_digits=14, decimal_places=2
            ),
        )

        stock_value = items.aggregate(
            total=Sum(value_expr)
        )['total'] or 0

        return Response(
            {
                'success': True,
                'stats': {
                    'total_items': total_items,
                    'low_stock': low_stock,
                    'pending_approvals': pending_approvals,
                    'stock_value': float(stock_value),
                },
            }
        )


# =========================================================
# FRANCHISE INVENTORY VIEWS
# =========================================================

class FranchiseRawMaterialListView(APIView):
    """
    GET  /api/inventory/franchise/raw-materials/
    List raw material stocks for the authenticated franchise.
    """
    from accounts.permissions import IsApprovedFranchise

    def get_permissions(self):
        from accounts.permissions import IsApprovedFranchise
        return [IsApprovedFranchise()]

    def get(self, request):
        fp = getattr(request.user, 'franchise_profile', None)
        if not fp:
            return Response({'success': False, 'message': 'No franchise profile found.'}, status=403)

        from .models import FranchiseRawMaterial
        stocks = FranchiseRawMaterial.objects.filter(franchise=fp).select_related('item')
        data = [
            {
                'id': s.id,
                'item': s.item.id,
                'item_name': s.item.name,
                'current_stock': s.current_stock,
                'unit': s.unit,
                'min_alert_level': s.min_alert_level,
                'last_updated': s.last_updated.isoformat(),
            }
            for s in stocks
        ]
        return Response({'success': True, 'data': data})


class FranchiseProductionLogView(APIView):
    """
    GET  /api/inventory/franchise/production-logs/
    POST /api/inventory/franchise/production-logs/
    """

    def get_permissions(self):
        from accounts.permissions import IsApprovedFranchise
        return [IsApprovedFranchise()]

    def get(self, request):
        fp = getattr(request.user, 'franchise_profile', None)
        if not fp:
            return Response({'success': False, 'message': 'No franchise profile found.'}, status=403)

        from .models import LocalProductionLog
        logs = LocalProductionLog.objects.filter(franchise=fp).order_by('-created_at')[:50]
        data = [
            {
                'id': l.id,
                'product_name': l.product_name,
                'quantity_produced': l.quantity_produced,
                'production_date': l.production_date.isoformat(),
                'notes': l.notes,
            }
            for l in logs
        ]
        return Response({'success': True, 'data': data})

    def post(self, request):
        fp = getattr(request.user, 'franchise_profile', None)
        if not fp:
            return Response({'success': False, 'message': 'No franchise profile found.'}, status=403)

        from .models import LocalProductionLog
        product_name = request.data.get('product_name', '').strip()
        quantity_produced = request.data.get('quantity_produced', 0)
        notes = request.data.get('notes', '').strip()

        if not product_name:
            return Response({'success': False, 'message': 'Product name is required.'}, status=400)
        try:
            quantity_produced = int(quantity_produced)
            if quantity_produced <= 0:
                raise ValueError()
        except (ValueError, TypeError):
            return Response({'success': False, 'message': 'Quantity must be a positive integer.'}, status=400)

        raw_material_id = request.data.get('raw_material_id')
        try:
            raw_material_qty = int(request.data.get('raw_material_qty') or 0)
        except (ValueError, TypeError):
            raw_material_qty = 0

        raw_materials_used = {}
        from .models import FranchiseRawMaterial, FranchiseInventoryTransaction

        log = LocalProductionLog.objects.create(
            franchise=fp,
            product_name=product_name,
            quantity_produced=quantity_produced,
            raw_materials_used=raw_materials_used,
            notes=notes,
            logged_by=request.user,
        )

        if raw_material_id and raw_material_qty > 0:
            frm = FranchiseRawMaterial.objects.filter(franchise=fp, id=raw_material_id).first()
            if frm:
                raw_materials_used[str(frm.item_id)] = raw_material_qty
                log.raw_materials_used = raw_materials_used
                log.save(update_fields=['raw_materials_used'])
                if frm.current_stock >= raw_material_qty:
                    frm.current_stock -= raw_material_qty
                else:
                    frm.current_stock = 0
                frm.save()
                FranchiseInventoryTransaction.objects.create(
                    franchise=fp,
                    item=frm.item,
                    transaction_type='stock_out_damage',
                    quantity=-raw_material_qty,
                    reference_id=log.id,
                    notes=f"Consumed in production of {product_name} x{quantity_produced}",
                    created_by=request.user,
                )

        # Sync matching Product stock if exists
        try:
            from products.models import Product
            Product.objects.filter(name__iexact=product_name).update(stock=F('stock') + quantity_produced)
        except Exception:
            pass

        # Create production transaction record
        FranchiseInventoryTransaction.objects.create(
            franchise=fp,
            transaction_type='stock_in_production',
            quantity=quantity_produced,
            reference_id=log.id,
            notes=f'Production batch: {product_name} x{quantity_produced}',
            created_by=request.user,
        )

        return Response({
            'success': True,
            'message': 'Production batch logged and inventory updated.',
            'id': log.id,
        }, status=201)


class FranchiseInventoryTransactionListView(APIView):
    """
    GET /api/inventory/franchise/transactions/
    """

    def get_permissions(self):
        from accounts.permissions import IsApprovedFranchise
        return [IsApprovedFranchise()]

    def get(self, request):
        fp = getattr(request.user, 'franchise_profile', None)
        if not fp:
            return Response({'success': False, 'message': 'No franchise profile found.'}, status=403)

        from .models import FranchiseInventoryTransaction
        txns = FranchiseInventoryTransaction.objects.filter(franchise=fp).select_related('item').order_by('-created_at')[:100]
        data = [
            {
                'id': t.id,
                'item_name': t.item.name if t.item else '',
                'transaction_type': t.transaction_type,
                'quantity': t.quantity,
                'notes': t.notes,
                'created_at': t.created_at.isoformat(),
            }
            for t in txns
        ]
        return Response({'success': True, 'data': data})


# =====================================================================
# AUTHORITATIVE ENTERPRISE ERP VIEWS
# =====================================================================

from rest_framework import generics, permissions, views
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
from .serializers import (
    RawMaterialSerializer,
    ProductionBatchSerializer,
    ProductionBatchComponentCostSerializer,
    ProductionBatchPriceAuditLogSerializer,
    DealerStockBatchSerializer,
    DealerStockRequestSerializer,
    DealerStockRequestAllocationSerializer,
    DealerStockRequestStatusHistorySerializer,
    InventoryTransactionLedgerSerializer,
    ExpenseSerializer,
    DailyBusinessReportSerializer,
)
from .services import (
    create_production_batch_atomic,
    apply_custom_batch_pricing_atomic,
    record_batch_collection_atomic,
    allocate_and_dispatch_stock_request_atomic,
    receive_stock_request_atomic,
    get_dealer_stock_request_fulfillment_details,
    fulfill_dealer_stock_request_atomic,
    fulfill_all_pending_dealer_stock_requests,
    update_dealer_stock_request_status_atomic,
)


class RawMaterialListCreateAPIView(generics.ListCreateAPIView):
    queryset = RawMaterial.objects.all()
    serializer_class = RawMaterialSerializer

    def get_permissions(self):
        if self.request.method in ['GET', 'HEAD', 'OPTIONS']:
            return [permissions.IsAuthenticated()]
        return [IsStockManagerOrAdmin()]

    def get_queryset(self):
        qs = super().get_queryset()
        category = self.request.query_params.get('category')
        if category:
            qs = qs.filter(category=category)
        return qs


class RawMaterialDetailAPIView(generics.RetrieveUpdateDestroyAPIView):
    queryset = RawMaterial.objects.all()
    serializer_class = RawMaterialSerializer

    def get_permissions(self):
        if self.request.method in ['GET', 'HEAD', 'OPTIONS']:
            return [permissions.IsAuthenticated()]
        return [IsStockManagerOrAdmin()]


class ProductionBatchListCreateAPIView(views.APIView):
    def get_permissions(self):
        if self.request.method in ['GET', 'HEAD', 'OPTIONS']:
            return [permissions.IsAuthenticated()]
        return [IsStockManagerOrAdmin()]

    def get(self, request):
        batches = ProductionBatch.objects.select_related(
            'product', 'linked_order'
        ).prefetch_related(
            'dealer_request_allocations',
            'component_costs__raw_material',
            'price_audit_logs__changed_by',
        ).all()
        product_id = request.query_params.get('product_id')
        if product_id:
            batches = batches.filter(product_id=product_id)
        order_id = request.query_params.get('order_id')
        if order_id:
            batches = batches.filter(linked_order_id=order_id)
        serializer = ProductionBatchSerializer(batches, many=True, context={'request': request})
        return Response(serializer.data)

    def post(self, request):
        product_id = request.data.get('product') or request.data.get('product_id')
        qty = (
            request.data.get('quantity_produced_units')
            or request.data.get('quantity')
            or request.data.get('quantity_manufactured')
            or request.data.get('units_manufactured')
        )
        mfg_date = request.data.get('manufacture_date')
        exp_date = request.data.get('expiry_date')
        batch_number = request.data.get('batch_number')
        shelf_life_days = request.data.get('shelf_life_days')
        client_name = request.data.get('client_name')
        linked_order = request.data.get('linked_order') or request.data.get('order_id')
        label_requirement = request.data.get('label_requirement')
        printing_requirement = request.data.get('printing_requirement')
        branding_requirement = request.data.get('branding_requirement')
        component_costs = request.data.get('component_costs') or request.data.get('components')

        if not product_id or not qty:
            return Response({'error': 'Product and quantity_produced_units are required.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            batch = create_production_batch_atomic(
                product_id=product_id,
                quantity_produced_units=int(qty),
                manufacture_date=mfg_date,
                expiry_date=exp_date,
                batch_number=batch_number,
                shelf_life_days=int(shelf_life_days) if shelf_life_days not in (None, '') and str(shelf_life_days).strip().isdigit() else None,
                client_name=client_name,
                linked_order=linked_order,
                label_requirement=label_requirement,
                printing_requirement=printing_requirement,
                branding_requirement=branding_requirement,
                component_costs=component_costs,
                custom_pricing=request.data,
                actor=request.user
            )
            batch.refresh_from_db()
            data = ProductionBatchSerializer(batch, context={'request': request}).data
            return Response({'success': True, 'message': 'Production batch created successfully.', 'data': data, **data}, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({'success': False, 'message': str(e), 'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class ProductionBatchCustomPricingAPIView(views.APIView):
    """
    GET / PATCH / POST /api/inventory/production-batches/<pk>/custom-pricing/
    Inspects or updates component-wise pricing, charges, margin, GST, and received payment
    on a specific production batch without modifying global Product or RawMaterial catalog prices.
    """
    permission_classes = [IsAdminRole]

    def get(self, request, pk):
        batch = get_object_or_404(
            ProductionBatch.objects.prefetch_related('component_costs__raw_material', 'price_audit_logs__changed_by'),
            pk=pk,
        )
        return Response({'success': True, 'batch': ProductionBatchSerializer(batch, context={'request': request}).data})

    def patch(self, request, pk):
        batch = get_object_or_404(ProductionBatch, pk=pk)
        try:
            updated = apply_custom_batch_pricing_atomic(batch, request.data, actor=request.user, is_initial=False)
            updated.refresh_from_db()
            data = ProductionBatchSerializer(updated, context={'request': request}).data
            return Response({
                'success': True,
                'message': f'Custom costing updated for batch {updated.batch_number}.',
                'batch': data,
                'data': data,
            })
        except Exception as e:
            return Response({'success': False, 'error': str(e), 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    def post(self, request, pk):
        return self.patch(request, pk)


class ProductionBatchCollectionAPIView(views.APIView):
    """
    Handles customer / dealer collection or dispatch from a central company ProductionBatch.
    Example: Customer Digital Marketing Wala ordered 5,000, batch manufactured 5,000,
    customer collects 2,000 units. The remaining 3,000 units STAY as pending company stock.
    """
    def get_permissions(self):
        return [IsStockManagerOrAdmin()]

    def post(self, request, pk):
        peti_qty = request.data.get('peti_collected') or request.data.get('peti_quantity')
        qty = request.data.get('quantity_collected') or request.data.get('quantity')
        if peti_qty not in (None, ''):
            batch_obj = ProductionBatch.objects.filter(pk=pk).first()
            upb = max(1, int(getattr(batch_obj, 'units_per_box', 24) or 24))
            qty = int(peti_qty) * upb
        if not qty:
            return Response({'error': 'quantity_collected or peti_collected is required.'}, status=status.HTTP_400_BAD_REQUEST)

        client_name = request.data.get('client_name')
        notes = request.data.get('notes')
        payment_status = request.data.get('payment_status')
        payment_method = request.data.get('payment_method', 'CASH')
        reference_number = request.data.get('reference_number', '')
        amount_due = request.data.get('amount_due')
        amount_paid = request.data.get('amount_paid')
        delivery_status = request.data.get('delivery_status') or request.data.get('order_status')

        try:
            res = record_batch_collection_atomic(
                batch_id=pk,
                quantity_collected=int(qty),
                client_name=client_name,
                notes=notes,
                actor=request.user,
                payment_status=payment_status,
                payment_method=payment_method,
                reference_number=reference_number,
                amount_due=amount_due,
                amount_paid=amount_paid,
                delivery_status=delivery_status,
            )
            return Response({
                'success': True,
                'message': (
                    f"Successfully collected {res['quantity_collected']} units. "
                    f"Remaining company pending stock: {res['quantity_remaining_company']} units."
                ),
                'batch': ProductionBatchSerializer(res['batch']).data,
                'summary': {
                    'produced': res['quantity_produced'],
                    'collected': res['quantity_dispatched'],
                    'pending_company_stock': res['quantity_remaining_company'],
                    'order_status': res['order_status'],
                    'billing': res.get('billing'),
                },
                'billing': res.get('billing'),
            }, status=status.HTTP_200_OK)
        except Exception as e:
            msg = str(e)
            if hasattr(e, 'messages') and e.messages:
                msg = e.messages[0]
            elif hasattr(e, 'message') and e.message:
                msg = e.message
            if msg.startswith("['") and msg.endswith("']"):
                msg = msg[2:-2]
            return Response({'error': msg, 'message': msg}, status=status.HTTP_400_BAD_REQUEST)


class ProductionBatchAdjustmentAPIView(views.APIView):
    def get_permissions(self):
        return [IsStockManagerOrAdmin()]

    def post(self, request, pk):
        adj_type = request.data.get('adjustment_type') or request.data.get('type')
        qty = request.data.get('quantity')
        reason = request.data.get('reason')

        if not adj_type or not qty or not reason:
            return Response(
                {'error': 'adjustment_type, quantity, and reason are required.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        try:
            from .services import adjust_production_batch_atomic
            batch = adjust_production_batch_atomic(
                batch_id=pk,
                adjustment_type=adj_type,
                quantity=int(qty),
                reason=reason,
                actor=request.user
            )
            return Response({
                'success': True,
                'message': f"Batch {batch.batch_number} adjusted successfully ({adj_type}: {qty} units).",
                'batch': ProductionBatchSerializer(batch, context={'request': request}).data,
            }, status=status.HTTP_200_OK)
        except Exception as e:
            msg = str(e)
            if hasattr(e, 'messages') and e.messages:
                msg = e.messages[0]
            elif hasattr(e, 'message') and e.message:
                msg = e.message
            if msg.startswith("['") and msg.endswith("']"):
                msg = msg[2:-2]
            return Response({'error': msg, 'message': msg}, status=status.HTTP_400_BAD_REQUEST)


class ProductionBatchHistoryAPIView(views.APIView):
    def get_permissions(self):
        return [permissions.IsAuthenticated()]

    def get(self, request, pk):
        batch = get_object_or_404(ProductionBatch, pk=pk)
        ledger_entries = InventoryTransactionLedger.objects.filter(
            production_batch=batch
        ).select_related('actor', 'product', 'dealer').order_by('-timestamp')

        history = []
        for entry in ledger_entries:
            history.append({
                'id': str(entry.transaction_id),
                'timestamp': entry.timestamp.isoformat(),
                'transaction_type': entry.transaction_type,
                'quantity': float(entry.quantity),
                'balance_after': float(entry.balance_after),
                'reference_type': entry.reference_type,
                'reference_id': entry.reference_id,
                'actor_name': entry.actor.get_full_name() or entry.actor.username if entry.actor else 'System',
                'notes': entry.notes,
            })

        return Response({
            'success': True,
            'batch_number': batch.batch_number,
            'history': history,
            'count': len(history),
        }, status=status.HTTP_200_OK)


class DealerStockBatchListAPIView(generics.ListAPIView):
    serializer_class = DealerStockBatchSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        qs = DealerStockBatch.objects.select_related('product', 'dealer').all()

        dealer = getattr(user, 'franchise_profile', None)
        if dealer:
            qs = qs.filter(dealer=dealer)
        else:
            dealer_id = self.request.query_params.get('dealer_id')
            if dealer_id:
                qs = qs.filter(dealer_id=dealer_id)

        product_id = self.request.query_params.get('product_id')
        if product_id:
            qs = qs.filter(product_id=product_id)

        return qs


class DealerStockRequestListCreateAPIView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        qs = DealerStockRequest.objects.select_related(
            'product', 'dealer', 'invoice'
        ).prefetch_related(
            'allocations__production_batch',
            'status_history__changed_by',
        ).all()

        dealer = getattr(user, 'franchise_profile', None)
        if dealer:
            qs = qs.filter(dealer=dealer)
        else:
            dealer_id = request.query_params.get('dealer_id')
            if dealer_id:
                qs = qs.filter(dealer_id=dealer_id)

        status_param = request.query_params.get('status')
        if status_param:
            qs = qs.filter(status=status_param)

        qs = qs.order_by('-created_at')

        serializer = DealerStockRequestSerializer(qs, many=True)
        return Response(serializer.data)

    def post(self, request):
        user = request.user
        dealer = getattr(user, 'franchise_profile', None)
        if not dealer and 'dealer_id' in request.data:
            from accounts.models import FranchiseProfile
            dealer = get_object_or_404(FranchiseProfile, id=request.data['dealer_id'])

        if not dealer:
            return Response({'success': False, 'error': 'No dealer profile associated.', 'message': 'No dealer profile associated.'}, status=status.HTTP_400_BAD_REQUEST)

        notes = request.data.get('dealer_notes') or request.data.get('notes', '')
        raw_items = request.data.get('items')

        from products.models import Product

        # Helper for robust active product resolution for the 5 official SKUs
        def _resolve_stock_product(p_id, p_sku):
            canonical_skus = {
                'SHV-200': ['SHV-200', 'SKU-BOT-200', 'BOT-200', '200ML', 'SHV-200ML', '200'],
                'SHV-250': ['SHV-250', 'SKU-BOT-250', 'BOT-250', '250ML', 'SHV-250ML', '250'],
                'SHV-500': ['SHV-500', 'SKU-BOT-500', 'BOT-500', '500ML', 'SHV-500ML', '500'],
                'SHV-1L': ['SHV-1L', 'SKU-BOT-1000', 'BOT-1000', '1000ML', 'SHV-1000', 'SHV-1000ML', '1L', '1 LITRE', '1000'],
                'SHV-20L': ['SHV-20L', 'SKU-JAR-20L', 'JAR-20L', '20000ML', 'DEV-JAR-20L', 'STOCK-JAR-20L', '20L', '20 LITRE', '20000'],
            }

            # 1. Determine canonical SKU if p_sku is provided
            target_canonical = None
            if p_sku:
                sku_clean = str(p_sku).strip().upper()
                for canon, aliases in canonical_skus.items():
                    if sku_clean == canon or sku_clean in aliases:
                        target_canonical = canon
                        break

            # 2. If target_canonical is found, find the ACTIVE product with this exact SKU first!
            if target_canonical:
                active_prod = Product.objects.filter(sku__iexact=target_canonical, status='Active').first()
                if active_prod:
                    return active_prod

            # 3. If p_id is provided, verify it is Active and matches canonical family
            if p_id:
                try:
                    prod_by_id = Product.objects.filter(id=p_id, status='Active').first()
                    if prod_by_id:
                        if not target_canonical or prod_by_id.sku.upper() in canonical_skus.get(target_canonical, []):
                            return prod_by_id
                except (ValueError, TypeError):
                    pass

            # 4. Search by exact SKU (case-insensitive) active
            if p_sku:
                sku_clean = str(p_sku).strip()
                prod = Product.objects.filter(sku__iexact=sku_clean, status='Active').first()
                if prod:
                    return prod

            # 5. Search by aliases active
            if target_canonical:
                for alias in canonical_skus[target_canonical]:
                    prod = Product.objects.filter(sku__iexact=alias, status='Active').first()
                    if prod:
                        return prod

            # 6. Fallback volume lookup active
            if target_canonical == 'SHV-200' or (p_sku and '200' in str(p_sku).lower() and '2000' not in str(p_sku).lower()):
                return Product.objects.filter(volume_ml=200, status='Active').first()
            elif target_canonical == 'SHV-250' or (p_sku and '250' in str(p_sku).lower()):
                return Product.objects.filter(volume_ml=250, status='Active').first()
            elif target_canonical == 'SHV-500' or (p_sku and '500' in str(p_sku).lower()):
                return Product.objects.filter(volume_ml=500, status='Active').first()
            elif target_canonical == 'SHV-1L' or (p_sku and ('1000' in str(p_sku).lower() or '1l' in str(p_sku).lower())):
                return Product.objects.filter(volume_ml=1000, status='Active').first()
            elif target_canonical == 'SHV-20L' or (p_sku and ('20000' in str(p_sku).lower() or '20l' in str(p_sku).lower())):
                return Product.objects.filter(volume_ml=20000, status='Active').first()

            return None

        def _generate_stock_request_number():
            prefix = f"SR-{timezone.now().strftime('%Y%m')}"
            base_count = DealerStockRequest.objects.count() + 1
            req_number = f"{prefix}-{base_count:04d}"
            attempt = base_count
            while DealerStockRequest.objects.filter(request_number=req_number).exists():
                attempt += 1
                req_number = f"{prefix}-{attempt:04d}"
            return req_number

        try:
            # Handle batch items from Flutter franchise inventory screen
            if isinstance(raw_items, list) and len(raw_items) > 0:
                validated_items = []
                validation_errors = []

                for item in raw_items:
                    p_id = item.get('product_id') or item.get('product') or item.get('id')
                    product_sku = item.get('product_sku') or item.get('sku') or ''

                    qty_units = item.get('quantity_units')
                    qty_cases = item.get('quantity_cases')
                    qty_generic = item.get('requested_quantity') or item.get('quantity')

                    if qty_units is not None:
                        qty = qty_units
                    elif qty_cases is not None:
                        qty = qty_cases
                    else:
                        qty = qty_generic

                    try:
                        qty_int = int(qty) if qty is not None else 0
                    except (ValueError, TypeError):
                        qty_int = 0

                    if qty_int <= 0:
                        continue  # User left item at 0 quantity

                    product = _resolve_stock_product(p_id, product_sku)

                    if product is None:
                        validation_errors.append(
                            f"Item (sku={product_sku or p_id}): product not found in catalog."
                        )
                        continue

                    if product.status != 'Active':
                        validation_errors.append(
                            f"Item ({product.sku}): product is inactive or archived."
                        )
                        continue

                    validated_items.append((product, qty_int))

                if not validated_items:
                    err_msg = '; '.join(validation_errors) if validation_errors else 'Please enter a quantity greater than 0 for at least one active product.'
                    return Response(
                        {
                            'success': False,
                            'message': err_msg,
                            'errors': validation_errors,
                        },
                        status=status.HTTP_400_BAD_REQUEST
                    )

                is_urgent_raw = request.data.get('is_urgent', False)
                is_urgent_req = (
                    is_urgent_raw is True
                    or str(is_urgent_raw).strip().lower() in ('true', '1', 'yes')
                )
                urg_slab = 'Priority Dispatch' if is_urgent_req else ''

                created_requests = []
                with transaction.atomic():
                    for idx, (product, qty_int) in enumerate(validated_items):
                        req_number = _generate_stock_request_number()

                        stock_req = DealerStockRequest.objects.create(
                            request_number=req_number,
                            dealer=dealer,
                            product=product,
                            requested_quantity=qty_int,
                            dealer_notes=notes,
                            status='REQUESTED',
                            is_urgent=is_urgent_req,
                            urgent_delivery_fee=Decimal('0.00'),
                            urgent_distance_km=None,
                            urgent_slab_label=urg_slab,
                        )
                        DealerStockRequestStatusHistory.objects.create(
                            stock_request=stock_req,
                            old_status='',
                            new_status='REQUESTED',
                            changed_by=request.user if request.user.is_authenticated else None,
                            notes=notes or ('Urgent priority stock order received from franchise' if is_urgent_req else 'Order received from franchise'),
                        )
                        created_requests.append(stock_req)

                # Authoritative notification to Admin and Super Admin
                try:
                    from accounts.models import AdminNotification
                    summary_items = ", ".join([f"{sr.requested_quantity}x {sr.product.sku}" for sr in created_requests[:3]])
                    if len(created_requests) > 3:
                        summary_items += f" (+{len(created_requests) - 3} more)"
                    urgent_prefix = "[URGENT PRIORITY] " if is_urgent_req else ""
                    AdminNotification.objects.create(
                        title=f"{urgent_prefix}New Stock Request: {dealer.business_name}",
                        message=f"{urgent_prefix}Franchise {dealer.business_name} requested Central Plant stock: {summary_items}. Request #{created_requests[0].request_number}.",
                        notification_type='stock_alert',
                        reference_id=created_requests[0].id,
                    )
                    from accounts.fcm_services import notify_stock_request_created
                    for cr in created_requests:
                        notify_stock_request_created(cr)
                except Exception as notif_err:
                    logger.error("FCM: Stock request batch notification error: %s", notif_err, exc_info=True)

                serialized_list = DealerStockRequestSerializer(created_requests, many=True).data
                return Response({
                    'success': True,
                    'message': f'{len(created_requests)} stock request(s) submitted successfully.',
                    'requests': serialized_list,
                    'data': serialized_list,
                }, status=status.HTTP_201_CREATED)

            # Handle single product request
            product_id = request.data.get('product') or request.data.get('product_id')
            qty = request.data.get('requested_quantity') or request.data.get('quantity')
            product_sku = request.data.get('sku') or request.data.get('product_sku')

            if not product_id and not product_sku:
                return Response({'success': False, 'error': 'Product identifier is required.', 'message': 'Product identifier is required.'}, status=status.HTTP_400_BAD_REQUEST)

            if not qty:
                return Response({'success': False, 'error': 'Requested quantity is required.', 'message': 'Requested quantity is required.'}, status=status.HTTP_400_BAD_REQUEST)

            try:
                qty_int = int(qty)
                if qty_int <= 0:
                    raise ValueError()
            except (ValueError, TypeError):
                return Response({'success': False, 'error': 'Requested quantity must be greater than 0.', 'message': 'Requested quantity must be greater than 0.'}, status=status.HTTP_400_BAD_REQUEST)

            product = _resolve_stock_product(product_id, product_sku)
            if not product:
                return Response({'success': False, 'error': f'Product not found (id={product_id}, sku={product_sku}).', 'message': f'Product not found (id={product_id}, sku={product_sku}).'}, status=status.HTTP_400_BAD_REQUEST)

            if product.status != 'Active':
                return Response({'success': False, 'error': f'Product {product.sku} is inactive.', 'message': f'Product {product.sku} is inactive.'}, status=status.HTTP_400_BAD_REQUEST)

            is_urgent_raw = request.data.get('is_urgent', False)
            is_urgent_req = (
                is_urgent_raw is True
                or str(is_urgent_raw).strip().lower() in ('true', '1', 'yes')
            )
            urg_slab = 'Priority Dispatch' if is_urgent_req else ''
            req_number = _generate_stock_request_number()

            stock_req = DealerStockRequest.objects.create(
                request_number=req_number,
                dealer=dealer,
                product=product,
                requested_quantity=qty_int,
                dealer_notes=notes,
                status='REQUESTED',
                is_urgent=is_urgent_req,
                urgent_delivery_fee=Decimal('0.00'),
                urgent_distance_km=None,
                urgent_slab_label=urg_slab,
            )
            DealerStockRequestStatusHistory.objects.create(
                stock_request=stock_req,
                old_status='',
                new_status='REQUESTED',
                changed_by=request.user if request.user.is_authenticated else None,
                notes=notes or ('Urgent priority stock order received from franchise' if is_urgent_req else 'Order received from franchise'),
            )

            # Authoritative notification to Admin and Super Admin
            try:
                from accounts.models import AdminNotification
                urgent_prefix = "[URGENT PRIORITY] " if is_urgent_req else ""
                AdminNotification.objects.create(
                    title=f"{urgent_prefix}New Stock Request: {dealer.business_name}",
                    message=f"{urgent_prefix}Franchise {dealer.business_name} requested {qty_int}x {product.sku} ({product.name}). Request #{req_number}.",
                    notification_type='stock_alert',
                    reference_id=stock_req.id,
                )
                from accounts.fcm_services import notify_stock_request_created
                notify_stock_request_created(stock_req)
            except Exception as notif_err:
                logger.error("FCM: Stock request notification error: %s", notif_err, exc_info=True)

            data = DealerStockRequestSerializer(stock_req).data
            return Response({
                'success': True,
                'message': 'Stock request submitted successfully.',
                'data': data,
                **data,
            }, status=status.HTTP_201_CREATED)

        except Exception as e:
            logger.exception("Error creating dealer stock request: %s", str(e))
            return Response(
                {
                    'success': False,
                    'error': str(e),
                    'message': f'Failed to create stock request: {str(e)}'
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


class DealerStockRequestDispatchAPIView(views.APIView):
    permission_classes = [IsStockManagerOrAdmin]

    def post(self, request, pk):
        stock_req = get_object_or_404(DealerStockRequest, pk=pk)
        allocations_data = request.data.get('allocations', [])

        if not allocations_data:
            # Auto-FEFO allocation fallback
            needed_quantity = max(0, stock_req.requested_quantity - stock_req.dispatched_quantity)
            custom_qty = request.data.get('quantity')
            if custom_qty:
                needed_quantity = min(needed_quantity, int(custom_qty))
            elif request.data.get('items'):
                items_list = request.data.get('items', [])
                if isinstance(items_list, list) and items_list:
                    item_spec = items_list[0]
                    if 'cases_to_dispatch' in item_spec:
                        upc = getattr(stock_req.product, 'units_per_case', 24) or 24
                        needed_quantity = min(needed_quantity, int(item_spec['cases_to_dispatch']) * upc)
                    elif 'quantity' in item_spec:
                        needed_quantity = min(needed_quantity, int(item_spec['quantity']))

            if needed_quantity <= 0:
                return Response({'error': 'No quantity to dispatch or request is already fulfilled.'}, status=status.HTTP_400_BAD_REQUEST)

            from django.utils import timezone
            today = timezone.now().date()
            batches = ProductionBatch.objects.filter(
                product=stock_req.product,
                status='ACTIVE',
                quantity_remaining_company__gt=0,
                expiry_date__gt=today
            ).order_by('expiry_date', 'manufacture_date')

            allocations_data = []
            accumulated = 0
            for b in batches:
                avail = b.available_quantity
                if avail <= 0:
                    continue
                take = min(avail, needed_quantity - accumulated)
                allocations_data.append({'batch_id': b.id, 'quantity': take})
                accumulated += take
                if accumulated >= needed_quantity:
                    break

            if accumulated < needed_quantity:
                total_avail = sum(b.available_quantity for b in batches)
                return Response({
                    'error': f'Insufficient central plant stock for {stock_req.product.name}. Available: {total_avail} units, Required: {needed_quantity} units. Please produce a new batch first.',
                    'message': f'Insufficient central plant stock for {stock_req.product.name}. Available: {total_avail} units, Required: {needed_quantity} units.'
                }, status=status.HTTP_400_BAD_REQUEST)

        try:
            req_obj, invoice = allocate_and_dispatch_stock_request_atomic(
                stock_request=stock_req,
                allocations_list=allocations_data,
                actor=request.user
            )
            try:
                from accounts.fcm_services import notify_stock_request_status
                notify_stock_request_status(req_obj, 'DISPATCHED', actor_name=request.user.get_full_name() or request.user.username)
            except Exception:
                pass
            return Response({
                'success': True,
                'message': f'Dispatched successfully! Wholesale invoice #{invoice.invoice_number} generated.',
                'stock_request': DealerStockRequestSerializer(req_obj).data,
                'invoice_id': invoice.id,
                'invoice_number': invoice.invoice_number,
                'grand_total': invoice.grand_total
            }, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({'error': str(e), 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)



class DealerStockRequestReceiveAPIView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        stock_req = get_object_or_404(DealerStockRequest, pk=pk)
        receipt_items = request.data.get('receipt_items', [])

        if not receipt_items:
            # Fallback: if no detailed items passed, mark all allocations as received
            receipt_items = [
                {
                    'allocation_id': alloc.id,
                    'received_quantity': alloc.dispatched_quantity,
                    'damaged_quantity': 0
                }
                for alloc in stock_req.allocations.all()
            ]

        try:
            req_obj = receive_stock_request_atomic(
                stock_request=stock_req,
                receipt_items=receipt_items,
                actor=request.user
            )
            try:
                from accounts.fcm_services import notify_stock_request_status
                notify_stock_request_status(req_obj, 'RECEIVED', actor_name=request.user.get_full_name() or request.user.username)
            except Exception:
                pass
            return Response(DealerStockRequestSerializer(req_obj).data, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class DealerStockRequestFulfillmentTrackerAPIView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        stock_req = get_object_or_404(DealerStockRequest, pk=pk)
        user = request.user
        is_franchise = hasattr(user, 'profile') and user.profile.role == 'franchise'
        if is_franchise:
            dealer = getattr(user, 'franchise_profile', None)
            if not dealer or stock_req.dealer_id != dealer.id:
                return Response(
                    {'success': False, 'message': 'Permission denied: cannot view stock requests belonging to another franchise.'},
                    status=status.HTTP_403_FORBIDDEN
                )

        include_costs = not is_franchise
        try:
            details = get_dealer_stock_request_fulfillment_details(stock_req, include_costs=include_costs)
            return Response({'success': True, 'fulfillment': details}, status=status.HTTP_200_OK)
        except Exception as e:
            logger.exception("Error calculating fulfillment tracker details: %s", str(e))
            return Response({'success': False, 'error': str(e), 'message': f'Fulfillment calculation error: {str(e)}'}, status=status.HTTP_400_BAD_REQUEST)


class DealerStockRequestFulfillSingleAPIView(views.APIView):
    permission_classes = [IsStockManagerOrAdmin]

    def post(self, request, pk):
        user = request.user
        if hasattr(user, 'profile') and user.profile.role == 'franchise':
            return Response({'success': False, 'message': 'Only plant admins can fulfill stock requests.'}, status=status.HTTP_403_FORBIDDEN)

        stock_req = get_object_or_404(DealerStockRequest, pk=pk)
        auto_receive = bool(request.data.get('auto_receive', False))
        try:
            fulfilled = fulfill_dealer_stock_request_atomic(stock_req, actor=user, auto_receive=auto_receive)
            try:
                from accounts.fcm_services import notify_stock_request_status
                notify_stock_request_status(fulfilled, fulfilled.status, actor_name=user.get_full_name() or user.username)
            except Exception:
                pass
            return Response({
                'success': True,
                'message': f"Request {fulfilled.request_number} fulfilled and completed successfully.",
                'request_number': fulfilled.request_number,
                'status': fulfilled.status,
                'dispatched_quantity': fulfilled.dispatched_quantity,
                'received_quantity': fulfilled.received_quantity,
            }, status=status.HTTP_200_OK)
        except Exception as e:
            logger.exception("Error fulfilling dealer stock request %s: %s", pk, str(e))
            return Response({'success': False, 'error': str(e), 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class DealerStockRequestFulfillAllAPIView(views.APIView):
    permission_classes = [IsStockManagerOrAdmin]

    def post(self, request):
        user = request.user
        if hasattr(user, 'profile') and user.profile.role == 'franchise':
            return Response({'success': False, 'message': 'Only plant admins can fulfill stock requests.'}, status=status.HTTP_403_FORBIDDEN)

        auto_receive = bool(request.data.get('auto_receive', False))
        try:
            results = fulfill_all_pending_dealer_stock_requests(actor=user, auto_receive=auto_receive)
            success_count = sum(1 for r in results if r.get('success'))
            return Response({
                'success': True,
                'message': f"Completed fulfillment of {success_count} dealer stock request(s).",
                'count': len(results),
                'success_count': success_count,
                'results': results,
            }, status=status.HTTP_200_OK)
        except Exception as e:
            logger.exception("Error executing fulfill-all dealer stock requests: %s", str(e))
            return Response({'success': False, 'error': str(e), 'message': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class DealerStockRequestStatusUpdateAPIView(views.APIView):
    """
    GET / PATCH / POST /api/inventory/dealer-stock-requests/<pk>/status/
    Retrieves complete order status history timeline OR transitions a DealerStockRequest
    through all 10+ supported lifecycle stages cleanly.
    """
    def get_permissions(self):
        if self.request.method == 'GET':
            return [permissions.IsAuthenticated()]
        return [IsStockManagerOrAdmin()]

    def get(self, request, pk):
        stock_req = get_object_or_404(
            DealerStockRequest.objects.select_related('dealer', 'product').prefetch_related('status_history__changed_by'),
            pk=pk,
        )
        if hasattr(request.user, 'profile') and request.user.profile.role == 'franchise':
            dealer = getattr(request.user, 'franchise_profile', None)
            if not dealer or stock_req.dealer_id != dealer.id:
                return Response({'success': False, 'message': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
        return Response({
            'success': True,
            'request_number': stock_req.request_number,
            'current_status': stock_req.status,
            'status_label': stock_req.get_status_display(),
            'status_choices': [{'code': c, 'label': lbl} for c, lbl in DealerStockRequest.STATUS_CHOICES],
            'history': DealerStockRequestStatusHistorySerializer(stock_req.status_history.all(), many=True).data,
        })

    def patch(self, request, pk):
        if hasattr(request.user, 'profile') and request.user.profile.role == 'franchise':
            return Response({'success': False, 'message': 'Only admins or plant managers can update order workflow status.'}, status=status.HTTP_403_FORBIDDEN)
        stock_req = get_object_or_404(DealerStockRequest, pk=pk)
        new_status = request.data.get('status') or request.data.get('new_status')
        if not new_status:
            return Response({'success': False, 'message': 'Target status is required.'}, status=status.HTTP_400_BAD_REQUEST)
        notes = str(request.data.get('notes') or request.data.get('admin_notes') or '').strip()
        reason = str(request.data.get('reason') or '').strip()
        try:
            updated = update_dealer_stock_request_status_atomic(
                stock_request=stock_req,
                new_status=new_status,
                actor=request.user,
                notes=notes,
                reason=reason,
            )
            try:
                from accounts.fcm_services import notify_stock_request_status
                notify_stock_request_status(updated, updated.status, actor_name=request.user.get_full_name() or request.user.username)
            except Exception:
                pass
            updated.refresh_from_db()
            serialized = DealerStockRequestSerializer(updated).data
            return Response({
                'success': True,
                'message': f"Order {updated.request_number} updated to {updated.get_status_display()}.",
                'stock_request': serialized,
                'data': serialized,
            })
        except Exception as e:
            return Response({'success': False, 'error': str(e), 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    def post(self, request, pk):
        return self.patch(request, pk)


class DealerStockRequestDetailAPIView(views.APIView):
    """
    GET /api/inventory/dealer-stock-requests/<pk>/
    Retrieves a single DealerStockRequest with strict franchise ownership isolation.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        stock_req = get_object_or_404(
            DealerStockRequest.objects.select_related('dealer', 'product', 'invoice').prefetch_related(
                'allocations__production_batch', 'status_history__changed_by'
            ),
            pk=pk,
        )
        user = request.user
        role = getattr(getattr(user, 'profile', None), 'role', '')
        is_admin = user.is_superuser or user.is_staff or role in ('admin', 'super_admin')
        if not is_admin:
            dealer = getattr(user, 'franchise_profile', None)
            if not dealer or stock_req.dealer_id != dealer.id:
                return Response({'success': False, 'message': 'You are not authorized to view this order.'}, status=status.HTTP_403_FORBIDDEN)
        return Response({'success': True, 'stock_request': DealerStockRequestSerializer(stock_req).data})


class DealerStockRequestCancelAPIView(views.APIView):
    """
    POST /api/inventory/dealer-stock-requests/<pk>/cancel/
    Pre-dispatch cancellation for Franchise/Dealer stock orders.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        from django.db import transaction
        from accounts.models import AdminNotification

        user = request.user
        role = getattr(getattr(user, 'profile', None), 'role', '')
        is_admin = user.is_superuser or user.is_staff or role in ('admin', 'super_admin')
        reason = str(request.data.get('reason') or request.data.get('notes') or '').strip()
        admin_override = bool(request.data.get('admin_override'))

        with transaction.atomic():
            stock_req = DealerStockRequest.objects.select_for_update().filter(pk=pk).first()
            if not stock_req:
                return Response({'success': False, 'message': 'Order not found.'}, status=status.HTTP_404_NOT_FOUND)

            if not is_admin:
                dealer = getattr(user, 'franchise_profile', None)
                if not dealer or stock_req.dealer_id != dealer.id:
                    return Response({'success': False, 'message': 'You are not authorized to cancel this order.'}, status=status.HTTP_403_FORBIDDEN)

            cur_status = (stock_req.status or '').upper().strip()
            if cur_status == 'CANCELLED':
                return Response({'success': True, 'message': 'Order is already cancelled.', 'stock_request': DealerStockRequestSerializer(stock_req).data})

            pre_dispatch_statuses = {
                'REQUESTED', 'UNDER_REVIEW', 'APPROVED',
                'PRODUCTION_PENDING', 'PRODUCTION_IN_PROGRESS', 'PRODUCTION_COMPLETED',
                'PREPARED', 'READY_FOR_DISPATCH', 'ON_HOLD',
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

            stock_req.cancelled_at = timezone.now()
            stock_req.cancelled_by = user
            stock_req.cancellation_reason = reason or 'Cancelled by franchise before dispatch.'
            stock_req.save(update_fields=['cancelled_at', 'cancelled_by', 'cancellation_reason'])

            updated = update_dealer_stock_request_status_atomic(
                stock_request=stock_req,
                new_status='CANCELLED',
                actor=user,
                notes=stock_req.cancellation_reason,
                reason=stock_req.cancellation_reason,
            )

            try:
                AdminNotification.objects.create(
                    title=f"Franchise Order {updated.request_number} Cancelled",
                    message=f"Franchise order {updated.request_number} was cancelled by {user.get_full_name() or user.username}. Reason: {updated.cancellation_reason}",
                    notification_type='order_cancelled',
                    reference_id=updated.id,
                )
            except Exception:
                pass

            updated.refresh_from_db()
            return Response({
                'success': True,
                'message': f"Order {updated.request_number} has been cancelled.",
                'stock_request': DealerStockRequestSerializer(updated).data,
            })


class InventoryLedgerListAPIView(generics.ListAPIView):
    serializer_class = InventoryTransactionLedgerSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        qs = InventoryTransactionLedger.objects.select_related('product', 'raw_material', 'dealer', 'actor').all()

        dealer = getattr(user, 'franchise_profile', None)
        if dealer:
            qs = qs.filter(dealer=dealer)
        else:
            dealer_id = self.request.query_params.get('dealer_id')
            if dealer_id:
                qs = qs.filter(dealer_id=dealer_id)

        tx_type = self.request.query_params.get('transaction_type')
        if tx_type:
            qs = qs.filter(transaction_type=tx_type)

        material_type = self.request.query_params.get('material_type')
        if material_type:
            qs = qs.filter(material_type=material_type)

        return qs[:200]


class ExpenseListCreateAPIView(generics.ListCreateAPIView):
    queryset = Expense.objects.all()
    serializer_class = ExpenseSerializer
    permission_classes = [IsAdminRole]

    def perform_create(self, serializer):
        count = Expense.objects.count() + 1
        exp_number = f"EXP-{timezone.now().strftime('%Y%m')}-{count:04d}"
        serializer.save(expense_number=exp_number, recorded_by=self.request.user)


class DailyBusinessReportAPIView(views.APIView):
    permission_classes = [IsAdminRole]

    def get(self, request):
        from datetime import date, timedelta
        from decimal import Decimal
        from django.utils import timezone
        from orders.models import Order, OrderItem
        from leads.models import Lead
        from billing.models import Invoice

        today = timezone.now().date()
        date_str = request.query_params.get('date')
        start_date_str = request.query_params.get('start_date')
        end_date_str = request.query_params.get('end_date')
        period = (request.query_params.get('period') or '').strip().lower()

        start_date = None
        end_date = None

        if period in ['all', 'all_time', 'lifetime']:
            start_date = date(2020, 1, 1)
            end_date = today + timedelta(days=365)
        elif period == 'today':
            start_date = today
            end_date = today
        elif period == 'yesterday':
            start_date = today - timedelta(days=1)
            end_date = today - timedelta(days=1)
        elif period in ['this_week', 'this week', 'week']:
            start_date = today - timedelta(days=today.weekday())
            end_date = today
        elif period in ['this_month', 'this month', 'month']:
            start_date = today.replace(day=1)
            end_date = today
        elif period in ['last_month', 'last month']:
            first_this_month = today.replace(day=1)
            last_day_last_month = first_this_month - timedelta(days=1)
            start_date = last_day_last_month.replace(day=1)
            end_date = last_day_last_month
        elif period in ['last_3_months', 'last 3 months']:
            start_date = (today.replace(day=1) - timedelta(days=60)).replace(day=1)
            end_date = today
        elif period in ['this_year', 'this year']:
            start_date = today.replace(month=1, day=1)
            end_date = today
        elif start_date_str and end_date_str:
            try:
                start_date = date.fromisoformat(start_date_str)
                end_date = date.fromisoformat(end_date_str)
            except Exception:
                pass
        elif date_str:
            try:
                start_date = date.fromisoformat(date_str)
                end_date = start_date
            except Exception:
                pass

        if not start_date:
            start_date = today.replace(day=1)
        if not end_date:
            end_date = today

        # 1. Dynamically calculate and sync today's DailyBusinessReport
        try:
            from inventory.services import sync_daily_business_report
            sync_daily_business_report(today)
        except Exception:
            pass

        # Parse advanced P&L filters
        filter_product = (request.query_params.get('product_sku') or request.query_params.get('product') or request.query_params.get('sku') or '').strip()
        filter_order = (request.query_params.get('order_id') or request.query_params.get('order') or '').strip()
        filter_franchise = (request.query_params.get('franchise_id') or request.query_params.get('franchise') or '').strip()
        filter_customer = (request.query_params.get('customer_id') or request.query_params.get('customer') or '').strip()

        # 2. Query data across the requested date range
        orders_qs = Order.objects.filter(
            created_at__date__gte=start_date,
            created_at__date__lte=end_date
        ).select_related('created_by', 'serving_franchise').prefetch_related('items').order_by('-created_at')

        stock_requests_qs = DealerStockRequest.objects.filter(
            created_at__date__gte=start_date,
            created_at__date__lte=end_date
        ).select_related('dealer', 'product').order_by('-created_at')

        leads_qs = Lead.objects.filter(
            created_at__date__gte=start_date,
            created_at__date__lte=end_date
        ).order_by('-created_at')

        if filter_product:
            orders_qs = orders_qs.filter(
                Q(items__product__sku__iexact=filter_product) |
                Q(items__product_name__icontains=filter_product) |
                Q(items__product__name__icontains=filter_product)
            ).distinct()
            stock_requests_qs = stock_requests_qs.filter(
                Q(product__sku__iexact=filter_product) |
                Q(product__name__icontains=filter_product)
            ).distinct()

        if filter_order:
            clean_oid = filter_order.replace('ORD-', '').replace('#', '').strip()
            orders_qs = orders_qs.filter(Q(id=clean_oid) if clean_oid.isdigit() else Q(id__icontains=clean_oid))

        if filter_franchise:
            if filter_franchise.isdigit():
                orders_qs = orders_qs.filter(serving_franchise_id=int(filter_franchise))
                stock_requests_qs = stock_requests_qs.filter(dealer_id=int(filter_franchise))
            else:
                orders_qs = orders_qs.filter(
                    Q(serving_franchise__business_name__icontains=filter_franchise) |
                    Q(franchise_name__icontains=filter_franchise)
                )
                stock_requests_qs = stock_requests_qs.filter(dealer__business_name__icontains=filter_franchise)

        if filter_customer:
            orders_qs = orders_qs.filter(
                Q(created_by__username__icontains=filter_customer) |
                Q(created_by__first_name__icontains=filter_customer) |
                Q(client_name__icontains=filter_customer) |
                Q(created_by__profile__phone__icontains=filter_customer)
            )

        total_orders_count = orders_qs.count()
        total_order_amount = orders_qs.exclude(status__in=['Cancelled', 'CANCELLED', 'cancelled']).aggregate(t=Sum('amount'))['t'] or Decimal('0.00')
        customer_orders = [
            {
                'id': o.id,
                'order_code': o.order_code,
                'customer': o.franchise_name or (o.created_by.get_full_name() if o.created_by else 'Customer'),
                'items_count': o.items_count,
                'quantity': sum(it.quantity for it in o.items.all()) or o.items_count,
                'amount': float(o.amount),
                'status': o.status,
                'status_display': o.get_status_display(),
                'order_source': o.order_source,
                'serving_franchise': o.serving_franchise.business_name if o.serving_franchise else 'Direct Company',
                'created_at': o.created_at.strftime('%d %b %Y %H:%M') if o.created_at else '',
            }
            for o in orders_qs[:100]
        ]

        franchise_activity = [
            {
                'id': req.id,
                'request_number': req.request_number,
                'franchise_name': req.dealer.business_name if req.dealer else 'Franchise',
                'product_name': req.product.name if req.product else '',
                'requested_quantity': req.requested_quantity,
                'approved_quantity': req.approved_quantity,
                'dispatched_quantity': req.dispatched_quantity,
                'received_quantity': req.received_quantity,
                'pending_quantity': max(0, req.requested_quantity - (req.received_quantity or 0)),
                'outstanding': float(getattr(req.dealer, 'current_balance', 0.0)) if req.dealer else 0.0,
                'status': req.status,
                'created_at': req.created_at.strftime('%d %b %Y %H:%M') if req.created_at else '',
            }
            for req in stock_requests_qs[:100]
        ]

        lead_activity = [
            {
                'id': l.id,
                'name': l.name,
                'phone': l.phone,
                'source': l.source,
                'status': l.status,
                'score_category': l.score_category,
                'city': l.city,
                'territory': l.territory,
                'created_at': l.created_at.strftime('%d %b %Y %H:%M') if l.created_at else '',
            }
            for l in leads_qs[:100]
        ]

        reports_qs = DailyBusinessReport.objects.filter(
            report_date__gte=start_date,
            report_date__lte=end_date
        ).order_by('-report_date')

        reports_data = list(DailyBusinessReportSerializer(reports_qs, many=True).data)

        # 3. REVENUE RECOGNITION = DELIVERED ONLY (Authoritative Business Rule)
        from billing.models import PaymentTransaction
        from inventory.models import ProductionBatch, DealerStockBatch, Expense, DealerStockRequestAllocation, InventoryTransactionLedger

        # Operational status counts in date range
        orders_placed_count = orders_qs.filter(status='order_placement').count()
        orders_approved_count = orders_qs.filter(status='plant_approval').count()
        orders_preparing_count = orders_qs.filter(status__in=['preparing', 'invoice_generated']).count()
        orders_dispatched_count = orders_qs.filter(status='dispatch').count()
        orders_cancelled_count = orders_qs.filter(status__in=['cancelled', 'CANCELLED', 'Cancelled']).count()

        # Orders delivered in this period (regardless of placement date)
        delivered_orders_in_range = Order.objects.filter(
            status__in=['delivered', 'DELIVERED', 'Delivered']
        ).filter(
            Q(delivered_at__date__gte=start_date, delivered_at__date__lte=end_date) |
            Q(delivered_at__isnull=True, updated_at__date__gte=start_date, updated_at__date__lte=end_date)
        ).prefetch_related('items__product')

        if filter_product:
            delivered_orders_in_range = delivered_orders_in_range.filter(
                Q(items__product__sku__iexact=filter_product) |
                Q(items__product_name__icontains=filter_product) |
                Q(items__product__name__icontains=filter_product)
            ).distinct()

        if filter_order:
            clean_oid = filter_order.replace('ORD-', '').replace('#', '').strip()
            delivered_orders_in_range = delivered_orders_in_range.filter(Q(id=clean_oid) if clean_oid.isdigit() else Q(id__icontains=clean_oid))

        if filter_franchise:
            if filter_franchise.isdigit():
                delivered_orders_in_range = delivered_orders_in_range.filter(serving_franchise_id=int(filter_franchise))
            else:
                delivered_orders_in_range = delivered_orders_in_range.filter(
                    Q(serving_franchise__business_name__icontains=filter_franchise) |
                    Q(franchise_name__icontains=filter_franchise)
                )

        if filter_customer:
            delivered_orders_in_range = delivered_orders_in_range.filter(
                Q(created_by__username__icontains=filter_customer) |
                Q(created_by__first_name__icontains=filter_customer) |
                Q(client_name__icontains=filter_customer) |
                Q(created_by__profile__phone__icontains=filter_customer)
            )

        orders_delivered_count = delivered_orders_in_range.count()

        # Direct Company delivered revenue & COGS
        direct_delivered = delivered_orders_in_range.filter(order_source='DIRECT_COMPANY')
        if filter_product:
            direct_items = OrderItem.objects.filter(order__in=direct_delivered).filter(
                Q(product__sku__iexact=filter_product) | Q(product_name__icontains=filter_product) | Q(product__name__icontains=filter_product)
            )
            direct_rev = direct_items.aggregate(t=Sum('total_price'))['t'] or Decimal('0.00')
        else:
            direct_rev = direct_delivered.aggregate(t=Sum('grand_total'))['t'] or direct_delivered.aggregate(t=Sum('amount'))['t'] or Decimal('0.00')

        # Franchise customer delivered orders
        franchise_delivered = delivered_orders_in_range.filter(order_source='FRANCHISE')
        if filter_product:
            fran_items = OrderItem.objects.filter(order__in=franchise_delivered).filter(
                Q(product__sku__iexact=filter_product) | Q(product_name__icontains=filter_product) | Q(product__name__icontains=filter_product)
            )
            franchise_cust_rev = fran_items.aggregate(t=Sum('total_price'))['t'] or Decimal('0.00')
        else:
            franchise_cust_rev = franchise_delivered.aggregate(t=Sum('grand_total'))['t'] or franchise_delivered.aggregate(t=Sum('amount'))['t'] or Decimal('0.00')

        # Total Customer Delivered Orders COGS
        all_del_items = OrderItem.objects.filter(order__in=delivered_orders_in_range)
        if filter_product:
            all_del_items = all_del_items.filter(
                Q(product__sku__iexact=filter_product) | Q(product_name__icontains=filter_product) | Q(product__name__icontains=filter_product)
            )

        cogs_direct = all_del_items.aggregate(c=Sum('snapshot_total_cogs'))['c'] or Decimal('0.00')
        if cogs_direct == 0 and all_del_items.exists():
            cogs_direct = all_del_items.aggregate(
                c=Sum(F('snapshot_unit_production_cost') * F('quantity'))
            )['c'] or Decimal('0.00')
        if cogs_direct == 0 and all_del_items.exists():
            cogs_direct = all_del_items.aggregate(
                c=Sum(F('quantity') * Decimal('3.50'))
            )['c'] or Decimal('0.00')

        # Wholesale Dealer Invoices issued in date range
        dealer_invoices = Invoice.objects.filter(
            invoice_type='DEALER_PURCHASE_INVOICE',
            issued_at__date__gte=start_date,
            issued_at__date__lte=end_date
        ).exclude(status__in=['CANCELLED', 'Cancelled'])

        if filter_product:
            dealer_invoices = dealer_invoices.filter(
                Q(stock_request__product__sku__iexact=filter_product) |
                Q(stock_request__product__name__icontains=filter_product)
            )
        if filter_order or filter_customer:
            dealer_invoices = dealer_invoices.none()
        elif filter_franchise:
            if filter_franchise.isdigit():
                dealer_invoices = dealer_invoices.filter(stock_request__dealer_id=int(filter_franchise))
            else:
                dealer_invoices = dealer_invoices.filter(billed_to_name__icontains=filter_franchise)

        dealer_rev = dealer_invoices.aggregate(t=Sum('grand_total'))['t'] or Decimal('0.00')

        # Dealer wholesale dispatch COGS in date range
        dealer_allocations = DealerStockRequestAllocation.objects.filter(
            created_at__date__gte=start_date,
            created_at__date__lte=end_date
        ).select_related('production_batch')

        if filter_product:
            dealer_allocations = dealer_allocations.filter(
                Q(stock_request__product__sku__iexact=filter_product) |
                Q(stock_request__product__name__icontains=filter_product)
            )
        if filter_order or filter_customer:
            dealer_allocations = dealer_allocations.none()
        elif filter_franchise:
            if filter_franchise.isdigit():
                dealer_allocations = dealer_allocations.filter(stock_request__dealer_id=int(filter_franchise))
            else:
                dealer_allocations = dealer_allocations.filter(stock_request__dealer__business_name__icontains=filter_franchise)

        cogs_dealer = sum(
            (Decimal(str(a.dispatched_quantity or a.allocated_quantity)) * a.production_batch.unit_production_cost)
            for a in dealer_allocations if a.production_batch
        )

        # Inventory dispatches to dealers in range
        dispatches = InventoryTransactionLedger.objects.filter(
            transaction_type='STOCK_TRANSFER_OUT',
            timestamp__date__gte=start_date,
            timestamp__date__lte=end_date
        )
        if filter_product or filter_order or filter_customer or filter_franchise:
            # When filtering by specific product/order, do not use generic dispatches fallback
            dispatch_units = 0
        else:
            dispatch_units = abs(dispatches.aggregate(q=Sum('quantity'))['q'] or 0)
        if not cogs_dealer and dispatch_units > 0:
            cogs_dealer = Decimal(dispatch_units) * Decimal('6.50')

        # Total authoritative financial figures
        effective_franchise_rev = dealer_rev if dealer_rev > 0 else franchise_cust_rev
        agg_gross = effective_franchise_rev + direct_rev
        agg_cogs = Decimal(str(cogs_dealer)) + Decimal(str(cogs_direct))

        # Operating expenses in date range
        expenses_in_range = Expense.objects.filter(
            paid_date__gte=start_date,
            paid_date__lte=end_date
        )
        total_exp = expenses_in_range.aggregate(a=Sum('amount'))['a'] or Decimal('0.00')

        gross_profit = agg_gross - agg_cogs
        agg_net = gross_profit - total_exp

        # Payments in date range
        payments_qs = PaymentTransaction.objects.filter(
            payment_date__date__gte=start_date,
            payment_date__date__lte=end_date
        )
        total_collected = payments_qs.filter(payment_status='SUCCESS').aggregate(s=Sum('amount_paid'))['s'] or Decimal('0.00')
        cash_collected = payments_qs.filter(payment_status='SUCCESS', payment_method='CASH').aggregate(s=Sum('amount_paid'))['s'] or Decimal('0.00')
        online_collected = total_collected - cash_collected
        pending_verif_amt = payments_qs.filter(payment_status='PENDING_VERIFICATION').aggregate(s=Sum('amount_paid'))['s'] or Decimal('0.00')
        pending_verif_cnt = payments_qs.filter(payment_status='PENDING_VERIFICATION').count()
        confirmed_cnt = payments_qs.filter(payment_status='SUCCESS').count()
        rejected_cnt = payments_qs.filter(payment_status='REJECTED').count()

        invoices_qs = Invoice.objects.filter(
            issued_at__date__gte=start_date,
            issued_at__date__lte=end_date
        )
        total_outstanding = invoices_qs.aggregate(s=Sum(F('grand_total') - F('amount_paid')))['s'] or Decimal('0.00')

        # Production in date range
        prod_batches = ProductionBatch.objects.filter(
            created_at__date__gte=start_date,
            created_at__date__lte=end_date
        )
        prod_units = prod_batches.aggregate(u=Sum('quantity_produced_units'))['u'] or 0
        prod_cost = prod_batches.aggregate(c=Sum(F('quantity_produced_units') * F('unit_production_cost')))['c'] or Decimal('0.00')

        central_stock = ProductionBatch.objects.filter(status='ACTIVE').aggregate(s=Sum('quantity_remaining_company'))['s'] or 0
        franchise_stock = DealerStockBatch.objects.filter(is_active=True).aggregate(s=Sum('remaining_quantity'))['s'] or 0

        # Monthly chart data derived from delivered orders & dealer invoices
        monthly_map = {}
        for o in Order.objects.filter(status__in=['delivered', 'DELIVERED', 'Delivered'], delivered_at__year=today.year):
            m_key = o.delivered_at.strftime('%b')
            monthly_map[m_key] = monthly_map.get(m_key, 0.0) + float(o.grand_total or o.amount)
        for inv in Invoice.objects.filter(invoice_type='DEALER_PURCHASE_INVOICE', issued_at__year=today.year).exclude(status__in=['CANCELLED', 'Cancelled']):
            m_key = inv.issued_at.strftime('%b')
            monthly_map[m_key] = monthly_map.get(m_key, 0.0) + float(inv.grand_total)

        monthly_sales_list = [{'month': m, 'amount': int(val)} for m, val in monthly_map.items()]

        # 4. Product-wise Profitability Breakdown (Authoritative from Delivered Sales)
        prod_map = {}
        deliv_items_qs = OrderItem.objects.filter(order__in=delivered_orders_in_range).select_related('product')
        if filter_product:
            deliv_items_qs = deliv_items_qs.filter(
                Q(product__sku__iexact=filter_product) | Q(product_name__icontains=filter_product) | Q(product__name__icontains=filter_product)
            )
        for it in deliv_items_qs:
            p_name = it.product_name or (it.product.name if it.product else 'Product')
            p_sku = it.product.sku if it.product else p_name
            if p_sku not in prod_map:
                prod_map[p_sku] = {
                    'sku': p_sku,
                    'name': p_name,
                    'quantity': 0,
                    'revenue': 0.0,
                    'cogs': 0.0,
                    'gross_profit': 0.0,
                    'margin_pct': 0.0,
                }
            it_rev = float(it.total_price or (it.unit_price * it.quantity))
            it_cogs = float(it.snapshot_total_cogs or (it.snapshot_unit_production_cost * it.quantity))
            prod_map[p_sku]['quantity'] += it.quantity
            prod_map[p_sku]['revenue'] += it_rev
            prod_map[p_sku]['cogs'] += it_cogs

        for sku_k, p_val in prod_map.items():
            p_val['gross_profit'] = p_val['revenue'] - p_val['cogs']
            if p_val['revenue'] > 0:
                p_val['margin_pct'] = round((p_val['gross_profit'] / p_val['revenue']) * 100, 1)

        product_wise_list = list(prod_map.values())

        # Franchise-wise Breakdown
        fran_map = {}
        for o in delivered_orders_in_range:
            f_name = o.serving_franchise.business_name if o.serving_franchise else (o.franchise_name or 'Direct Company')
            if f_name not in fran_map:
                fran_map[f_name] = {'name': f_name, 'orders_count': 0, 'revenue': 0.0}
            fran_map[f_name]['orders_count'] += 1
            fran_map[f_name]['revenue'] += float(o.grand_total or o.amount)
        franchise_wise_list = list(fran_map.values())

        from leads.models import LeadFollowup
        followups_count = LeadFollowup.objects.filter(scheduled_date__gte=start_date, scheduled_date__lte=end_date).count()

        total_orders_booking_value = orders_qs.exclude(status__in=['Cancelled', 'CANCELLED', 'cancelled']).aggregate(t=Sum('grand_total'))['t'] or orders_qs.exclude(status__in=['Cancelled', 'CANCELLED', 'cancelled']).aggregate(t=Sum('amount'))['t'] or Decimal('0.00')

        # Customer-wise Sales & Profitability
        cust_map = {}
        for o in orders_qs.exclude(status__in=['Cancelled', 'CANCELLED', 'cancelled']):
            c_id = o.created_by_id
            c_name = (
                getattr(o, 'client_name', '')
                or (o.created_by.get_full_name() if o.created_by and o.created_by.get_full_name() else (o.created_by.username if o.created_by else ''))
                or o.franchise_name
                or 'Walk-in / Direct Customer'
            )
            c_key = f"{c_id or 'anon'}:{c_name}"
            if c_key not in cust_map:
                cust_map[c_key] = {
                    'customer_id': c_id,
                    'customer_name': c_name,
                    'orders_count': 0,
                    'quantity': 0,
                    'total_amount': 0.0,
                    'collected_amount': 0.0,
                    'outstanding_amount': 0.0,
                    'estimated_cost': 0.0,
                    'profit': 0.0,
                }
            entry = cust_map[c_key]
            entry['orders_count'] += 1
            entry['quantity'] += sum(it.quantity for it in o.items.all()) or o.items_count
            amt = float(o.grand_total or o.amount or 0)
            entry['total_amount'] += amt
            paid = float(getattr(o, 'paid_amount', 0) or (amt if o.payment_status == 'paid' else 0))
            entry['collected_amount'] += paid
            entry['outstanding_amount'] += max(0.0, amt - paid)
            est_cost = sum(float((getattr(it.product, 'cost_price', None) or getattr(it.product, 'dealer_transfer_price', None) or 0) * it.quantity) for it in o.items.all() if it.product)
            entry['estimated_cost'] += est_cost
            entry['profit'] = round(entry['total_amount'] - entry['estimated_cost'], 2)
        customer_wise_sales_list = sorted(cust_map.values(), key=lambda x: x['total_amount'], reverse=True)

        # Custom Package Sales & Expected vs Actual Profit
        custom_batches_qs = ProductionBatch.objects.filter(
            is_custom_batch=True,
            created_at__date__gte=start_date,
            created_at__date__lte=end_date,
        ).select_related('product', 'linked_customer', 'linked_quotation', 'linked_order').order_by('-created_at')
        custom_package_sales_list = []
        total_expected_profit = Decimal('0.00')
        total_actual_profit = Decimal('0.00')
        for cb in custom_batches_qs:
            final_val = Decimal(str(cb.final_order_amount or 0))
            prod_c = (Decimal(str(cb.unit_production_cost or 0)) * Decimal(str(cb.quantity_produced_units or 0))).quantize(Decimal('0.01'))
            recv_val = Decimal(str(cb.amount_received or 0))
            exp_p = final_val - prod_c
            # Actual profit realized proportionally or from collected minus cost
            act_p = (recv_val - prod_c) if (cb.linked_order and cb.linked_order.status == 'delivered') or (cb.amount_received and cb.amount_received >= final_val and final_val > 0) else Decimal('0.00')
            total_expected_profit += exp_p
            total_actual_profit += act_p
            custom_package_sales_list.append({
                'id': cb.id,
                'batch_code': cb.batch_number,
                'package_name': cb.package_name or cb.client_name or (cb.product.name if cb.product else 'Custom Package'),
                'client_name': cb.client_name or '',
                'quantity_produced': cb.quantity_produced_units,
                'total_boxes': cb.total_boxes,
                'units_per_box': cb.units_per_box,
                'total_production_cost': float(prod_c),
                'final_order_amount': float(final_val),
                'amount_received': float(recv_val),
                'balance_due': float(max(Decimal('0.00'), final_val - recv_val)),
                'expected_profit': float(exp_p),
                'actual_profit': float(act_p),
                'status': cb.custom_workflow_status or cb.status,
                'linked_quotation_id': cb.linked_quotation_id,
                'linked_order_id': cb.linked_order_id,
                'produced_at': cb.created_at.strftime('%d %b %Y') if cb.created_at else '',
            })

        pending_orders_list = [
            o_row for o_row in customer_orders
            if str(o_row.get('status', '')).lower() not in ('delivered', 'cancelled', 'rejected')
        ]

        summary_data = {
            'total_order_amount': float(total_orders_booking_value),
            'total_booking_value': float(total_orders_booking_value),
            'gross_revenue': float(agg_gross),
            'total_revenue': float(agg_gross),
            'gross_profit': float(gross_profit),
            'expected_profit': float(total_expected_profit + gross_profit),
            'actual_profit': float(agg_net),
            'collected_amount': float(total_collected),
            'pending_amount': float(total_outstanding),
            'direct_company_revenue': float(direct_rev),
            'franchise_revenue': float(effective_franchise_rev),
            'cogs': float(agg_cogs),
            'expenses': float(total_exp),
            'net_profit': float(agg_net),
            'production_volume_units': int(prod_units),
            'dealer_dispatch_units': int(dispatch_units),
            'central_stock_units': int(central_stock),
            'franchise_stock_units': int(franchise_stock),
            'total_orders': total_orders_count,
            'orders_placed': orders_placed_count,
            'orders_approved': orders_approved_count,
            'orders_preparing': orders_preparing_count,
            'orders_dispatched': orders_dispatched_count,
            'orders_delivered': orders_delivered_count,
            'orders_cancelled': orders_cancelled_count,
            'delivered_orders': orders_delivered_count,
            'cancelled_orders': orders_cancelled_count,
            'quantity_sold': sum(p['quantity'] for p in product_wise_list),
            'customer_orders_count': total_orders_count,
            'franchise_requests_count': stock_requests_qs.count(),
            'new_leads_count': leads_qs.count(),
            'converted_leads_count': leads_qs.filter(status__in=['CONVERTED', 'FRANCHISE_CONFIRMED', 'converted', 'franchise_confirmed']).count(),
            'followups_count': followups_count,
            'applied_filters': {
                'period': period,
                'start_date': str(start_date),
                'end_date': str(end_date),
                'product': filter_product,
                'order': filter_order,
                'franchise': filter_franchise,
                'customer': filter_customer,
            },
        }

        # ─────────────────────────────────────────────────────────────────────
        # SYNTHETIC REPORT INJECTION
        # If no stored DailyBusinessReport rows exist for this period but the
        # live-computed summary has meaningful data, build a synthetic row so
        # the Flutter UI is never blank when real transactions exist.
        # ─────────────────────────────────────────────────────────────────────
        if not reports_data and (
            agg_gross > 0
            or total_orders_count > 0
            or stock_requests_qs.count() > 0
            or leads_qs.count() > 0
            or prod_units > 0
        ):
            label = f"{start_date} to {end_date}" if start_date != end_date else str(start_date)
            synthetic_entry = {
                'id': None,
                'report_date': str(start_date),
                'report_period_label': label,
                # Revenue & P&L
                'total_order_amount': float(total_orders_booking_value),
                'total_booking_value': float(total_orders_booking_value),
                'gross_revenue': float(agg_gross),
                'total_revenue': float(agg_gross),
                'direct_company_revenue': float(direct_rev),
                'franchise_revenue': float(effective_franchise_rev),
                'cogs': float(agg_cogs),
                'gross_profit': float(gross_profit),
                'total_operating_expenses': float(total_exp),
                'net_profit_or_loss': float(agg_net),
                # Collections
                'total_collected': float(total_collected),
                'cash_collected': float(cash_collected),
                'online_collected': float(online_collected),
                'pending_verification_amount': float(pending_verif_amt),
                'outstanding_receivables': float(total_outstanding),
                # Operations
                'total_units_produced': int(prod_units),
                'total_units_dispatched': int(dispatch_units),
                'central_stock_units': int(central_stock),
                'franchise_stock_units': int(franchise_stock),
                # Orders
                'total_orders': total_orders_count,
                'orders_placed': orders_placed_count,
                'orders_approved': orders_approved_count,
                'orders_preparing': orders_preparing_count,
                'orders_dispatched': orders_dispatched_count,
                'orders_delivered': orders_delivered_count,
                'orders_cancelled': orders_cancelled_count,
                # CRM
                'franchise_requests_count': stock_requests_qs.count(),
                'new_leads_count': leads_qs.count(),
                'converted_leads_count': leads_qs.filter(
                    status__in=['CONVERTED', 'FRANCHISE_CONFIRMED', 'converted', 'franchise_confirmed']
                ).count(),
                # Products
                'quantity_sold': summary_data['quantity_sold'],
                'product_wise': product_wise_list,
                # Meta
                'is_synthetic': True,
                'is_finalized': False,
            }
            reports_data = [synthetic_entry]

        return Response({
            'success': True,
            'period': period or 'custom',
            'start_date': str(start_date),
            'end_date': str(end_date),
            'summary': summary_data,
            'sales_report': {
                'total_orders': total_orders_count,
                'delivered_orders': orders_delivered_count,
                'cancelled_orders': orders_cancelled_count,
                'quantity_sold': summary_data['quantity_sold'],
                'revenue': float(agg_gross),
                'product_wise': product_wise_list,
                'franchise_wise': franchise_wise_list,
            },
            'payment_report': {
                'total_collected': float(total_collected),
                'cash_collected': float(cash_collected),
                'online_collected': float(online_collected),
                'pending_verification_amount': float(pending_verif_amt),
                'pending_verification_count': pending_verif_cnt,
                'confirmed_count': confirmed_cnt,
                'rejected_count': rejected_cnt,
                'outstanding': float(total_outstanding),
            },
            'inventory_report': {
                'central_stock': int(central_stock),
                'franchise_stock': int(franchise_stock),
                'produced_quantity': int(prod_units),
                'dispatched_quantity': int(dispatch_units),
                'sold_quantity': summary_data['quantity_sold'],
            },
            'production_report': {
                'batches_count': prod_batches.count(),
                'quantity_produced': int(prod_units),
                'production_cost': float(prod_cost),
            },
            'product_wise': product_wise_list,
            'monthly_sales': monthly_sales_list,
            'customer_orders': customer_orders,
            'customer_activity': customer_orders,
            'customer_wise_sales': customer_wise_sales_list,
            'custom_package_sales': custom_package_sales_list,
            'pending_orders': pending_orders_list,
            'franchise_activity': franchise_activity,
            'lead_activity': lead_activity,
            'reports': reports_data,
            'data': reports_data,
        })


class ExpiryAlertListAPIView(generics.ListAPIView):
    queryset = ExpiryAlertLog.objects.all()
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        qs = ExpiryAlertLog.objects.select_related('production_batch__product', 'dealer_batch__product', 'dealer').all()
        if hasattr(user, 'profile') and user.profile.role == 'franchise':
            dealer = getattr(user, 'franchise_profile', None)
            if dealer:
                qs = qs.filter(dealer=dealer)
            else:
                qs = qs.none()

        data = [
            {
                'id': a.id,
                'batch_type': a.batch_type,
                'dealer_name': a.dealer.business_name if a.dealer else 'Company Central Plant',
                'batch_number': a.production_batch.batch_number if a.production_batch else (a.dealer_batch.batch_number if a.dealer_batch else ''),
                'product_name': a.production_batch.product.name if a.production_batch else (a.dealer_batch.product.name if a.dealer_batch else ''),
                'alert_level': a.alert_level,
                'alert_date': a.alert_date.isoformat(),
                'deduplication_hash': a.deduplication_hash
            }
            for a in qs[:100]
        ]
        return Response({'success': True, 'count': len(data), 'alerts': data})


class StockAdjustmentAPIView(views.APIView):
    """
    Authorized manual stock audit correction. Creates an ADJUSTMENT ledger transaction.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        user = request.user
        role = getattr(getattr(user, 'profile', None), 'role', '')
        if not (user.is_superuser or role in ['admin', 'super_admin', 'franchise', 'stock_manager']):
            return Response({'error': 'Unauthorized to record stock adjustments.'}, status=status.HTTP_403_FORBIDDEN)

        entity_type = request.data.get('entity_type')
        entity_id = request.data.get('entity_id')
        adjusted_quantity = request.data.get('adjusted_quantity')
        reason = (request.data.get('reason') or '').strip()

        if not entity_type or not entity_id or adjusted_quantity is None:
            return Response({'error': 'entity_type, entity_id, and adjusted_quantity are required.'}, status=status.HTTP_400_BAD_REQUEST)

        if not reason:
            return Response({'error': 'Reason is mandatory for stock adjustments.'}, status=status.HTTP_400_BAD_REQUEST)

        from .services import adjust_stock_atomic
        try:
            ledger_entry = adjust_stock_atomic(
                entity_type=entity_type,
                entity_id=entity_id,
                adjusted_quantity=adjusted_quantity,
                reason=reason,
                actor=user
            )
            return Response({
                'success': True,
                'message': 'Stock adjustment successfully logged.',
                'transaction_id': str(ledger_entry.transaction_id),
                'transaction_type': ledger_entry.transaction_type,
                'quantity': str(ledger_entry.quantity),
                'balance_after': str(ledger_entry.balance_after)
            }, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class PendingStockExpiryAlertView(APIView):
    """
    Returns real DB-backed pending/uncollected stock approaching expiry.
    Audience: SUPER_ADMIN (unrestricted), ADMIN, and STOCK_MANAGER.
    Calculates current pending quantity dynamically from actual database records.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        role = getattr(getattr(user, 'profile', None), 'role', '')
        if not user.is_superuser and role not in ['super_admin', 'admin', 'stock_manager']:
            return Response({'success': False, 'message': 'Forbidden: Admin access required.'}, status=status.HTTP_403_FORBIDDEN)

        from .services import get_pending_stock_expiry_alerts
        alerts = get_pending_stock_expiry_alerts(user=user)
        has_unacknowledged = any(a.get('can_popup', False) for a in alerts)
        return Response({
            'success': True,
            'count': len(alerts),
            'has_unacknowledged_popup': has_unacknowledged,
            'alerts': alerts,
        }, status=status.HTTP_200_OK)


class PendingStockExpiryAlertActionView(APIView):
    """
    Handles user actions on stock alerts:
    - ACKNOWLEDGE / MARK_REVIEWED: Persists state in PostgreSQL so popup never annoys the user again.
    - SNOOZE: Postpones alert popup for X days.
    - RESOLVE / STOCK_CLEARED: Strictly verifies in PostgreSQL that stock was legitimately cleared.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        user = request.user
        role = getattr(getattr(user, 'profile', None), 'role', '')
        if not user.is_superuser and role not in ['super_admin', 'admin', 'stock_manager']:
            return Response({'success': False, 'message': 'Forbidden: Admin access required.'}, status=status.HTTP_403_FORBIDDEN)

        alert_id = request.data.get('alert_id') or request.data.get('id')
        alert_key = request.data.get('alert_key')
        action = str(request.data.get('action', '')).strip().upper()

        from .models import StockAlertRecord
        rec = None
        if alert_id:
            rec = StockAlertRecord.objects.filter(id=alert_id).first()
        if not rec and alert_key:
            rec = StockAlertRecord.objects.filter(alert_key=alert_key).first()

        if not rec:
            return Response({'success': False, 'message': 'Alert record not found.'}, status=status.HTTP_404_NOT_FOUND)

        from django.utils import timezone
        from datetime import timedelta

        if action in ['ACKNOWLEDGE', 'MARK_REVIEWED', 'REVIEWED']:
            rec.status = 'ACKNOWLEDGED'
            rec.acknowledged_by = request.user
            rec.acknowledged_at = timezone.now()
            rec.save(update_fields=['status', 'acknowledged_by', 'acknowledged_at', 'updated_at'])
            return Response({
                'success': True,
                'message': f'Alert for batch {rec.batch_number} marked as reviewed / acknowledged.',
                'status': rec.status,
                'alert': {'id': rec.id, 'status': rec.status, 'batch_number': rec.batch_number},
            })

        elif action in ['SNOOZE', 'REMIND_LATER']:
            days = int(request.data.get('days', 3))
            rec.status = 'SNOOZED'
            rec.snoozed_until = timezone.now() + timedelta(days=days)
            rec.save(update_fields=['status', 'snoozed_until', 'updated_at'])
            return Response({
                'success': True,
                'message': f'Alert snoozed for {days} days.',
                'status': rec.status,
                'alert': {'id': rec.id, 'status': rec.status, 'batch_number': rec.batch_number},
            })

        elif action in ['RESOLVE', 'CHECK_RESOLVED', 'STOCK_CLEARED']:
            # Strictly verify physical stock in PostgreSQL: Never allow false zeroing of pending stock
            pending = 0
            if rec.source_type == 'DEALER_STOCK_REQUEST' and rec.source_id:
                from .models import DealerStockRequestAllocation
                alloc = DealerStockRequestAllocation.objects.filter(id=rec.source_id).first()
                if alloc:
                    pending = max(0, alloc.allocated_quantity - alloc.received_quantity - alloc.damaged_quantity)
            elif rec.source_type == 'CUSTOMER_ORDER' and rec.source_id:
                from orders.models import OrderItemBatchReservation
                res = OrderItemBatchReservation.objects.filter(id=rec.source_id).first()
                if res:
                    pending = max(0, res.reserved_quantity - res.consumed_quantity - res.released_quantity)

            if pending > 0:
                return Response({
                    'success': False,
                    'error': 'STOCK_STILL_PENDING',
                    'pending_quantity': pending,
                    'message': f"Cannot mark stock cleared: {pending:,} units are still pending in the database. Please record customer collection, transfer, or stock adjustment first."
                }, status=status.HTTP_400_BAD_REQUEST)

            rec.status = 'RESOLVED'
            rec.resolved_at = timezone.now()
            rec.pending_quantity = 0
            rec.resolution_notes = request.data.get('notes', 'Stock verified physically cleared via inventory records.')
            rec.save(update_fields=['status', 'resolved_at', 'pending_quantity', 'resolution_notes', 'updated_at'])
            return Response({
                'success': True,
                'message': f'Stock for batch {rec.batch_number} verified as completely cleared and resolved.',
                'status': rec.status,
            })

        return Response({'success': False, 'message': f'Unsupported action: {action}'}, status=status.HTTP_400_BAD_REQUEST)


class ProductionBatchCreateQuotationAPIView(views.APIView):
    """
    POST /api/inventory/production-batches/<pk>/create-quotation/
    Generates and links a Quotation from a Custom Branded ProductionBatch.
    """
    permission_classes = [IsAdminRole]

    def post(self, request, pk):
        from decimal import Decimal
        from django.utils import timezone
        from chat.models import Quotation

        try:
            batch = ProductionBatch.objects.select_related('product', 'linked_customer', 'linked_quotation').get(pk=pk)
        except ProductionBatch.DoesNotExist:
            return Response({'success': False, 'error': 'Production batch not found.'}, status=status.HTTP_404_NOT_FOUND)

        if batch.linked_quotation and not request.data.get('force_new'):
            return Response({
                'success': True,
                'already_linked': True,
                'quotation_id': batch.linked_quotation.id,
                'quotation_number': batch.linked_quotation.quotation_number,
                'message': f'Batch {batch.batch_number} is already linked to Quotation {batch.linked_quotation.quotation_number}.',
                'batch': ProductionBatchSerializer(batch).data,
            })

        qty = int(batch.quantity_produced_units or 0)
        total_price = Decimal(str(batch.total_order_amount or 0))
        discount_amt = Decimal(str(batch.discount_amount or 0))
        taxable = max(Decimal('0.00'), total_price - discount_amt)
        gst_rate = Decimal(str(batch.gst_rate or 0))
        gst_amt = Decimal(str(batch.gst_amount or 0))
        half_rate = (gst_rate / Decimal('2')).quantize(Decimal('0.01'))
        half_tax = (gst_amt / Decimal('2')).quantize(Decimal('0.01'))
        final_amt = Decimal(str(batch.final_order_amount or (taxable + gst_amt)))

        client_label = batch.client_name or 'Custom Client'
        pkg_label = batch.package_name or (batch.product.name if batch.product else 'Custom Branded Package')
        qty_tier = (
            f"{qty} Units ({batch.total_boxes} Boxes × {batch.units_per_box}/box)"
            if (batch.total_boxes and batch.units_per_box)
            else f"{qty} Units"
        )

        specs_lines = []
        if batch.bottle_type or batch.bottle_size or batch.bottle_specification:
            specs_lines.append(f"Bottle: {batch.bottle_type} {batch.bottle_size} {batch.bottle_specification}".strip())
        if batch.cap_specification:
            specs_lines.append(f"Cap: {batch.cap_specification}")
        if batch.label_requirement:
            specs_lines.append(f"Label: {batch.label_requirement}")
        if batch.packaging_type or batch.carton_type or batch.packaging_requirement:
            specs_lines.append(f"Packaging: {batch.packaging_type} / {batch.carton_type} / {batch.packaging_requirement}".strip(' /'))
        if batch.printing_requirement:
            specs_lines.append(f"Printing: {batch.printing_requirement}")

        total_prod_cost = (Decimal(str(batch.unit_production_cost or 0)) * Decimal(str(qty))).quantize(Decimal('0.01'))

        quotation = Quotation.objects.create(
            title=f"{pkg_label} — {client_label}",
            status=request.data.get('status', 'published'),
            quotation_type='custom',
            product=batch.product,
            quantity_tier=qty_tier,
            unit_price=batch.selling_price_per_unit or Decimal('0.00'),
            total_price=total_price,
            discount_amount=discount_amt,
            additional_charges=batch.additional_charges or Decimal('0.00'),
            taxable_amount=taxable,
            gst_rate=gst_rate,
            cgst_rate=half_rate,
            sgst_rate=half_rate,
            cgst_amount=half_tax,
            sgst_amount=half_tax,
            total_tax=gst_amt,
            final_amount=final_amt,
            items_json=[{
                'name': pkg_label,
                'batch_code': batch.batch_number,
                'quantity': qty,
                'total_boxes': batch.total_boxes,
                'units_per_box': batch.units_per_box,
                'unit_price': float(batch.selling_price_per_unit or 0),
                'total_price': float(total_price),
                'gst_rate': float(gst_rate),
                'gst_amount': float(gst_amt),
                'final_amount': float(final_amt),
                'specs': ' | '.join(specs_lines),
            }],
            financial_snapshot={
                'source': 'custom_production_batch',
                'batch_id': batch.id,
                'batch_code': batch.batch_number,
                'client_name': client_label,
                'client_phone': batch.client_contact,
                'client_email': batch.client_email,
                'advance_paid': float(batch.amount_received or 0),
                'balance_due': float(max(Decimal('0.00'), final_amt - Decimal(str(batch.amount_received or 0)))),
                'total_production_cost': float(total_prod_cost),
            },
            notes="\n".join(specs_lines + ([f"Instructions: {batch.special_instructions}"] if batch.special_instructions else [])),
            published_at=timezone.now(),
        )

        batch.linked_quotation = quotation
        batch.save(update_fields=['linked_quotation'])

        return Response({
            'success': True,
            'quotation_id': quotation.id,
            'quotation_number': quotation.quotation_number,
            'message': f'Quotation {quotation.quotation_number} created and linked to {batch.batch_number}.',
            'batch': ProductionBatchSerializer(batch).data,
        }, status=status.HTTP_201_CREATED)


class NearExpiryStockAPIView(views.APIView):
    """
    GET /api/inventory/near-expiry-stock/
    Returns batches with remaining stock categorized into expired, <=10 days, <=15 days, <=30 days.
    """
    permission_classes = [IsAdminRole]

    def get(self, request):
        from django.utils import timezone

        today = timezone.now().date()
        category = (request.query_params.get('category') or 'all').strip().lower()
        product_id = (request.query_params.get('product_id') or '').strip()
        batch_q = (request.query_params.get('batch_code') or request.query_params.get('search') or '').strip()
        location = (request.query_params.get('location') or '').strip()

        qs = ProductionBatch.objects.filter(
            quantity_remaining_company__gt=0,
            expiry_date__isnull=False,
        ).select_related('product').order_by('expiry_date', '-created_at')

        if product_id.isdigit():
            qs = qs.filter(product_id=int(product_id))
        if batch_q:
            qs = qs.filter(Q(batch_number__icontains=batch_q) | Q(product__name__icontains=batch_q) | Q(client_name__icontains=batch_q))

        counts = {
            'expired': 0,
            'expiring_7': 0,
            'expiring_10': 0,
            'expiring_15': 0,
            'expiring_30': 0,
            'safe': 0,
            'total_at_risk_units': 0,
            'total_at_risk_peti': 0,
            'total_at_risk_value': 0.0,
        }
        items = []
        for b in qs:
            exp_dt = b.expiry_date
            if not exp_dt:
                continue
            loc_label = 'Central Plant'
            if location and location.lower() not in loc_label.lower():
                continue
            days_left = (exp_dt - today).days
            if days_left < 0:
                bucket = 'expired'
                counts['expired'] += 1
            elif days_left <= 7:
                bucket = 'expiring_7'
                counts['expiring_7'] += 1
            elif days_left <= 10:
                bucket = 'expiring_10'
                counts['expiring_10'] += 1
            elif days_left <= 15:
                bucket = 'expiring_15'
                counts['expiring_15'] += 1
            elif days_left <= 30:
                bucket = 'expiring_30'
                counts['expiring_30'] += 1
            else:
                bucket = 'safe'
                counts['safe'] += 1

            upb = max(1, int(b.units_per_box or 24))
            peti_rem = b.peti_remaining if b.peti_remaining else (b.quantity_remaining_company // upb)
            peti_prod = b.peti_produced if b.peti_produced else (b.quantity_produced_units // upb)
            peti_disp = b.peti_dispatched if b.peti_dispatched else max(0, peti_prod - peti_rem)

            unit_val = float(b.selling_price_per_unit or (b.product.price if b.product else 0) or 0)
            stock_val = round(unit_val * b.quantity_remaining_company, 2)
            if bucket != 'safe':
                counts['total_at_risk_units'] += b.quantity_remaining_company
                counts['total_at_risk_peti'] += peti_rem
                counts['total_at_risk_value'] = round(counts['total_at_risk_value'] + stock_val, 2)

            if category == 'at_risk' and bucket == 'safe':
                continue
            if category in ('expired', 'expiring_7', 'expiring_10', 'expiring_15', 'expiring_30') and bucket != category:
                continue

            items.append({
                'id': b.id,
                'batch_code': b.batch_number,
                'product_id': b.product_id,
                'product_name': b.product.name if b.product else (b.package_name or 'Custom Batch'),
                'sku': b.product.sku if b.product else '',
                'warehouse_location': loc_label,
                'manufacture_date': b.manufacture_date.isoformat() if b.manufacture_date else '',
                'units_per_box': upb,
                'peti_produced': peti_prod,
                'peti_dispatched': peti_disp,
                'peti_remaining': peti_rem,
                'quantity_produced': b.quantity_produced_units,
                'quantity_remaining': b.quantity_remaining_company,
                'expiry_date': exp_dt.isoformat(),
                'days_to_expiry': days_left,
                'bucket': bucket,
                'status': b.status,
                'stock_value': stock_val,
                'is_custom_batch': b.is_custom_batch,
                'notes': b.special_instructions,
            })

        return Response({
            'success': True,
            'counts': counts,
            'batches': items,
        })

    def post(self, request):
        from .services import evaluate_and_dispatch_batch_expiry_alerts
        dispatched = evaluate_and_dispatch_batch_expiry_alerts()
        return Response({
            'success': True,
            'dispatched_count': len(dispatched),
            'dispatched': dispatched,
        })


class NearExpiryStockClearanceAPIView(views.APIView):
    """
    POST /api/inventory/near-expiry-stock/<pk>/clearance/
    Authorized clearance / write-off with mandatory reason and ledger audit trail.
    Never silently deletes stock.
    """
    permission_classes = [IsAdminRole]

    def post(self, request, pk):
        from decimal import Decimal
        from django.db import transaction

        action = (request.data.get('action') or '').strip().upper()
        reason = (request.data.get('reason') or '').strip()
        qty = request.data.get('quantity')

        if action not in ('DISCOUNT_CLEARANCE', 'WRITE_OFF_EXPIRED', 'WRITE_OFF_DAMAGED'):
            return Response({'success': False, 'error': 'Invalid action. Use DISCOUNT_CLEARANCE, WRITE_OFF_EXPIRED, or WRITE_OFF_DAMAGED.'}, status=status.HTTP_400_BAD_REQUEST)
        if not reason:
            return Response({'success': False, 'error': 'A mandatory reason is required for stock clearance or write-off.'}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            try:
                batch = ProductionBatch.objects.select_for_update().select_related('product').get(pk=pk)
            except ProductionBatch.DoesNotExist:
                return Response({'success': False, 'error': 'Batch not found.'}, status=status.HTTP_404_NOT_FOUND)

            if action == 'DISCOUNT_CLEARANCE':
                discount_pct = request.data.get('discount_percent') or 0
                note_entry = f"[CLEARANCE {discount_pct}%] {reason} (by {request.user.username})"
                batch.special_instructions = f"{batch.special_instructions}\n{note_entry}".strip() if batch.special_instructions else note_entry
                batch.save(update_fields=['special_instructions'])
                InventoryTransactionLedger.objects.create(
                    product=batch.product,
                    production_batch=batch,
                    location_type='COMPANY_WAREHOUSE',
                    material_type='FINISHED_GOODS',
                    transaction_type='ADJUSTMENT',
                    quantity=Decimal('0.00'),
                    balance_after=Decimal(batch.quantity_remaining_company),
                    unit_cost_or_price=batch.unit_production_cost or Decimal('0.00'),
                    reference_type='EXPIRY_CLEARANCE',
                    reference_id=batch.batch_number,
                    notes=note_entry,
                    actor=request.user,
                )
                return Response({
                    'success': True,
                    'message': f'Clearance discount ({discount_pct}%) recorded for batch {batch.batch_number}.',
                    'batch': ProductionBatchSerializer(batch).data,
                })

            # Write-off
            try:
                write_off_qty = int(qty if qty is not None else batch.quantity_remaining_company)
            except (TypeError, ValueError):
                return Response({'success': False, 'error': 'Invalid write-off quantity.'}, status=status.HTTP_400_BAD_REQUEST)

            if write_off_qty <= 0 or write_off_qty > batch.quantity_remaining_company:
                return Response({
                    'success': False,
                    'error': f'Write-off quantity must be between 1 and {batch.quantity_remaining_company}.',
                }, status=status.HTTP_400_BAD_REQUEST)

            upb = max(1, int(batch.units_per_box or 24))
            peti_wo = write_off_qty // upb if (write_off_qty >= upb and upb > 0) else 0
            batch.quantity_remaining_company -= write_off_qty
            if peti_wo > 0:
                batch.peti_remaining = max(0, (batch.peti_remaining or 0) - peti_wo)
            if action == 'WRITE_OFF_EXPIRED':
                batch.quantity_expired = (batch.quantity_expired or 0) + write_off_qty
                batch.peti_expired = (batch.peti_expired or 0) + peti_wo
                if batch.quantity_remaining_company == 0:
                    batch.status = 'EXPIRED'
            else:
                batch.quantity_damaged = (batch.quantity_damaged or 0) + write_off_qty
                batch.peti_damaged = (batch.peti_damaged or 0) + peti_wo
            note_entry = f"[{action} -{write_off_qty} units] {reason} (by {request.user.username})"
            batch.special_instructions = f"{batch.special_instructions}\n{note_entry}".strip() if batch.special_instructions else note_entry
            batch.save(update_fields=['quantity_remaining_company', 'quantity_expired', 'quantity_damaged', 'peti_remaining', 'peti_expired', 'peti_damaged', 'status', 'special_instructions'])

            if batch.product:
                batch.product.stock = max(0, (batch.product.stock or 0) - write_off_qty)
                batch.product.save(update_fields=['stock'])

            ledger_type = 'EXPIRED' if action == 'WRITE_OFF_EXPIRED' else 'DAMAGE'
            InventoryTransactionLedger.objects.create(
                product=batch.product,
                production_batch=batch,
                location_type='COMPANY_WAREHOUSE',
                material_type='FINISHED_GOODS',
                transaction_type=ledger_type,
                quantity=-Decimal(write_off_qty),
                balance_after=Decimal(batch.quantity_remaining_company),
                unit_cost_or_price=batch.unit_production_cost or Decimal('0.00'),
                reference_type='EXPIRY_WRITE_OFF',
                reference_id=batch.batch_number,
                notes=note_entry,
                actor=request.user,
            )

            return Response({
                'success': True,
                'message': f'Wrote off {write_off_qty} units from batch {batch.batch_number} ({ledger_type}).',
                'batch': ProductionBatchSerializer(batch).data,
            })


class StockMovementAPIView(views.APIView):
    """
    POST /api/inventory/stock-movement/
    Simple employee-friendly Stock In (Product Aaya) and Stock Out (Product Gaya) endpoint.
    Supports Peti/Box or Individual Units for Products and Raw Materials.
    Prevents negative stock unless allow_negative=True by super_admin/admin.
    """
    def get_permissions(self):
        return [IsStockManagerOrAdmin()]

    def post(self, request):
        from decimal import Decimal
        from django.db import transaction
        from accounts.permissions import check_granular_permission
        from products.models import Product

        if not check_granular_permission(request.user, 'inventory', 'edit'):
            return Response(
                {'error': "Permission Denied: Missing 'inventory:edit' privilege."},
                status=status.HTTP_403_FORBIDDEN,
            )

        movement_type = (request.data.get('movement_type') or '').strip().upper()
        entity_type = (request.data.get('entity_type') or 'PRODUCT').strip().upper()
        entity_id = request.data.get('entity_id')
        unit_mode = (request.data.get('unit_mode') or 'PETI').strip().upper()
        reason = (request.data.get('reason') or '').strip()
        supplier_name = (request.data.get('supplier_name') or '').strip()
        reference = (request.data.get('reference') or '').strip()
        notes = (request.data.get('notes') or '').strip()
        allow_negative = bool(request.data.get('allow_negative', False))

        if movement_type not in ('STOCK_IN', 'STOCK_OUT'):
            return Response({'success': False, 'error': 'movement_type must be STOCK_IN or STOCK_OUT.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            raw_qty = Decimal(str(request.data.get('quantity') or 0))
        except Exception:
            raw_qty = Decimal('0')
        if raw_qty <= 0:
            return Response({'success': False, 'error': 'Quantity must be greater than zero.'}, status=status.HTTP_400_BAD_REQUEST)

        if movement_type == 'STOCK_OUT' and not reason:
            return Response({'success': False, 'error': 'Please select a reason for issuing/removing stock.'}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            if entity_type == 'RAW_MATERIAL':
                try:
                    rm = RawMaterial.objects.select_for_update().get(pk=entity_id)
                except RawMaterial.DoesNotExist:
                    return Response({'success': False, 'error': 'Raw material not found.'}, status=status.HTTP_404_NOT_FOUND)

                prev_stock = Decimal(str(rm.current_stock or 0))
                if movement_type == 'STOCK_OUT' and raw_qty > prev_stock and not allow_negative:
                    return Response({
                        'success': False,
                        'error': f'Insufficient stock for {rm.name}. Available: {prev_stock}, requested: {raw_qty}.',
                    }, status=status.HTTP_400_BAD_REQUEST)

                delta = raw_qty if movement_type == 'STOCK_IN' else -raw_qty
                new_stock = prev_stock + delta
                rm.current_stock = new_stock
                rm.save(update_fields=['current_stock'])

                ledger = InventoryTransactionLedger.objects.create(
                    transaction_type='PURCHASE_IN' if movement_type == 'STOCK_IN' else 'ADJUSTMENT',
                    material_type='RAW_MATERIAL',
                    location_type='COMPANY_WAREHOUSE',
                    raw_material=rm,
                    quantity=delta,
                    balance_after=new_stock,
                    unit_cost_or_price=Decimal(str(request.data.get('unit_cost') or rm.unit_cost or 0)),
                    reference_type='STOCK_MOVEMENT',
                    reference_id=reference or supplier_name or movement_type,
                    notes=f"[{movement_type}] {reason} {supplier_name} {notes}".strip(),
                    actor=request.user,
                )
                return Response({
                    'success': True,
                    'entity_type': 'RAW_MATERIAL',
                    'entity_name': rm.name,
                    'previous_stock': float(prev_stock),
                    'new_stock': float(new_stock),
                    'quantity_change': float(delta),
                    'ledger_id': ledger.id,
                    'message': f"{rm.name}: {prev_stock} -> {new_stock}",
                })

            # PRODUCT (Finished Goods — supports Peti/Box or Bottle units)
            try:
                prod = Product.objects.select_for_update().get(pk=entity_id)
            except Product.DoesNotExist:
                return Response({'success': False, 'error': 'Product not found.'}, status=status.HTTP_404_NOT_FOUND)

            # Allow Admin to update/configure units_per_case on the product record if passed
            custom_upb = request.data.get('units_per_case') or request.data.get('units_per_box') or request.data.get('units_per_peti')
            if custom_upb is not None and str(custom_upb).strip() != '':
                try:
                    parsed_upb = int(custom_upb)
                    if parsed_upb > 0 and parsed_upb != prod.units_per_case:
                        prod.units_per_case = parsed_upb
                        prod.save(update_fields=['units_per_case'])
                except (ValueError, TypeError):
                    pass

            upb = max(1, int(prod.units_per_case or 24))
            unit_qty = int(Decimal(str(raw_qty))) * upb if unit_mode == 'PETI' else int(Decimal(str(raw_qty)))
            prev_stock = int(prod.stock or 0)
            prev_peti = prev_stock // upb

            if movement_type == 'STOCK_OUT' and unit_qty > prev_stock and not allow_negative:
                return Response({
                    'success': False,
                    'error': f'Insufficient stock for {prod.name}. Available: {prev_peti} Peti ({prev_stock} units), requested: {int(Decimal(str(raw_qty)))} {unit_mode} ({unit_qty} units).',
                }, status=status.HTTP_400_BAD_REQUEST)

            delta = unit_qty if movement_type == 'STOCK_IN' else -unit_qty
            new_stock = prev_stock + delta
            new_peti = new_stock // upb
            prod.stock = new_stock
            prod.save(update_fields=['stock'])

            ledger = InventoryTransactionLedger.objects.create(
                transaction_type='PURCHASE_IN' if movement_type == 'STOCK_IN' else 'ADJUSTMENT',
                material_type='FINISHED_GOODS',
                location_type='COMPANY_WAREHOUSE',
                product=prod,
                quantity=Decimal(delta),
                balance_after=Decimal(new_stock),
                unit_cost_or_price=Decimal(str(request.data.get('unit_cost') or prod.carton_price or prod.price or 0)),
                reference_type='STOCK_MOVEMENT',
                reference_id=reference or supplier_name or movement_type,
                notes=f"[{movement_type} {raw_qty} {unit_mode} @ {upb}/Peti] {reason} {supplier_name} {notes}".strip(),
                actor=request.user,
            )
            return Response({
                'success': True,
                'entity_type': 'PRODUCT',
                'entity_name': prod.name,
                'units_per_peti': upb,
                'previous_stock': prev_stock,
                'new_stock': new_stock,
                'previous_peti': prev_peti,
                'new_peti': new_peti,
                'quantity_change': delta,
                'ledger_id': ledger.id,
                'message': f"{prod.name}: {prev_peti} Peti -> {new_peti} Peti ({prev_stock} -> {new_stock} units @ {upb}/Peti)",
            })


class DailyBusinessRegisterAPIView(views.APIView):
    """
    GET /api/inventory/daily-register/
    Unified chronological ERP Daily Business Register & Daily Closing Summary.
    Supports today, yesterday, last_7_days, last_30_days, this_month, previous_month, custom, or specific date.
    """
    permission_classes = [IsAdminRole]

    def get(self, request):
        from datetime import date, timedelta
        from decimal import Decimal
        from django.utils import timezone
        from billing.models import PaymentTransaction
        from suppliers.models import PurchaseOrder
        from orders.models import Order

        today = timezone.now().date()
        period = (request.query_params.get('period') or 'today').strip().lower()
        date_str = (request.query_params.get('date') or '').strip()
        start_str = (request.query_params.get('start_date') or '').strip()
        end_str = (request.query_params.get('end_date') or '').strip()
        tx_filter = (request.query_params.get('tx_type') or 'all').strip().upper()
        search_q = (request.query_params.get('search') or '').strip().lower()

        start_date = today
        end_date = today
        if date_str:
            try:
                start_date = end_date = date.fromisoformat(date_str)
            except Exception:
                pass
        elif period == 'yesterday':
            start_date = end_date = today - timedelta(days=1)
        elif period == 'last_7_days':
            start_date = today - timedelta(days=6)
        elif period == 'last_30_days':
            start_date = today - timedelta(days=29)
        elif period == 'this_month':
            start_date = today.replace(day=1)
        elif period in ('previous_month', 'last_month'):
            first_this = today.replace(day=1)
            end_date = first_this - timedelta(days=1)
            start_date = end_date.replace(day=1)
        elif period == 'custom' and start_str and end_str:
            try:
                start_date = date.fromisoformat(start_str)
                end_date = date.fromisoformat(end_str)
            except Exception:
                pass

        entries = []

        # 1. Inventory Ledger Movements
        ledger_qs = InventoryTransactionLedger.objects.filter(
            timestamp__date__gte=start_date,
            timestamp__date__lte=end_date,
        ).select_related('product', 'raw_material', 'production_batch', 'actor').order_by('-timestamp')

        stock_in_units = Decimal('0.00')
        rm_consumed = Decimal('0.00')
        dispatched_units = Decimal('0.00')
        wastage_units = Decimal('0.00')

        for l in ledger_qs:
            q = Decimal(str(l.quantity or 0))
            t = (l.transaction_type or '').upper()
            if t in ('PURCHASE_IN', 'RETURN') and q > 0:
                stock_in_units += q
            elif t == 'PRODUCTION_CONSUMPTION':
                rm_consumed += abs(q)
            elif t in ('STOCK_TRANSFER_OUT', 'DISPATCH'):
                dispatched_units += abs(q)
            elif t in ('DAMAGE', 'EXPIRY', 'WASTAGE') or (t == 'ADJUSTMENT' and q < 0):
                wastage_units += abs(q)

            item_name = l.product.name if l.product else (l.raw_material.name if l.raw_material else 'Item')
            entries.append({
                'tx_id': l.transaction_id or f'LED-{l.id}',
                'timestamp': l.timestamp.isoformat() if l.timestamp else '',
                'date': l.timestamp.strftime('%d %b %Y') if l.timestamp else '',
                'time': l.timestamp.strftime('%I:%M %p') if l.timestamp else '',
                'category': 'INVENTORY',
                'tx_type': t,
                'item': item_name,
                'quantity': float(q),
                'unit': l.raw_material.unit_of_measure if l.raw_material else 'units',
                'batch_code': l.production_batch.batch_number if l.production_batch else '',
                'reference': l.reference_id or l.reference_type or '',
                'amount': float((Decimal(str(l.unit_cost_or_price or 0)) * abs(q)).quantize(Decimal('0.01'))),
                'actor': l.actor.username if l.actor else 'System',
                'notes': l.notes or '',
                'status': 'RECORDED',
            })

        # 2. Payments Received
        pay_qs = PaymentTransaction.objects.filter(
            payment_date__date__gte=start_date,
            payment_date__date__lte=end_date,
        ).select_related('invoice', 'received_by').order_by('-payment_date')

        payments_total = Decimal('0.00')
        for p in pay_qs:
            amt = Decimal(str(p.amount_paid or 0))
            if (p.payment_status or '').upper() in ('COMPLETED', 'CONFIRMED', 'VERIFIED', 'APPROVED', 'PAID'):
                payments_total += amt
            entries.append({
                'tx_id': p.transaction_number or f'PAY-{p.id}',
                'timestamp': p.payment_date.isoformat() if p.payment_date else '',
                'date': p.payment_date.strftime('%d %b %Y') if p.payment_date else '',
                'time': p.payment_date.strftime('%I:%M %p') if p.payment_date else '',
                'category': 'PAYMENT',
                'tx_type': f'PAYMENT_{p.payment_method or "CASH"}',
                'item': f'Invoice #{p.invoice_id}' if p.invoice_id else 'Order Payment',
                'quantity': 1,
                'unit': p.payment_method or 'INR',
                'batch_code': '',
                'reference': p.reference_number or p.transaction_number or '',
                'amount': float(amt),
                'actor': p.received_by.username if p.received_by else 'System',
                'notes': p.notes or '',
                'status': p.payment_status or 'COMPLETED',
            })

        # 3. Expenses
        exp_qs = Expense.objects.filter(
            paid_date__gte=start_date,
            paid_date__lte=end_date,
        ).select_related('recorded_by').order_by('-created_at')
        expenses_total = Decimal('0.00')
        for ex in exp_qs:
            amt = Decimal(str(ex.amount or 0))
            expenses_total += amt
            entries.append({
                'tx_id': ex.expense_number or f'EXP-{ex.id}',
                'timestamp': ex.created_at.isoformat() if ex.created_at else str(ex.paid_date),
                'date': ex.paid_date.strftime('%d %b %Y') if ex.paid_date else '',
                'time': ex.created_at.strftime('%I:%M %p') if ex.created_at else '',
                'category': 'EXPENSE',
                'tx_type': f'EXPENSE_{(ex.category or "GENERAL").upper()}',
                'item': ex.description or ex.category or 'Expense',
                'quantity': 1,
                'unit': ex.payment_method or 'INR',
                'batch_code': '',
                'reference': ex.expense_number or '',
                'amount': float(amt),
                'actor': ex.recorded_by.username if ex.recorded_by else 'Admin',
                'notes': ex.description or '',
                'status': 'PAID',
            })

        # 4. Purchases
        po_qs = PurchaseOrder.objects.filter(
            created_at__date__gte=start_date,
            created_at__date__lte=end_date,
        ).select_related('supplier', 'created_by').order_by('-created_at')
        purchases_total = Decimal('0.00')
        for po in po_qs:
            amt = Decimal(str(po.total_amount or 0))
            purchases_total += amt
            entries.append({
                'tx_id': po.po_number or f'PO-{po.id}',
                'timestamp': po.created_at.isoformat() if po.created_at else '',
                'date': po.created_at.strftime('%d %b %Y') if po.created_at else '',
                'time': po.created_at.strftime('%I:%M %p') if po.created_at else '',
                'category': 'PURCHASE',
                'tx_type': 'PURCHASE_ORDER',
                'item': po.supplier.name if po.supplier else 'Supplier PO',
                'quantity': 1,
                'unit': 'PO',
                'batch_code': '',
                'reference': po.po_number or '',
                'amount': float(amt),
                'actor': po.created_by.username if po.created_by else 'Admin',
                'notes': getattr(po, 'notes', '') or '',
                'status': po.status or 'PENDING',
            })

        batches_qs = ProductionBatch.objects.filter(manufacture_date__gte=start_date, manufacture_date__lte=end_date)
        std_peti = sum(int(b.peti_produced or 0) for b in batches_qs.filter(is_custom_batch=False))
        cust_peti = sum(int(b.peti_produced or 0) for b in batches_qs.filter(is_custom_batch=True))

        orders_booked = float(
            Order.objects.filter(created_at__date__gte=start_date, created_at__date__lte=end_date)
            .exclude(status__in=['cancelled', 'rejected'])
            .aggregate(t=Sum('grand_total'))['t'] or 0
        )
        sales_fulfilled = float(
            Order.objects.filter(created_at__date__gte=start_date, created_at__date__lte=end_date, status='delivered')
            .aggregate(t=Sum('grand_total'))['t'] or 0
        )

        if tx_filter != 'ALL':
            entries = [e for e in entries if e['category'] == tx_filter or e['tx_type'] == tx_filter]
        if search_q:
            entries = [
                e for e in entries
                if search_q in (e['tx_id'] or '').lower()
                or search_q in (e['item'] or '').lower()
                or search_q in (e['batch_code'] or '').lower()
                or search_q in (e['notes'] or '').lower()
                or search_q in (e['reference'] or '').lower()
            ]

        entries.sort(key=lambda x: x['timestamp'], reverse=True)

        return Response({
            'success': True,
            'start_date': str(start_date),
            'end_date': str(end_date),
            'closing_summary': {
                'stock_in_units': float(stock_in_units),
                'raw_material_consumed': float(rm_consumed),
                'dispatched_units': float(dispatched_units),
                'wastage_damage_units': float(wastage_units),
                'standard_peti_produced': std_peti,
                'custom_peti_produced': cust_peti,
                'total_peti_produced': std_peti + cust_peti,
                'sales_booked': orders_booked,
                'sales_fulfilled': sales_fulfilled,
                'payments_received': float(payments_total),
                'purchases_total': float(purchases_total),
                'expenses_total': float(expenses_total),
                'gross_profit': round(sales_fulfilled - float(purchases_total), 2),
                'net_profit': round(sales_fulfilled - float(purchases_total) - float(expenses_total), 2),
            },
            'count': len(entries),
            'entries': entries[:200],
        })






