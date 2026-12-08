from django.db.models import Q
from django.shortcuts import get_object_or_404

from rest_framework.views import APIView
from rest_framework.response import Response

from accounts.permissions import IsAdminRole

from .models import Supplier
from .serializers import SupplierSerializer


# =====================================================
# SUPPLIER LIST + CREATE
# =====================================================

class SupplierListCreateView(APIView):

    permission_classes = [
        IsAdminRole
    ]

    def get(self, request):

        queryset = Supplier.objects.all()

        search = request.query_params.get(
            "search",
            ""
        ).strip()

        status_filter = request.query_params.get(
            "status",
            ""
        ).strip()

        category = request.query_params.get(
            "category",
            ""
        ).strip()

        if search:

            queryset = queryset.filter(

                Q(name__icontains=search)

                |

                Q(contact__icontains=search)

                |

                Q(phone__icontains=search)

                |

                Q(email__icontains=search)

                |

                Q(city__icontains=search)

                |

                Q(gst__icontains=search)

            )

        if status_filter:

            queryset = queryset.filter(
                status=status_filter
            )

        if category:

            queryset = queryset.filter(
                category=category
            )

        serializer = SupplierSerializer(
            queryset,
            many=True,
        )

        return Response({

            "success": True,

            "count": queryset.count(),

            "suppliers": serializer.data,

        })

    def post(self, request):

        serializer = SupplierSerializer(
            data=request.data,
        )

        if not serializer.is_valid():

            return Response({

                "success": False,

                "errors": serializer.errors,

            }, status=400)

        supplier = serializer.save()

        return Response({

            "success": True,

            "message": "Supplier created successfully.",

            "supplier": SupplierSerializer(
                supplier
            ).data,

        }, status=201)


# =====================================================
# SUPPLIER DETAIL
# =====================================================

class SupplierDetailView(APIView):

    permission_classes = [
        IsAdminRole
    ]

    def get(self, request, pk):

        supplier = get_object_or_404(
            Supplier,
            pk=pk,
        )

        return Response({

            "success": True,

            "supplier": SupplierSerializer(
                supplier
            ).data

        })

    def patch(self, request, pk):

        supplier = get_object_or_404(
            Supplier,
            pk=pk,
        )

        serializer = SupplierSerializer(

            supplier,

            data=request.data,

            partial=True,

        )

        if not serializer.is_valid():

            return Response({

                "success": False,

                "errors": serializer.errors,

            }, status=400)

        serializer.save()

        return Response({

            "success": True,

            "message": "Supplier updated successfully.",

            "supplier": serializer.data,

        })

    def delete(self, request, pk):

        supplier = get_object_or_404(
            Supplier,
            pk=pk,
        )

        supplier.delete()

        return Response({

            "success": True,

            "message": "Supplier deleted successfully.",

        })


# =====================================================
# SUPPLIER STATS
# =====================================================

class SupplierStatsView(APIView):

    permission_classes = [
        IsAdminRole
    ]

    def get(self, request):
        from decimal import Decimal
        from django.db.models import Sum
        from .models import PurchaseOrder

        total = Supplier.objects.count()
        active = Supplier.objects.filter(status="Active").count()
        inactive = Supplier.objects.filter(status="Inactive").count()

        po_qs = PurchaseOrder.objects.exclude(status="CANCELLED")
        po_count = po_qs.count()
        pending_po_count = po_qs.filter(status__in=["DRAFT", "ORDERED", "PARTIALLY_RECEIVED"]).count()
        total_po_amount = Decimal(str(po_qs.aggregate(t=Sum("grand_total"))["t"] or 0))
        total_paid = Decimal(str(po_qs.aggregate(t=Sum("amount_paid"))["t"] or 0))
        pending_payment_total = max(Decimal("0.00"), total_po_amount - total_paid)

        return Response({
            "success": True,
            "stats": {
                "total_suppliers": total,
                "active_suppliers": active,
                "inactive_suppliers": inactive,
                "purchase_orders_count": po_count,
                "pending_purchase_orders": pending_po_count,
                "pending_payment_total": float(pending_payment_total.quantize(Decimal("0.01"))),
            }
        })


