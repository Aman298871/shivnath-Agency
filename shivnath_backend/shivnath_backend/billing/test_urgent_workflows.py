from datetime import timedelta
from decimal import Decimal
from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import FranchiseProfile, UserProfile
from billing.models import (
    DeliveryDistanceBand,
    DeliveryOriginSetting,
    Invoice,
    UrgentDeliveryConfig,
    UrgentDeliverySlab,
)
from inventory.models import DealerStockRequest, ProductionBatch
from orders.models import Order
from products.models import Product, ProductCategory


class UrgentWorkflowsEndToEndTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser('admin_urg', 'admin_urg@test.com', 'pass1234')
        UserProfile.objects.update_or_create(user=self.admin, defaults={'role': 'admin', 'phone': '9999900001'})

        self.customer = User.objects.create_user('cust_urg', 'cust_urg@test.com', 'pass1234')
        self.cust_profile, _ = UserProfile.objects.update_or_create(
            user=self.customer,
            defaults={
                'role': 'customer',
                'phone': '9999900002',
                'registered_latitude': Decimal('21.267800'),
                'registered_longitude': Decimal('81.671100'),
            },
        )
        self.customer.refresh_from_db()

        self.customer_no_gps = User.objects.create_user('cust_nogps', 'cust_nogps@test.com', 'pass1234')
        UserProfile.objects.update_or_create(
            user=self.customer_no_gps,
            defaults={'role': 'customer', 'phone': '9999900003'},
        )

        self.dealer_user = User.objects.create_user('dealer_urg', 'dealer_urg@test.com', 'pass1234')
        UserProfile.objects.update_or_create(user=self.dealer_user, defaults={'role': 'franchise', 'phone': '9999900004'})
        self.dealer, _ = FranchiseProfile.objects.update_or_create(
            user=self.dealer_user,
            defaults={
                'business_name': 'Urgent Test Franchise',
                'city': 'Raipur',
                'address': 'Ekta Nagar, Raipur',
                'status': 'approved',
            },
        )

        self.cat = ProductCategory.objects.create(name='Bottles')
        self.product, _ = Product.objects.get_or_create(
            sku='SHV-TEST-URG',
            defaults={
                'name': 'Test Urgent Water',
                'size': '500ml',
                'price': Decimal('200.00'),
                'dealer_transfer_price': Decimal('150.00'),
                'category': 'Packaged Drinking Water',
                'status': 'Active',
                'units_per_case': 1,
            },
        )

        DeliveryOriginSetting.objects.get_or_create(
            is_active=True,
            defaults={
                'name': 'Shivnath Agency Central Dispatch',
                'address': 'Ekta Nagar, Raipur, CG',
                'latitude': Decimal('21.267800'),
                'longitude': Decimal('81.671100'),
            },
        )
        if not DeliveryDistanceBand.objects.filter(is_active=True).exists():
            DeliveryDistanceBand.objects.create(
                name='Local 0-5 km',
                min_distance_km=Decimal('0.00'),
                max_distance_km=Decimal('5.00'),
                delivery_charge=Decimal('30.00'),
                is_active=True,
            )
        self.cfg = UrgentDeliveryConfig.get_active()
        self.client_cust = APIClient()
        self.client_cust.force_authenticate(user=self.customer)
        self.client_nogps = APIClient()
        self.client_nogps.force_authenticate(user=self.customer_no_gps)
        self.client_dealer = APIClient()
        self.client_dealer.force_authenticate(user=self.dealer_user)
        self.client_admin = APIClient()
        self.client_admin.force_authenticate(user=self.admin)

    def test_franchise_stock_request_urgent_off_and_on_without_customer_fee(self):
        # 1. Urgency OFF
        res_off = self.client_dealer.post(
            '/api/inventory/dealer-stock-requests/',
            {
                'items': [{'product_id': self.product.id, 'sku': 'SHV-500', 'quantity': 10}],
                'notes': 'Normal stock',
                'is_urgent': False,
            },
            format='json',
        )
        self.assertEqual(res_off.status_code, 201, res_off.data)
        self.assertFalse(res_off.data['requests'][0]['is_urgent'])
        self.assertEqual(Decimal(res_off.data['requests'][0]['urgent_delivery_fee']), Decimal('0.00'))

        # 2. Urgency ON (multi-item) — must succeed even without registered GPS & charge ₹0 customer delivery fee
        res_on = self.client_dealer.post(
            '/api/inventory/dealer-stock-requests/',
            {
                'items': [{'product_id': self.product.id, 'sku': 'SHV-500', 'quantity': 5}],
                'notes': 'Urgent plant dispatch',
                'is_urgent': True,
            },
            format='json',
        )
        self.assertEqual(res_on.status_code, 201, res_on.data)
        req_data = res_on.data['requests'][0]
        self.assertTrue(req_data['is_urgent'])
        self.assertEqual(Decimal(req_data['urgent_delivery_fee']), Decimal('0.00'))
        self.assertIsNone(req_data['urgent_distance_km'])
        self.assertEqual(req_data['urgent_slab_label'], 'Priority Dispatch')

        # 3. Single-item path with urgency ON
        res_single = self.client_dealer.post(
            '/api/inventory/dealer-stock-requests/',
            {
                'product_id': self.product.id,
                'quantity': 4,
                'notes': 'Single urgent',
                'is_urgent': True,
            },
            format='json',
        )
        self.assertEqual(res_single.status_code, 201, res_single.data)
        self.assertTrue(res_single.data['is_urgent'])
        self.assertEqual(DealerStockRequest.objects.filter(is_urgent=True).count(), 2)

        # 4. Full status lifecycle: REQUESTED -> APPROVED -> DISPATCHED -> RECEIVED + timeline
        ProductionBatch.objects.create(
            batch_number='PB-URG-TEST-001',
            product=self.product,
            manufacture_date=timezone.now().date(),
            expiry_date=timezone.now().date() + timedelta(days=90),
            quantity_produced_units=100,
            quantity_remaining_company=100,
            reserved_quantity=0,
            unit_production_cost=Decimal('50.00'),
            status='ACTIVE',
        )
        req_id = res_single.data['id']
        for st in ('APPROVED', 'DISPATCHED', 'RECEIVED'):
            r_st = self.client_admin.patch(
                f'/api/inventory/dealer-stock-requests/{req_id}/status/',
                {'status': st, 'notes': f'Moved to {st}'},
                format='json',
            )
            self.assertEqual(r_st.status_code, 200, r_st.data)
        r_tl = self.client_dealer.get(f'/api/inventory/dealer-stock-requests/{req_id}/status/')
        self.assertEqual(r_tl.status_code, 200)
        statuses = [h['new_status'] for h in r_tl.data['history']]
        self.assertEqual(statuses, ['RECEIVED', 'DISPATCHED', 'APPROVED', 'REQUESTED'])

    def test_customer_gps_update_enables_urgent_delivery_preview(self):
        # Initially no GPS -> rejected
        r1 = self.client_nogps.post('/api/billing/delivery/urgent-preview/', {}, format='json')
        self.assertEqual(r1.status_code, 400)
        # Update profile GPS via PATCH /api/accounts/me/
        r_upd = self.client_nogps.patch(
            '/api/accounts/me/',
            {'latitude': 21.267800, 'longitude': 81.671100},
            format='json',
        )
        self.assertEqual(r_upd.status_code, 200, r_upd.data)
        # Now urgent preview succeeds
        r2 = self.client_nogps.post(
            '/api/billing/delivery/urgent-preview/',
            {'delivery_latitude': 21.285800, 'delivery_longitude': 81.671100},
            format='json',
        )
        self.assertEqual(r2.status_code, 200, r2.data)
        self.assertTrue(r2.data['eligible'])
        self.assertEqual(r2.data['urgent_delivery_fee'], 70.0)

    def test_customer_urgent_preview_boundaries_missing_gps_and_disabled_states(self):
        # Missing GPS rejected
        res_no_gps = self.client_nogps.post('/api/billing/delivery/urgent-preview/', {}, format='json')
        self.assertEqual(res_no_gps.status_code, 400)
        self.assertFalse(res_no_gps.data['eligible'])
        self.assertIn('GPS', res_no_gps.data['message'])

        # 0 km (same as registered GPS) -> slab 0-1 km = ₹50
        res_0 = self.client_cust.post(
            '/api/billing/delivery/urgent-preview/',
            {'delivery_latitude': 21.267800, 'delivery_longitude': 81.671100, 'order_amount': 200},
            format='json',
        )
        self.assertEqual(res_0.status_code, 200, res_0.data)
        self.assertEqual(res_0.data['urgent_delivery_fee'], 50.0)

        # Slab boundaries via test_distance_km: 1.0 -> 50, 1.01 -> 70, 3.0 -> 70, 3.01 -> 100, 50.0 -> 200, 55.0 -> rejected
        for dist, expected_fee in [(1.0, 50.0), (1.01, 70.0), (3.0, 70.0), (3.01, 100.0), (50.0, 200.0)]:
            r = self.client_cust.post(
                '/api/billing/delivery/urgent-preview/',
                {'test_distance_km': dist},
                format='json',
            )
            self.assertEqual(r.status_code, 200, f'dist={dist}: {r.data}')
            self.assertEqual(r.data['urgent_delivery_fee'], expected_fee, f'dist={dist}')

        r_over = self.client_cust.post('/api/billing/delivery/urgent-preview/', {'test_distance_km': 55.0}, format='json')
        self.assertEqual(r_over.status_code, 400)

        # Disabled slab should not be used
        slab_0_1 = self.cfg.slabs.get(min_distance_km=Decimal('0.00'))
        slab_0_1.is_active = False
        slab_0_1.save()
        r_disabled_slab = self.client_cust.post('/api/billing/delivery/urgent-preview/', {'test_distance_km': 0.5}, format='json')
        self.assertEqual(r_disabled_slab.status_code, 400)
        slab_0_1.is_active = True
        slab_0_1.save()

        # Global disable blocks urgent preview
        self.client_admin.put('/api/billing/delivery/urgent-config/', {'is_enabled': False}, format='json')
        r_global_off = self.client_cust.post('/api/billing/delivery/urgent-preview/', {'test_distance_km': 0.5}, format='json')
        self.assertEqual(r_global_off.status_code, 400)
        self.client_admin.put('/api/billing/delivery/urgent-config/', {'is_enabled': True}, format='json')

    def test_customer_urgent_and_normal_order_creation_and_snapshot_preservation(self):
        # 1. Tampered urgent fee rejected
        res_tamper = self.client_cust.post(
            '/api/orders/',
            {
                'order_items': [{'product_id': self.product.id, 'quantity': 5, 'price': 200.0}],
                'delivery_address': 'Ekta Nagar, Raipur, CG 492014',
                'delivery_latitude': 21.267800,
                'delivery_longitude': 81.671100,
                'is_urgent': True,
                'urgent_delivery_fee': 1.00,
                'payment_mode': 'ONLINE',
            },
            format='json',
        )
        self.assertEqual(res_tamper.status_code, 400)
        self.assertEqual(res_tamper.data.get('error_code'), 'URGENT_FEE_MISMATCH')

        # 2. Valid urgent order (backend calculates ₹50 urgent fee)
        res_urg = self.client_cust.post(
            '/api/orders/',
            {
                'order_items': [{'product_id': self.product.id, 'quantity': 5, 'price': 200.0}],
                'delivery_address': 'Ekta Nagar, Raipur, CG 492014',
                'delivery_latitude': 21.267800,
                'delivery_longitude': 81.671100,
                'is_urgent': True,
                'payment_mode': 'ONLINE',
            },
            format='json',
        )
        self.assertEqual(res_urg.status_code, 201, res_urg.data)
        urg_order = Order.objects.get(id=res_urg.data['order']['id'])
        self.assertTrue(urg_order.is_urgent)
        self.assertEqual(urg_order.urgent_delivery_fee, Decimal('50.00'))
        self.assertEqual(urg_order.urgent_distance_km, Decimal('0.00'))
        self.assertTrue(bool(urg_order.urgent_slab_label))
        urg_inv = Invoice.objects.filter(order=urg_order).first()
        if urg_inv:
            self.assertEqual(urg_inv.grand_total, urg_order.grand_total)

        # 3. Normal order (is_urgent=False) has ₹0 urgent fee
        res_norm = self.client_cust.post(
            '/api/orders/',
            {
                'order_items': [{'product_id': self.product.id, 'quantity': 5, 'price': 200.0}],
                'delivery_address': 'Ekta Nagar, Raipur, CG 492014',
                'delivery_latitude': 21.267800,
                'delivery_longitude': 81.671100,
                'is_urgent': False,
                'payment_mode': 'ONLINE',
            },
            format='json',
        )
        self.assertEqual(res_norm.status_code, 201, res_norm.data)
        norm_order = Order.objects.get(id=res_norm.data['order']['id'])
        self.assertFalse(norm_order.is_urgent)
        self.assertEqual(norm_order.urgent_delivery_fee, Decimal('0.00'))

        # 4. Admin updates 0-1 km slab to ₹99 -> already-placed order retains ₹50 snapshot
        slab_0_1 = self.cfg.slabs.get(min_distance_km=Decimal('0.00'))
        self.client_admin.put(
            f'/api/billing/delivery/urgent-slabs/{slab_0_1.id}/',
            {'charge_amount': '99.00'},
            format='json',
        )
        urg_order.refresh_from_db()
        self.assertEqual(urg_order.urgent_delivery_fee, Decimal('50.00'))
        res_new_prev = self.client_cust.post('/api/billing/delivery/urgent-preview/', {'test_distance_km': 0.5}, format='json')
        self.assertEqual(res_new_prev.data['urgent_delivery_fee'], 99.0)
