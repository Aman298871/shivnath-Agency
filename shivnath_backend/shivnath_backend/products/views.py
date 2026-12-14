from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from rest_framework.permissions import AllowAny
from accounts.permissions import IsAdminRole, IsSuperAdminRole, IsProductMasterAdmin, IsStockManagerOrAdmin

from .models import Product, ProductCategory, ProductionRecipeBOM, ProductionRecipeBOMItem, ProductStockThreshold
from .serializers import (
    ProductSerializer,
    ProductCategorySerializer,
    ProductionRecipeBOMSerializer,
    ProductionRecipeBOMItemSerializer,
    ProductStockThresholdSerializer,
)
from inventory.models import RawMaterial


# =====================================================
# CATEGORY LIST + CREATE
# =====================================================

class CategoryListCreateView(APIView):
    def get_permissions(self):
        if self.request.method == "GET":
            return [AllowAny()]
        return [IsProductMasterAdmin()]

    def get(self, request):
        tree_only = request.query_params.get("tree", "").lower() in ["true", "1"]
        active_only = request.query_params.get("active_only", "").lower() in ["true", "1"]
        include_inactive = request.query_params.get("include_inactive", "").lower() in ["true", "1"]
        has_active_products = request.query_params.get("has_active_products", "").lower() in ["true", "1"]

        queryset = ProductCategory.objects.all().order_by("order", "name")
        if active_only or not include_inactive:
            queryset = queryset.filter(is_active=True)

        if tree_only:
            # Return top-level categories which nest their children
            root_categories = queryset.filter(parent__isnull=True)
            serializer = ProductCategorySerializer(root_categories, many=True, context={"request": request})
            data = serializer.data
            if has_active_products:
                data = [c for c in data if (c.get('product_count', 0) > 0)]
        else:
            serializer = ProductCategorySerializer(queryset, many=True, context={"request": request})
            data = serializer.data
            if has_active_products:
                data = [c for c in data if (c.get('product_count', 0) > 0)]

        return Response({
            "success": True,
            "count": len(data),
            "categories": data,
        })

    def post(self, request):
        serializer = ProductCategorySerializer(data=request.data, context={"request": request})
        if not serializer.is_valid():
            return Response({"success": False, "errors": serializer.errors}, status=400)
        category = serializer.save()
        return Response({
            "success": True,
            "message": "Category created successfully.",
            "category": ProductCategorySerializer(category, context={"request": request}).data,
        }, status=201)


class CategoryDetailView(APIView):
    def get_permissions(self):
        if self.request.method == "GET":
            return [AllowAny()]
        return [IsProductMasterAdmin()]

    def get(self, request, pk):
        category = get_object_or_404(ProductCategory, pk=pk)
        return Response({
            "success": True,
            "category": ProductCategorySerializer(category, context={"request": request}).data,
        })

    def patch(self, request, pk):
        category = get_object_or_404(ProductCategory, pk=pk)
        serializer = ProductCategorySerializer(category, data=request.data, partial=True, context={"request": request})
        if not serializer.is_valid():
            return Response({"success": False, "errors": serializer.errors}, status=400)
        updated = serializer.save()
        return Response({
            "success": True,
            "message": "Category updated successfully.",
            "category": ProductCategorySerializer(updated, context={"request": request}).data,
        })

    def delete(self, request, pk):
        category = get_object_or_404(ProductCategory, pk=pk)
        has_children = category.children.filter(is_active=True).exists()
        has_products = category.products.exists()

        if has_children or has_products:
            return Response({
                "success": False,
                "error": "cannot_delete_with_dependencies",
                "message": (
                    "This category has active children or assigned products. "
                    "Archive it, reassign products, or delete children first."
                ),
                "children_count": category.children.count(),
                "product_count": category.products.count(),
            }, status=status.HTTP_400_BAD_REQUEST)

        # Archive (soft-delete) instead of hard-delete
        category.is_active = False
        category.save(update_fields=["is_active", "updated_at"])
        return Response({
            "success": True,
            "message": "Category archived successfully.",
        })


# =====================================================
# PRODUCT LIST + CREATE
# =====================================================