def _serialize_po(po):
    from decimal import Decimal
    items = []
    for it in po.items.select_related("raw_material").all():
        qty_d = Decimal(str(it.quantity or 0))
        rec_d = Decimal(str(it.received_quantity or 0))
        items.append({
            "id": it.id,
            "raw_material_id": it.raw_material_id,
            "raw_material_name": it.raw_material.name,
            "unit_of_measure": it.raw_material.unit_of_measure,
            "quantity": float(qty_d),
            "received_quantity": float(rec_d),
            "remaining_quantity": float(max(Decimal("0.00"), qty_d - rec_d)),
            "unit_price": float(it.unit_price),
            "total_price": float(it.total_price),
        })
    gt = Decimal(str(po.grand_total or 0))
    ap = Decimal(str(po.amount_paid or 0))
    return {
        "id": po.id,
        "po_number": po.po_number,
        "supplier_id": po.supplier_id,
        "supplier_name": po.supplier.name,
        "status": po.status,
        "total_amount": float(po.total_amount),
        "tax_amount": float(po.tax_amount),
        "grand_total": float(gt),
        "amount_paid": float(ap),
        "outstanding_amount": float(max(Decimal("0.00"), gt - ap)),
        "order_date": po.order_date.isoformat() if po.order_date else None,
        "received_date": po.received_date.isoformat() if po.received_date else None,
        "notes": po.notes,
        "has_invoice": bool(po.invoice_file),
        "items": items,
    }


class PurchaseOrderListCreateView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request):
        from .models import PurchaseOrder
        qs = PurchaseOrder.objects.select_related("supplier").prefetch_related("items__raw_material").order_by("-created_at")
        sup_id = request.query_params.get("supplier_id")
        if sup_id:
            qs = qs.filter(supplier_id=sup_id)
        return Response({"success": True, "purchase_orders": [_serialize_po(po) for po in qs]})

    def post(self, request):
        from decimal import Decimal
        from django.db import transaction
        from django.utils import timezone
        from .models import PurchaseOrder, PurchaseOrderItem
        from inventory.models import RawMaterial

        supplier_id = request.data.get("supplier_id") or request.data.get("supplier")
        supplier = get_object_or_404(Supplier, pk=supplier_id)
        items_data = request.data.get("items") or []
        if not items_data:
            return Response({"success": False, "message": "At least one raw material line item is required."}, status=400)

        tax_amount = Decimal(str(request.data.get("tax_amount") or 0))
        notes = str(request.data.get("notes") or "").strip()

        with transaction.atomic():
            po_num = request.data.get("po_number") or f"PO-{timezone.now().strftime('%Y%m%d%H%M%S')}"
            po = PurchaseOrder.objects.create(
                po_number=po_num,
                supplier=supplier,
                tax_amount=tax_amount,
                status="ORDERED",
                notes=notes,
                created_by=request.user,
            )
            subtotal = Decimal("0.00")
            for row in items_data:
                rm = get_object_or_404(RawMaterial, pk=row.get("raw_material_id"))
                qty = Decimal(str(row.get("quantity") or 0))
                price = Decimal(str(row.get("unit_price") if row.get("unit_price") is not None else rm.unit_cost))
                if qty <= 0:
                    raise ValueError("Line item quantity must be positive.")
                line_total = (qty * price).quantize(Decimal("0.01"))
                subtotal += line_total
                PurchaseOrderItem.objects.create(
                    purchase_order=po,
                    raw_material=rm,
                    quantity=qty,
                    unit_price=price,
                    total_price=line_total,
                )
            po.total_amount = subtotal
            po.grand_total = (subtotal + tax_amount).quantize(Decimal("0.01"))
            po.save(update_fields=["total_amount", "grand_total"])

        return Response({"success": True, "purchase_order": _serialize_po(po)}, status=201)


class PurchaseOrderStatusView(APIView):
    permission_classes = [IsAdminRole]

    def post(self, request, pk):
        from .models import PurchaseOrder
        po = get_object_or_404(PurchaseOrder, pk=pk)
        new_status = str(request.data.get("status") or "").strip().upper()
        if new_status not in ("DRAFT", "ORDERED", "CANCELLED"):
            return Response({"success": False, "message": "Invalid PO status."}, status=400)
        po.status = new_status
        po.save(update_fields=["status"])
        return Response({"success": True, "purchase_order": _serialize_po(po)})