class ProductListCreateView(APIView):
    def get_permissions(self):
        if self.request.method == 'GET':
            return [AllowAny()]
        return [IsProductMasterAdmin()]

    def get(self, request):
        queryset = Product.objects.select_related("category_ref").all()

        search = request.query_params.get("search", "").strip()
        category = request.query_params.get("category", "").strip()
        category_id = request.query_params.get("category_id", "").strip()
        product_status = request.query_params.get("status", "").strip()

        if search:
            size_synonyms = {
                "200ml": ["200ml", "200 ml"],
                "250ml": ["250ml", "250 ml"],
                "500ml": ["500ml", "500 ml"],
                "1l": ["1l", "1 l", "1 litre", "1 liter", "1000ml", "1000 ml"],
                "1litre": ["1l", "1 l", "1 litre", "1 liter", "1000ml", "1000 ml"],
                "1liter": ["1l", "1 l", "1 litre", "1 liter", "1000ml", "1000 ml"],
                "20l": ["20l", "20 l", "20 litre", "20 liter", "20000ml"],
                "20litre": ["20l", "20 l", "20 litre", "20 liter", "20000ml"],
                "20liter": ["20l", "20 l", "20 litre", "20 liter", "20000ml"],
            }
            compact_q = search.lower().replace(" ", "")
            if compact_q in size_synonyms:
                syn_q = Q()
                for v in size_synonyms[compact_q]:
                    syn_q |= Q(name__icontains=v) | Q(size__icontains=v) | Q(sku__icontains=v)
                queryset = queryset.filter(syn_q)
            else:
                for token in [t for t in search.split() if t]:
                    tok_low = token.lower()
                    variants = size_synonyms.get(tok_low, [token])
                    tok_q = Q()
                    for v in variants:
                        tok_q |= (
                            Q(name__icontains=v)
                            | Q(sku__icontains=v)
                            | Q(size__icontains=v)
                            | Q(description__icontains=v)
                            | Q(category__icontains=v)
                            | Q(category_ref__name__icontains=v)
                            | Q(package_type__icontains=v)
                        )
                    queryset = queryset.filter(tok_q)

        def _legacy_size_q(cat_name_low):
            unlinked = Q(category_ref__isnull=True)
            if "200" in cat_name_low:
                return unlinked & (Q(volume_ml=200) | Q(size__icontains="200") | Q(name__icontains="200ml") | Q(name__icontains="200 ml"))
            if "250" in cat_name_low:
                return unlinked & (Q(volume_ml=250) | Q(size__icontains="250") | Q(name__icontains="250ml") | Q(name__icontains="250 ml"))
            if "500" in cat_name_low:
                return unlinked & (Q(volume_ml=500) | Q(size__icontains="500") | Q(name__icontains="500ml") | Q(name__icontains="500 ml"))
            if "1 litre" in cat_name_low or "1 liter" in cat_name_low or "1l" in cat_name_low or "1000" in cat_name_low:
                return unlinked & (
                    Q(volume_ml=1000)
                    | Q(size__iexact="1L")
                    | Q(size__iexact="1 L")
                    | Q(size__icontains="1 litre")
                    | Q(size__icontains="1 liter")
                    | Q(name__icontains="1l ")
                    | Q(name__icontains=" 1l")
                    | Q(name__icontains="1 litre")
                    | Q(name__icontains="1 liter")
                )
            if "20 litre" in cat_name_low or "20 liter" in cat_name_low or "20l" in cat_name_low or "20000" in cat_name_low:
                return unlinked & (
                    Q(volume_ml=20000)
                    | Q(size__icontains="20l")
                    | Q(size__icontains="20 l")
                    | Q(size__icontains="20 litre")
                    | Q(name__icontains="20l")
                    | Q(name__icontains="20 litre")
                )
            return None

        if category_id and category_id.isdigit():
            cat_id = int(category_id)
            try:
                cat = ProductCategory.objects.get(pk=cat_id)
                all_cat_ids = set(cat.get_descendant_ids())
                # Include exact-name or exact-slug duplicates and their descendants
                dup_qs = ProductCategory.objects.filter(name__iexact=cat.name)
                if cat.slug:
                    dup_qs = dup_qs | ProductCategory.objects.filter(slug=cat.slug)
                for dup in dup_qs:
                    all_cat_ids.update(dup.get_descendant_ids())

                c_low = cat.name.lower()
                size_q = _legacy_size_q(c_low)
                if size_q is not None or cat.parent_id is not None:
                    # Leaf or size-specific category: match ONLY this category/descendants (+ matching unlinked legacy size)
                    q_filter = Q(category_ref_id__in=all_cat_ids)
                    if size_q is not None:
                        q_filter = q_filter | size_q
                    queryset = queryset.filter(q_filter)
                elif "jar" in c_low:
                    queryset = queryset.filter(
                        Q(category_ref_id__in=all_cat_ids)
                        | (Q(category_ref__isnull=True) & (Q(package_type="JAR") | Q(category__icontains="jar") | Q(size__icontains="20") | Q(name__icontains="jar")))
                    )
                elif "bottle" in c_low:
                    queryset = queryset.filter(
                        Q(category_ref_id__in=all_cat_ids)
                        | (Q(category_ref__isnull=True) & (Q(package_type="BOTTLE") | Q(category__icontains="bottle")))
                    ).exclude(Q(size__icontains="20l") | Q(size__icontains="20 l") | Q(name__icontains="jar") | Q(package_type="JAR"))
                else:
                    queryset = queryset.filter(
                        Q(category_ref_id__in=all_cat_ids)
                        | (Q(category_ref__isnull=True) & Q(category__iexact=cat.name))
                    )
            except ProductCategory.DoesNotExist:
                queryset = queryset.filter(category_ref_id=cat_id)
        elif category and category.lower() != "all":
            c_low = category.lower()
            matched_cats = ProductCategory.objects.filter(
                Q(name__iexact=category) | Q(slug__iexact=c_low)
            )
            matched_cat_ids = set()
            for mc in matched_cats:
                matched_cat_ids.update(mc.get_descendant_ids())
            if not matched_cat_ids:
                matched_cat_ids = set(
                    ProductCategory.objects.filter(
                        Q(name__icontains=c_low) | Q(slug__icontains=c_low)
                    ).values_list("id", flat=True)
                )

            size_q = _legacy_size_q(c_low)
            if size_q is not None:
                q_filter = Q(category_ref_id__in=matched_cat_ids) | size_q
                queryset = queryset.filter(q_filter)
            elif "jar" in c_low:
                queryset = queryset.filter(
                    Q(category_ref_id__in=matched_cat_ids)
                    | (Q(category_ref__isnull=True) & (Q(package_type="JAR") | Q(category__icontains="jar") | Q(size__icontains="20") | Q(name__icontains="jar")))
                )
            elif "bottle" in c_low:
                queryset = queryset.filter(
                    Q(category_ref_id__in=matched_cat_ids)
                    | (Q(category_ref__isnull=True) & (Q(package_type="BOTTLE") | Q(category__icontains="bottle")))
                ).exclude(Q(size__icontains="20") | Q(name__icontains="jar") | Q(package_type="JAR"))
            else:
                queryset = queryset.filter(
                    Q(category_ref_id__in=matched_cat_ids)
                    | Q(category__iexact=category)
                    | Q(category_ref__name__iexact=category)
                )

        include_inactive = request.query_params.get("include_inactive", "").strip().lower() in ["true", "1"]
        active_only = request.query_params.get("active_only", "").strip().lower() in ["true", "1"]

        user = getattr(request, 'user', None)
        is_admin_user = bool(
            user and user.is_authenticated and (
                user.is_superuser or
                user.is_staff or
                getattr(getattr(user, 'profile', None), 'role', '') in ['admin', 'super_admin']
            )
        )

        if product_status:
            if not is_admin_user and product_status.lower() != 'active':
                queryset = queryset.filter(status="Active")
            else:
                queryset = queryset.filter(status=product_status)
        elif not is_admin_user or (not include_inactive or active_only):
            queryset = queryset.filter(status="Active")

        queryset = queryset.order_by("volume_ml", "name")

        serializer = ProductSerializer(
            queryset,
            many=True,
            context={"request": request},
        )

        return Response({
            "success": True,
            "count": queryset.count(),
            "products": serializer.data,
        })

    def post(self, request):
        if not (request.user.is_superuser or (hasattr(request.user, 'profile') and request.user.profile.role == 'super_admin')):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(request.user, 'products', 'create'):
                return Response({"success": False, "message": "Permission Denied: Missing 'products:create' privilege."}, status=status.HTTP_403_FORBIDDEN)

        serializer = ProductSerializer(
            data=request.data,
        )

        if not serializer.is_valid():
            return Response({
                "success": False,
                "errors": serializer.errors,
            }, status=400)

        product = serializer.save()

        from accounts.models import publish_system_event
        publish_system_event(
            event_type='product.created',
            payload={'product_id': product.id, 'name': product.name, 'price': str(product.price)},
            target_scope='all'
        )

        return Response({
            "success": True,
            "message": "Product created successfully.",
            "product": ProductSerializer(product).data,
        }, status=201)


# =====================================================
# PRODUCT DETAIL
# =====================================================

class ProductDetailView(APIView):
    def get_permissions(self):
        if self.request.method == 'GET':
            return [AllowAny()]
        return [IsProductMasterAdmin()]

    def get(self, request, pk):
        product = get_object_or_404(Product.objects.select_related("category_ref"), pk=pk)
        return Response({
            "success": True,
            "product": ProductSerializer(product, context={"request": request}).data,
        })

    def patch(self, request, pk):
        if not (request.user.is_superuser or (hasattr(request.user, 'profile') and request.user.profile.role == 'super_admin')):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(request.user, 'products', 'edit'):
                return Response({"success": False, "message": "Permission Denied: Missing 'products:edit' privilege."}, status=status.HTTP_403_FORBIDDEN)

        product = get_object_or_404(Product, pk=pk)
        serializer = ProductSerializer(
            product,
            data=request.data,
            partial=True,
            context={"request": request},
        )

        if not serializer.is_valid():
            return Response({
                "success": False,
                "errors": serializer.errors,
            }, status=400)

        serializer.save()

        from accounts.models import publish_system_event
        publish_system_event(
            event_type='product.updated',
            payload={'product_id': product.id, 'name': product.name, 'price': str(product.price)},
            target_scope='all'
        )

        return Response({
            "success": True,
            "message": "Product updated successfully.",
            "product": serializer.data,
        })

    def delete(self, request, pk):
        if not (request.user.is_superuser or (hasattr(request.user, 'profile') and request.user.profile.role == 'super_admin')):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(request.user, 'products', 'delete'):
                return Response({"success": False, "message": "Permission Denied: Missing 'products:delete' privilege."}, status=status.HTTP_403_FORBIDDEN)

        product = get_object_or_404(Product, pk=pk)
        product.delete()
        return Response({
            "success": True,
            "message": "Product deleted successfully.",
        })


# =====================================================
# PRODUCT STATS
# =====================================================

class ProductStatsView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request):
        total = Product.objects.count()
        active = Product.objects.filter(status="Active").count()
        bottle = Product.objects.filter(Q(category__icontains="Bottle") | Q(category_ref__name__icontains="Bottle")).count()
        jar = Product.objects.filter(Q(category__icontains="Jar") | Q(category_ref__name__icontains="Jar")).count()
        low_stock = Product.objects.filter(stock__lte=100).count()
        categories_count = ProductCategory.objects.count()

        return Response({
            "success": True,
            "stats": {
                "total_products": total,
                "active_products": active,
                "bottle_products": bottle,
                "jar_products": jar,
                "low_stock": low_stock,
                "total_categories": categories_count,
            }
        })


# =====================================================
# BOM RECIPE MASTER EDITOR (SUPER ADMIN / ADMIN)
# =====================================================

class ProductBOMDetailView(APIView):
    def get_permissions(self):
        if self.request.method == "GET":
            return [IsStockManagerOrAdmin()]
        return [IsSuperAdminRole()]

    def get(self, request, pk):
        product = get_object_or_404(Product, pk=pk)
        bom, _ = ProductionRecipeBOM.objects.get_or_create(product=product)
        serializer = ProductionRecipeBOMSerializer(bom)
        bom_data = dict(serializer.data)
        bom_data["pricing"] = {
            "dealer_wholesale_price": float(product.dealer_transfer_price),
            "retail_mrp": float(product.mrp),
            "minimum_order_quantity_cases": getattr(product, "units_per_case", 10),
            "units_per_case": getattr(product, "units_per_case", 24),
            "customer_price": float(product.price),
        }
        threshold = getattr(product, "stock_threshold", None)
        bom_data["minimum_stock_threshold"] = threshold.company_low_stock_threshold if threshold else 500
        is_bom_configured = bom.items.exists()
        bom_data["is_configured"] = is_bom_configured
        return Response({
            "success": True,
            "is_configured": is_bom_configured,
            "bom": bom_data,
            "data": bom_data,
            "raw_materials_available": [
                {
                    "id": rm.id,
                    "name": rm.name,
                    "sku": rm.sku,
                    "category": rm.category,
                    "unit_of_measure": rm.unit_of_measure,
                    "unit_cost": float(rm.unit_cost),
                    "current_stock": float(rm.current_stock),
                }
                for rm in RawMaterial.objects.filter(is_active=True).order_by("name")
            ],
        })