class PurchaseOrderReceiveView(APIView):
    permission_classes = [IsAdminRole]

    def post(self, request, pk):
        from decimal import Decimal
        from django.db import transaction
        from django.utils import timezone
        from .models import PurchaseOrder, PurchaseOrderItem
        from inventory.models import RawMaterial, InventoryTransactionLedger

        items_payload = request.data.get("items") or []
        with transaction.atomic():
            po = PurchaseOrder.objects.select_for_update().filter(pk=pk).first()
            if not po:
                return Response({"success": False, "message": "Purchase order not found."}, status=404)
            if po.status == "CANCELLED":
                return Response({"success": False, "message": "Cannot receive a cancelled PO."}, status=400)

            if "invoice_file" in request.FILES:
                po.invoice_file = request.FILES["invoice_file"]

            recv_map = {int(r["item_id"]): Decimal(str(r.get("received_quantity") or 0)) for r in items_payload if r.get("item_id")}
            any_received = False
            for item in po.items.select_for_update().select_related("raw_material"):
                qty_now = recv_map.get(item.id, Decimal("0.00")) if recv_map else max(Decimal("0.00"), item.quantity - item.received_quantity)
                if qty_now <= 0:
                    continue
                remaining = item.quantity - item.received_quantity
                if qty_now > remaining:
                    return Response({"success": False, "message": f"Cannot receive {qty_now} > remaining {remaining} for {item.raw_material.name}."}, status=400)
                item.received_quantity += qty_now
                item.save(update_fields=["received_quantity"])

                rm = RawMaterial.objects.select_for_update().get(pk=item.raw_material_id)
                rm.current_stock = Decimal(str(rm.current_stock or 0)) + qty_now
                rm.save(update_fields=["current_stock"])

                InventoryTransactionLedger.objects.create(
                    material_type="RAW_MATERIAL",
                    raw_material=rm,
                    transaction_type="PURCHASE_IN",
                    quantity=qty_now,
                    balance_after=rm.current_stock,
                    unit_cost_or_price=item.unit_price,
                    reference_type="PURCHASE_ORDER",
                    reference_id=po.po_number,
                    actor=request.user,
                    notes=f"[PO RECEIVE {po.po_number}] {po.supplier.name}: +{qty_now} {rm.unit_of_measure}",
                )
                any_received = True

            if not any_received:
                return Response({"success": False, "message": "No valid positive quantities to receive."}, status=400)

            all_done = all(it.received_quantity >= it.quantity for it in po.items.all())
            po.status = "RECEIVED" if all_done else "PARTIALLY_RECEIVED"
            po.received_date = timezone.now().date()
            po.save(update_fields=["status", "received_date", "invoice_file"])

        return Response({"success": True, "purchase_order": _serialize_po(po)})


class PurchaseOrderPaymentView(APIView):
    permission_classes = [IsAdminRole]

    def post(self, request, pk):
        from decimal import Decimal
        from django.db import transaction
        from django.utils import timezone
        from .models import PurchaseOrder, SupplierPayment
        from inventory.models import Expense

        amount = Decimal(str(request.data.get("amount") or 0))
        method = str(request.data.get("payment_method") or "BANK_TRANSFER").strip().upper()
        ref = str(request.data.get("reference_number") or "").strip()
        notes = str(request.data.get("notes") or "").strip()

        if amount <= 0:
            return Response({"success": False, "message": "Payment amount must be greater than zero."}, status=400)

        with transaction.atomic():
            po = PurchaseOrder.objects.select_for_update().filter(pk=pk).first()
            if not po:
                return Response({"success": False, "message": "Purchase order not found."}, status=404)
            outstanding = max(Decimal("0.00"), Decimal(str(po.grand_total or 0)) - Decimal(str(po.amount_paid or 0)))
            if amount > outstanding:
                return Response({"success": False, "message": f"Payment ₹{amount} exceeds PO outstanding ₹{outstanding}."}, status=400)

            pay = SupplierPayment.objects.create(
                supplier=po.supplier,
                purchase_order=po,
                amount=amount,
                payment_method=method,
                reference_number=ref,
                notes=notes,
                recorded_by=request.user,
            )
            po.amount_paid = Decimal(str(po.amount_paid or 0)) + amount
            po.save(update_fields=["amount_paid"])

            Expense.objects.create(
                category="RAW_MATERIAL",
                amount=amount,
                description=f"Supplier Payment ({po.po_number} - {po.supplier.name}) {notes}".strip(),
                payment_method=method,
                paid_date=timezone.now().date(),
                recorded_by=request.user,
            )

        return Response({
            "success": True,
            "payment_id": pay.id,
            "purchase_order": _serialize_po(po),
        }, status=201)


class SupplierLedgerView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request, pk):
        from decimal import Decimal
        from .models import PurchaseOrder, SupplierPayment

        sup = get_object_or_404(Supplier, pk=pk)
        pos = PurchaseOrder.objects.filter(supplier=sup).exclude(status="CANCELLED").prefetch_related("items__raw_material")
        payments = SupplierPayment.objects.filter(supplier=sup).select_related("purchase_order", "recorded_by")
        total_billed = sum((po.grand_total for po in pos), Decimal("0.00"))
        total_paid = sum((p.amount for p in payments), Decimal("0.00"))
        return Response({
            "success": True,
            "supplier_id": sup.id,
            "supplier_name": sup.name,
            "total_billed": float(total_billed),
            "total_paid": float(total_paid),
            "outstanding_balance": float(max(Decimal("0.00"), total_billed - total_paid)),
            "purchase_orders": [_serialize_po(po) for po in pos],
            "payments": [
                {
                    "id": p.id,
                    "po_number": p.purchase_order.po_number if p.purchase_order else "",
                    "amount": float(p.amount),
                    "payment_method": p.payment_method,
                    "reference_number": p.reference_number,
                    "payment_date": p.payment_date.isoformat(),
                    "notes": p.notes,
                }
                for p in payments
            ],
        })