class ProductBOMItemManageView(APIView):
    permission_classes = [IsSuperAdminRole]

    def post(self, request, pk):
        """Add or update a line item in product's recipe BOM."""
        product = get_object_or_404(Product, pk=pk)
        bom, _ = ProductionRecipeBOM.objects.get_or_create(product=product)

        raw_material_id = request.data.get("raw_material_id") or request.data.get("raw_material")
        quantity_required = (
            request.data.get("quantity_required_per_unit")
            if request.data.get("quantity_required_per_unit") is not None
            else (
                request.data.get("quantity_required")
                if request.data.get("quantity_required") is not None
                else request.data.get("quantity")
            )
        )
        unit_cost = (
            request.data.get("unit_cost_snapshot")
            if request.data.get("unit_cost_snapshot") is not None
            else (
                request.data.get("cost_basis")
                if request.data.get("cost_basis") is not None
                else request.data.get("unit_cost")
            )
        )
        notes = request.data.get("notes", "")

        if not raw_material_id or quantity_required is None:
            return Response({
                "success": False,
                "error": "missing_required_fields",
                "message": "raw_material_id and quantity_required_per_unit are required.",
            }, status=status.HTTP_400_BAD_REQUEST)

        raw_material = get_object_or_404(RawMaterial, pk=raw_material_id)

        try:
            qty = float(quantity_required)
            if qty <= 0:
                raise ValueError()
        except (ValueError, TypeError):
            return Response({"success": False, "message": "quantity_required_per_unit must be a positive number."}, status=400)

        cost = float(unit_cost) if unit_cost is not None else float(raw_material.unit_cost)

        item, created = ProductionRecipeBOMItem.objects.update_or_create(
            bom=bom,
            raw_material=raw_material,
            defaults={
                "quantity_required_per_unit": qty,
                "unit_cost_snapshot": cost,
                "notes": notes,
            }
        )

        bom.last_updated_by = request.user
        bom.save(update_fields=["last_updated_by", "updated_at"])

        return Response({
            "success": True,
            "message": "BOM item saved successfully.",
            "item": ProductionRecipeBOMItemSerializer(item).data,
            "total_production_cost_per_unit": float(bom.total_production_cost_per_unit),
        }, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    def delete(self, request, pk, item_id):
        """Remove a raw material item from the product's recipe BOM."""
        product = get_object_or_404(Product, pk=pk)
        bom = get_object_or_404(ProductionRecipeBOM, product=product)
        item = get_object_or_404(ProductionRecipeBOMItem, bom=bom, pk=item_id)
        item.delete()

        bom.last_updated_by = request.user
        bom.save(update_fields=["last_updated_by", "updated_at"])

        return Response({
            "success": True,
            "message": "BOM item removed successfully.",
            "total_production_cost_per_unit": float(bom.total_production_cost_per_unit),
        })


# =====================================================
# MASTER PRICING CONFIGURATION (SUPER ADMIN)
# =====================================================

class ProductPricingUpdateView(APIView):
    permission_classes = [IsProductMasterAdmin]

    def patch(self, request, pk):
        if not (request.user.is_superuser or (hasattr(request.user, 'profile') and request.user.profile.role == 'super_admin')):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(request.user, 'products', 'edit'):
                return Response({"success": False, "message": "Permission Denied: Missing 'products:edit' privilege."}, status=status.HTTP_403_FORBIDDEN)

        product = get_object_or_404(Product, pk=pk)

        retail_price = request.data.get("price") if request.data.get("price") is not None else request.data.get("customer_price")
        dealer_transfer_price = (
            request.data.get("dealer_transfer_price")
            if request.data.get("dealer_transfer_price") is not None
            else (
                request.data.get("dealer_wholesale_price")
                if request.data.get("dealer_wholesale_price") is not None
                else request.data.get("wholesale_price")
            )
        )
        mrp = (
            request.data.get("mrp")
            if request.data.get("mrp") is not None
            else request.data.get("retail_mrp")
        )
        gst = request.data.get("gst") if request.data.get("gst") is not None else request.data.get("gst_rate")
        units_per_case = (
            request.data.get("units_per_case")
            if request.data.get("units_per_case") is not None
            else (
                request.data.get("units_per_carton")
                if request.data.get("units_per_carton") is not None
                else (
                    request.data.get("bottles_per_box")
                    if request.data.get("bottles_per_box") is not None
                    else request.data.get("minimum_order_quantity_cases")
                )
            )
        )
        is_price_inclusive_gst = request.data.get("is_price_inclusive_gst")
        carton_price = request.data.get("carton_price")
        discount_price = request.data.get("discount_price")
        unit = request.data.get("unit")
        size = request.data.get("size")
        package_type = request.data.get("package_type")

        update_fields = ["updated_at"]

        if retail_price is not None:
            try:
                p = float(retail_price)
                if p < 0:
                    raise ValueError()
                product.price = p
                update_fields.append("price")
            except (ValueError, TypeError):
                return Response({"success": False, "message": "Invalid customer retail price. Must be 0 or greater."}, status=400)

        if dealer_transfer_price is not None:
            try:
                dtp = float(dealer_transfer_price)
                if dtp < 0:
                    raise ValueError()
                product.dealer_transfer_price = dtp
                update_fields.append("dealer_transfer_price")
            except (ValueError, TypeError):
                return Response({"success": False, "message": "Invalid dealer transfer price. Must be 0 or greater."}, status=400)

        if mrp is not None:
            try:
                m = float(mrp)
                if m < 0:
                    raise ValueError()
                product.mrp = m
                update_fields.append("mrp")
            except (ValueError, TypeError):
                return Response({"success": False, "message": "Invalid MRP. Must be 0 or greater."}, status=400)

        if carton_price is not None:
            try:
                cp = float(carton_price)
                if cp < 0:
                    raise ValueError()
                product.carton_price = cp
                update_fields.append("carton_price")
            except (ValueError, TypeError):
                return Response({"success": False, "message": "Invalid carton price. Must be 0 or greater."}, status=400)

        if discount_price is not None:
            try:
                dp = float(discount_price)
                if dp < 0:
                    raise ValueError()
                product.discount_price = dp
                update_fields.append("discount_price")
            except (ValueError, TypeError):
                return Response({"success": False, "message": "Invalid discount price. Must be 0 or greater."}, status=400)

        if gst is not None:
            try:
                g = int(gst)
                if g < 0 or g > 100:
                    raise ValueError()
                product.gst = g
                update_fields.append("gst")
            except (ValueError, TypeError):
                return Response({"success": False, "message": "GST rate must be an integer between 0 and 100."}, status=400)

        if is_price_inclusive_gst is not None:
            is_inclusive = is_price_inclusive_gst in [True, 'true', 'True', 1, '1']
            product.is_price_inclusive_gst = is_inclusive
            update_fields.append("is_price_inclusive_gst")

        if units_per_case is not None:
            try:
                u = int(units_per_case)
                if u < 1:
                    return Response({"success": False, "message": "Units per carton/case must be at least 1."}, status=400)
                product.units_per_case = u
                update_fields.append("units_per_case")
            except (ValueError, TypeError):
                return Response({"success": False, "message": "Invalid units per case value."}, status=400)

        if unit is not None and str(unit).strip():
            product.unit = str(unit).strip()
            update_fields.append("unit")

        if size is not None and str(size).strip():
            product.size = str(size).strip()
            update_fields.append("size")

        if package_type is not None and str(package_type).upper() in ['BOTTLE', 'JAR']:
            product.package_type = str(package_type).upper()
            update_fields.append("package_type")

        product.save(update_fields=update_fields)

        return Response({
            "success": True,
            "message": "Product pricing and packaging updated successfully.",
            "product": ProductSerializer(product).data,
        })


# =====================================================
# PRODUCT STOCK THRESHOLDS
# =====================================================

class ProductStockThresholdView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request, pk):
        product = get_object_or_404(Product, pk=pk)
        threshold, _ = ProductStockThreshold.objects.get_or_create(product=product)
        return Response({
            "success": True,
            "threshold": ProductStockThresholdSerializer(threshold).data,
        })

    def patch(self, request, pk):
        if not (request.user.is_superuser or (hasattr(request.user, 'profile') and request.user.profile.role == 'super_admin')):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(request.user, 'products', 'edit'):
                return Response({"success": False, "message": "Permission Denied: Missing 'products:edit' privilege."}, status=status.HTTP_403_FORBIDDEN)

        product = get_object_or_404(Product, pk=pk)
        threshold, _ = ProductStockThreshold.objects.get_or_create(product=product)
        serializer = ProductStockThresholdSerializer(threshold, data=request.data, partial=True)
        if not serializer.is_valid():
            return Response({"success": False, "errors": serializer.errors}, status=400)
        serializer.save()
        return Response({
            "success": True,
            "message": "Stock threshold updated successfully.",
            "threshold": serializer.data,
        })


# =====================================================
# MINIMUM ORDER & PACKAGING RULES (ADMIN + PREVIEW)
# =====================================================

class MinimumOrderPackagingRuleListCreateView(APIView):
    """
    List active packaging rules (public/authenticated) or create a new packaging rule.
    - Admins can create company baseline rules and toggle franchise override permissions.
    - Franchises can configure product MOQ overrides ONLY if enabled on the baseline by Admin,
      and strictly >= company baseline.
    """
    def get_permissions(self):
        if self.request.method == 'POST':
            from rest_framework.permissions import IsAuthenticated
            return [IsAuthenticated()]
        return [AllowAny()]

    def get(self, request):
        from .models import MinimumOrderPackagingRule, Product
        from .serializers import MinimumOrderPackagingRuleSerializer

        existing_products = Product.objects.all()
        qs = MinimumOrderPackagingRule.objects.filter(
            Q(product__isnull=True) | Q(product__in=existing_products)
        )
        product_id = request.query_params.get('product_id')
        category_id = request.query_params.get('category_id')
        franchise_id = request.query_params.get('franchise_id')
        channel = request.query_params.get('channel')
        is_active = request.query_params.get('is_active')

        if product_id:
            qs = qs.filter(product_id=product_id)
        if category_id:
            qs = qs.filter(category_id=category_id)
        if franchise_id:
            qs = qs.filter(franchise_id=franchise_id)
        elif request.query_params.get('baseline_only'):
            qs = qs.filter(franchise__isnull=True)
        if channel:
            qs = qs.filter(Q(applies_to=channel) | Q(applies_to='ALL'))
        if is_active is not None and is_active != '':
            qs = qs.filter(is_active=str(is_active).lower() in ['true', '1'])

        qs = qs.order_by('-priority', '-id')
        serializer = MinimumOrderPackagingRuleSerializer(qs, many=True)
        return Response({
            'success': True,
            'count': qs.count(),
            'rules': serializer.data,
        })

    def post(self, request):
        from .models import MinimumOrderPackagingRule, Product
        from .serializers import MinimumOrderPackagingRuleSerializer

        is_admin = False
        if request.user.is_staff or request.user.is_superuser:
            is_admin = True
        elif (hasattr(request.user, 'profile') and request.user.profile.role in ['admin', 'super_admin']) or (hasattr(request.user, 'userprofile') and request.user.userprofile.role in ['admin', 'superadmin']):
            is_admin = True

        franchise_profile = getattr(request.user, 'franchise_profile', None)

        if is_admin and not (request.user.is_superuser or (hasattr(request.user, 'profile') and request.user.profile.role == 'super_admin')):
            from accounts.permissions import check_granular_permission
            if not check_granular_permission(request.user, 'moq', 'edit'):
                return Response({'success': False, 'message': "Permission Denied: Missing 'moq:edit' privilege."}, status=status.HTTP_403_FORBIDDEN)

        if not is_admin and not franchise_profile:
            return Response({'success': False, 'message': 'Admin or Franchise credentials required.'}, status=status.HTTP_403_FORBIDDEN)

        data = request.data.copy()
        if 'product_id' in data and 'product' not in data:
            data['product'] = data['product_id']
        if 'channel' in data and 'applies_to' not in data:
            data['applies_to'] = data['channel']
        if 'carton_pack_size' in data and 'units_per_carton' not in data:
            data['units_per_carton'] = data['carton_pack_size']
        if 'enforce_carton_multiples' in data and 'allow_partial_carton' not in data:
            data['allow_partial_carton'] = not (data['enforce_carton_multiples'] in [True, 'true', 'True', 1, '1'])
        if 'is_active' not in data:
            data['is_active'] = True

        # If Franchise user is creating an override:
        if not is_admin and franchise_profile:
            prod_id = data.get('product')
            if not prod_id:
                return Response({'success': False, 'message': 'A specific product is required for franchise MOQ override.'}, status=status.HTTP_400_BAD_REQUEST)

            prod = Product.objects.filter(id=prod_id).first()
            if not prod:
                return Response({'success': False, 'message': 'Product not found.'}, status=status.HTTP_404_NOT_FOUND)

            # Check baseline rule for this product
            baseline = MinimumOrderPackagingRule.objects.filter(product=prod, franchise__isnull=True, is_active=True).order_by('-priority', '-id').first()
            if not baseline:
                cat = getattr(prod, 'category_ref', None)
                if cat:
                    baseline = MinimumOrderPackagingRule.objects.filter(category=cat, franchise__isnull=True, is_active=True).order_by('-priority', '-id').first()

            if not baseline or not baseline.allow_franchise_override:
                msg = f"Product '{prod.name}' does not permit franchise-level overrides by Administrator policy. Franchise overrides are disabled."
                return Response({
                    'success': False,
                    'message': msg,
                    'error': msg,
                }, status=status.HTTP_403_FORBIDDEN)

            requested_moq = int(data.get('min_order_quantity', 1))
            if requested_moq < baseline.min_order_quantity:
                msg = f"Franchise MOQ ({requested_moq}) cannot be lower than company minimum baseline ({baseline.min_order_quantity} {baseline.sales_unit}s)."
                return Response({
                    'success': False,
                    'message': msg,
                    'error': msg,
                }, status=status.HTTP_400_BAD_REQUEST)

            if baseline.max_franchise_moq and requested_moq > baseline.max_franchise_moq:
                msg = f"Franchise MOQ ({requested_moq}) cannot exceed company maximum limit ({baseline.max_franchise_moq} {baseline.sales_unit}s)."
                return Response({
                    'success': False,
                    'message': msg,
                    'error': msg,
                }, status=status.HTTP_400_BAD_REQUEST)

            data['franchise'] = franchise_profile.id
            data['allow_franchise_override'] = False
            data['sales_unit'] = baseline.sales_unit
            data['units_per_carton'] = baseline.units_per_carton

            # Find existing franchise override to update in-place safely
            existing_rule = MinimumOrderPackagingRule.objects.filter(
                product=prod,
                franchise=franchise_profile
            ).order_by('-priority', '-id').first()

        # For Admin baseline or franchise-specific rules:
        if is_admin:
            franchise_val = data.get('franchise') or data.get('franchise_id')
            if franchise_val:
                from accounts.models import FranchiseProfile
                f_target = FranchiseProfile.objects.filter(id=franchise_val).first()
                if not f_target:
                    return Response({'success': False, 'message': 'Target franchise not found.'}, status=status.HTTP_400_BAD_REQUEST)
                data['franchise'] = f_target.id
            else:
                data['franchise'] = None

            if 'min_order_quantity' in data:
                try:
                    moq_num = int(data['min_order_quantity'])
                    if moq_num < 1:
                        return Response({
                            'success': False,
                            'message': 'Minimum order quantity cannot be less than 1 unit.',
                            'error': 'Minimum order quantity cannot be less than 1 unit.'
                        }, status=status.HTTP_400_BAD_REQUEST)
                except (ValueError, TypeError):
                    pass

            if data.get('product'):
                prod_val = data.get('product')
                applies_to_val = data.get('applies_to', 'CUSTOMER')
                existing_rule = MinimumOrderPackagingRule.objects.filter(
                    product_id=prod_val,
                    franchise_id=data.get('franchise'),
                    applies_to=applies_to_val
                ).order_by('-priority', '-id').first()

        if existing_rule:
            serializer = MinimumOrderPackagingRuleSerializer(existing_rule, data=data, partial=True)
        else:
            serializer = MinimumOrderPackagingRuleSerializer(data=data)

        if not serializer.is_valid():
            first_err_val = next(iter(serializer.errors.values()), None)
            first_key = next(iter(serializer.errors.keys()), "Error")
            err_msg = f"{first_key}: {first_err_val[0]}" if isinstance(first_err_val, list) and first_err_val else f"{first_key}: {first_err_val}"
            return Response({
                'success': False,
                'message': f"Validation error: {err_msg}",
                'error': err_msg,
                'errors': serializer.errors,
            }, status=status.HTTP_400_BAD_REQUEST)
        try:
            rule = serializer.save()
        except Exception as save_err:
            return Response({
                'success': False,
                'message': f"Failed to save rule: {str(save_err)}",
                'error': str(save_err)
            }, status=status.HTTP_400_BAD_REQUEST)
        try:
            from accounts.models import publish_system_event
            p_name = None
            try:
                if rule.product_id and rule.product:
                    p_name = rule.product.name
            except Exception:
                p_name = None
            publish_system_event(
                event_type='moq.updated',
                payload={
                    'rule_id': rule.id,
                    'product_id': rule.product_id,
                    'product_name': p_name,
                    'min_order_quantity': rule.min_order_quantity,
                    'franchise_id': rule.franchise_id,
                    'applies_to': rule.applies_to,
                },
                target_scope='all',
                franchise_id=rule.franchise_id
            )
        except Exception:
            pass
        return Response({
            'success': True,
            'message': f"Packaging rule '{rule.name}' saved successfully.",
            'rule': serializer.data,
        }, status=status.HTTP_201_CREATED if not existing_rule else status.HTTP_200_OK)


class MinimumOrderPackagingRuleDetailView(APIView):
    def get_permissions(self):
        from rest_framework.permissions import IsAuthenticated
        return [IsAuthenticated()]

    def get_object(self, pk):
        from .models import MinimumOrderPackagingRule
        return get_object_or_404(MinimumOrderPackagingRule, pk=pk)

    def get(self, request, pk):
        from .serializers import MinimumOrderPackagingRuleSerializer
        rule = self.get_object(pk)
        return Response({'success': True, 'rule': MinimumOrderPackagingRuleSerializer(rule).data})

    def put(self, request, pk):
        return self.patch(request, pk)

    def patch(self, request, pk):
        from .models import MinimumOrderPackagingRule
        from .serializers import MinimumOrderPackagingRuleSerializer
        rule = self.get_object(pk)

        is_admin = False
        if request.user.is_staff or request.user.is_superuser:
            is_admin = True
        elif (hasattr(request.user, 'profile') and request.user.profile.role in ['admin', 'super_admin']) or (hasattr(request.user, 'userprofile') and request.user.userprofile.role in ['admin', 'superadmin']):
            is_admin = True

        franchise_profile = getattr(request.user, 'franchise_profile', None)

        if not is_admin:
            if not franchise_profile or rule.franchise != franchise_profile:
                return Response({'success': False, 'message': 'You do not have permission to modify this rule.'}, status=status.HTTP_403_FORBIDDEN)

            # Franchise editing their override: check baseline bounds
            baseline = MinimumOrderPackagingRule.objects.filter(product=rule.product, franchise__isnull=True, is_active=True).order_by('-priority', '-id').first()
            if baseline and not baseline.allow_franchise_override:
                return Response({'success': False, 'message': 'Franchise overrides are disabled for this product.'}, status=status.HTTP_403_FORBIDDEN)

            if 'min_order_quantity' in request.data:
                try:
                    req_qty = int(request.data['min_order_quantity'])
                    if req_qty < 1:
                        return Response({
                            'success': False,
                            'message': 'Minimum order quantity cannot be less than 1 unit.',
                            'error': 'Minimum order quantity cannot be less than 1 unit.'
                        }, status=status.HTTP_400_BAD_REQUEST)
                    if baseline:
                        if req_qty < baseline.min_order_quantity:
                            return Response({
                                'success': False,
                                'message': f"Franchise MOQ cannot be lower than company baseline ({baseline.min_order_quantity})."
                            }, status=status.HTTP_400_BAD_REQUEST)
                        if baseline.max_franchise_moq and req_qty > baseline.max_franchise_moq:
                            return Response({
                                'success': False,
                                'message': f"Franchise MOQ cannot exceed company maximum limit ({baseline.max_franchise_moq})."
                            }, status=status.HTTP_400_BAD_REQUEST)
                except (ValueError, TypeError):
                    pass
        else:
            # Admin editing: validate >= 1
            if 'min_order_quantity' in request.data:
                try:
                    moq_num = int(request.data['min_order_quantity'])
                    if moq_num < 1:
                        return Response({
                            'success': False,
                            'message': 'Minimum order quantity cannot be less than 1 unit.',
                            'error': 'Minimum order quantity cannot be less than 1 unit.'
                        }, status=status.HTTP_400_BAD_REQUEST)
                except (ValueError, TypeError):
                    pass

        data = request.data.copy()
        if 'product_id' in data and 'product' not in data:
            data['product'] = data['product_id']
        if 'channel' in data and 'applies_to' not in data:
            data['applies_to'] = data['channel']
        if 'carton_pack_size' in data and 'units_per_carton' not in data:
            data['units_per_carton'] = data['carton_pack_size']
        if 'enforce_carton_multiples' in data and 'allow_partial_carton' not in data:
            data['allow_partial_carton'] = not (data['enforce_carton_multiples'] in [True, 'true', 'True', 1, '1'])
        if data.get('sales_unit') == 'PIECE':
            data['sales_unit'] = 'BOTTLE'

        serializer = MinimumOrderPackagingRuleSerializer(rule, data=data, partial=True)
        if not serializer.is_valid():
            first_err_val = next(iter(serializer.errors.values()), None)
            first_key = next(iter(serializer.errors.keys()), "Error")
            err_msg = f"{first_key}: {first_err_val[0]}" if isinstance(first_err_val, list) and first_err_val else f"{first_key}: {first_err_val}"
            return Response({
                'success': False,
                'message': f"Validation error: {err_msg}",
                'error': err_msg,
                'errors': serializer.errors,
            }, status=status.HTTP_400_BAD_REQUEST)
        try:
            rule = serializer.save()
        except Exception as save_err:
            return Response({
                'success': False,
                'message': f"Failed to save rule: {str(save_err)}",
                'error': str(save_err)
            }, status=status.HTTP_400_BAD_REQUEST)
        try:
            from accounts.models import publish_system_event
            p_name = None
            try:
                if rule.product_id and rule.product:
                    p_name = rule.product.name
            except Exception:
                p_name = None
            publish_system_event(
                event_type='moq.updated',
                payload={
                    'rule_id': rule.id,
                    'product_id': rule.product_id,
                    'product_name': p_name,
                    'min_order_quantity': rule.min_order_quantity,
                    'franchise_id': rule.franchise_id,
                    'applies_to': rule.applies_to,
                },
                target_scope='all',
                franchise_id=rule.franchise_id
            )
        except Exception:
            pass
        return Response({
            'success': True,
            'message': f"Packaging rule '{rule.name}' updated successfully.",
            'rule': serializer.data,
        })

    def delete(self, request, pk):
        rule = self.get_object(pk)

        is_admin = False
        if request.user.is_staff or request.user.is_superuser:
            is_admin = True
        elif (hasattr(request.user, 'profile') and request.user.profile.role in ['admin', 'super_admin']) or (hasattr(request.user, 'userprofile') and request.user.userprofile.role in ['admin', 'superadmin']):
            is_admin = True

        franchise_profile = getattr(request.user, 'franchise_profile', None)

        if not is_admin:
            if not franchise_profile or rule.franchise != franchise_profile:
                return Response({'success': False, 'message': 'You do not have permission to delete this rule.'}, status=status.HTTP_403_FORBIDDEN)

        name = rule.name
        rule.delete()
        return Response({
            'success': True,
            'message': f"Packaging rule '{name}' deleted successfully.",
        })


class PackagingRuleCheckView(APIView):
    """
    Public/Client endpoint to validate a cart's items against minimum order and carton packaging rules.
    """
    permission_classes = [AllowAny]

    def get(self, request):
        from .packaging_services import validate_order_item_packaging
        from rest_framework.exceptions import ValidationError as DRFValidationError
        from django.core.exceptions import ValidationError as DjangoValidationError

        p_id = request.query_params.get('product_id')
        qty = request.query_params.get('quantity', 1)
        channel = request.query_params.get('channel', 'CUSTOMER')

        if not p_id:
            return Response({'is_valid': False, 'error': 'product_id query param is required.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            prod = Product.objects.get(id=p_id)
        except Product.DoesNotExist:
            return Response({'is_valid': False, 'error': f"Product {p_id} not found."}, status=status.HTTP_404_NOT_FOUND)

        try:
            rule_info = validate_order_item_packaging(prod, int(qty), channel=channel)
            return Response({
                'is_valid': True,
                'product_id': prod.id,
                'quantity': int(qty),
                'carton_count': float(rule_info.get('carton_count', 0)),
                'rule': rule_info,
            }, status=status.HTTP_200_OK)
        except (DjangoValidationError, DRFValidationError) as ve:
            msg = ve.message if hasattr(ve, 'message') else (ve.detail if hasattr(ve, 'detail') else str(ve))
            if isinstance(msg, list):
                msg = msg[0]
            return Response({
                'is_valid': False,
                'error': str(msg),
                'product_id': prod.id,
                'quantity': int(qty),
            }, status=status.HTTP_200_OK)

    def post(self, request):
        from .packaging_services import validate_order_item_packaging
        from rest_framework.exceptions import ValidationError as DRFValidationError
        from django.core.exceptions import ValidationError as DjangoValidationError

        items = request.data.get('items', [])
        channel = request.data.get('channel', 'CUSTOMER')

        if not items or not isinstance(items, list):
            return Response({'success': False, 'message': 'items list is required.'}, status=status.HTTP_400_BAD_REQUEST)

        results = []
        overall_valid = True

        for item in items:
            p_id = item.get('product_id') or item.get('id')
            qty = int(item.get('quantity', 1))
            try:
                prod = Product.objects.get(id=p_id)
            except Product.DoesNotExist:
                results.append({
                    'product_id': p_id,
                    'is_valid': False,
                    'message': f"Product {p_id} not found.",
                })
                overall_valid = False
                continue

            try:
                rule_info = validate_order_item_packaging(prod, qty, channel=channel)
                results.append({
                    'product_id': prod.id,
                    'product_name': prod.name,
                    'quantity': qty,
                    'is_valid': True,
                    'carton_count': float(rule_info.get('carton_count', 0)),
                    'rule': rule_info,
                })
            except (DjangoValidationError, DRFValidationError) as ve:
                overall_valid = False
                msg = ve.message if hasattr(ve, 'message') else (ve.detail if hasattr(ve, 'detail') else str(ve))
                if isinstance(msg, list):
                    msg = msg[0]
                results.append({
                    'product_id': prod.id,
                    'product_name': prod.name,
                    'quantity': qty,
                    'is_valid': False,
                    'message': str(msg),
                })

        return Response({
            'success': True,
            'overall_valid': overall_valid,
            'items': results,
        })

