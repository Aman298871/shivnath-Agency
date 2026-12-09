from datetime import date, timedelta
from decimal import Decimal
from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase, APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.models import UserProfile
from products.models import Product, ProductionRecipeBOM, ProductionRecipeBOMItem
from inventory.models import RawMaterial, ProductionBatch, InventoryTransactionLedger
from orders.models import Order, OrderItem

User = get_user_model()


class Erp12ScenariosE2ETests(APITestCase):
    def setUp(self):
        self.mobile_admin = User.objects.create_user(username='mob_adm', password='Password@123', is_superuser=True, is_staff=True)
        UserProfile.objects.update_or_create(user=self.mobile_admin, defaults={'role': 'super_admin'})

        self.web_admin = User.objects.create_user(username='web_adm', password='Password@123', is_superuser=True, is_staff=True)
        UserProfile.objects.update_or_create(user=self.web_admin, defaults={'role': 'super_admin'})

        self.restricted_emp = User.objects.create_user(username='emp_ro', password='Password@123', is_staff=True)
        UserProfile.objects.update_or_create(
            user=self.restricted_emp,
            defaults={'role': 'admin', 'admin_permissions': ['inventory:view', 'orders:view']},
        )

        self.customer = User.objects.create_user(username='erp_cust', password='Password@123')
        UserProfile.objects.update_or_create(user=self.customer, defaults={'role': 'customer'})

        self.rm = RawMaterial.objects.create(
            sku='RM-ERP-12-PREFORM',
            name='ERP12 1L Preform',
            category='preform',
            unit_of_measure='pcs',
            current_stock=Decimal('500.00'),
            unit_cost=Decimal('4.00'),
        )
        self.product = Product.objects.create(
            name='SHIVNATH AGENCIES 1L Test Pack',
            sku='SHV-1L-ERP12',
            price=Decimal('118.00'),
            stock=0,
            units_per_case=12,
            shelf_life_days=180,
            status='Active',
        )
        bom = ProductionRecipeBOM.objects.create(product=self.product)
        ProductionRecipeBOMItem.objects.create(bom=bom, raw_material=self.rm, quantity_required_per_unit=Decimal('1.00'))

    def _client(self, user):
        c = APIClient()
        c.credentials(HTTP_AUTHORIZATION=f'Bearer {RefreshToken.for_user(user).access_token}')
        return c

    def test_all_12_erp_business_scenarios_and_cross_app_parity(self):
        mob = self._client(self.mobile_admin)
        web = self._client(self.web_admin)
        emp = self._client(self.restricted_emp)

        # Scenario 1: Add 10 Peti (@ 12/Peti = 120 units)
        r1 = mob.post('/api/inventory/stock-movement/', {
            'entity_type': 'PRODUCT', 'entity_id': self.product.id, 'movement_type': 'STOCK_IN',
            'unit_mode': 'PETI', 'quantity': 10, 'reason': 'Scenario 1 Stock In 10 Peti',
        }, format='json')
        self.assertEqual(r1.status_code, 200, r1.content)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 120)

        # Scenario 2: Issue 2 Peti -> 8 Peti (96 units) remain
        r2 = web.post('/api/inventory/stock-movement/', {
            'entity_type': 'PRODUCT', 'entity_id': self.product.id, 'movement_type': 'STOCK_OUT',
            'unit_mode': 'PETI', 'quantity': 2, 'reason': 'Scenario 2 Stock Out 2 Peti',
        }, format='json')
        self.assertEqual(r2.status_code, 200, r2.content)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 96)

        # Scenario 3: Add 50 loose bottles (without assuming 24/Peti) -> 146 units
        r3 = mob.post('/api/inventory/stock-movement/', {
            'entity_type': 'PRODUCT', 'entity_id': self.product.id, 'movement_type': 'STOCK_IN',
            'unit_mode': 'UNIT', 'quantity': 50, 'reason': 'Scenario 3 Loose 50 bottles',
        }, format='json')
        self.assertEqual(r3.status_code, 200)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 146)

        # Scenario 4: Purchase raw materials -> Supplier + PO + Receive -> RM stock 500 -> 600
        sup_r = web.post('/api/suppliers/', {'name': 'ERP12 Vendor', 'phone': '9822223344', 'category': 'Preforms'}, format='json')
        sup_id = sup_r.data['supplier']['id'] if 'supplier' in sup_r.data else sup_r.data['id']
        po_r = web.post('/api/suppliers/purchase-orders/', {
            'supplier_id': sup_id, 'items': [{'raw_material_id': self.rm.id, 'quantity': 100, 'unit_price': 4}],
        }, format='json')
        po_id = po_r.data['purchase_order']['id']
        item_id = po_r.data['purchase_order']['items'][0]['id']
        recv_r = mob.post(f'/api/suppliers/purchase-orders/{po_id}/receive/', {
            'items': [{'item_id': item_id, 'received_quantity': 100}],
        }, format='json')
        self.assertEqual(recv_r.status_code, 200)
        self.rm.refresh_from_db()
        self.assertEqual(self.rm.current_stock, Decimal('600.00'))

        # Scenario 5: Produce 5 Peti (60 units) -> RM 600 -> 540, Product 146 -> 206
        batch_r = web.post('/api/inventory/production-batches/', {
            'product': self.product.id,
            'quantity_produced_units': 60,
            'peti_produced': 5,
            'units_per_box': 12,
            'manufacture_date': str(date.today()),
            'expiry_date': str(date.today() + timedelta(days=5)),
        }, format='json')
        self.assertEqual(batch_r.status_code, 201, batch_r.content)
        batch_id = batch_r.data['id'] if 'id' in batch_r.data else batch_r.data['batch']['id']
        self.rm.refresh_from_db()
        self.assertEqual(self.rm.current_stock, Decimal('540.00'))
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 206)

        # Scenario 6: Collect 3 Peti -> 2 Peti remain in same batch
        col_r = mob.post(f'/api/inventory/production-batches/{batch_id}/collection/', {
            'peti_collected': 3, 'notes': 'Scenario 6 partial collection 3 Peti',
        }, format='json')
        self.assertEqual(col_r.status_code, 200, col_r.content)
        batch_obj = ProductionBatch.objects.get(pk=batch_id)
        self.assertEqual(batch_obj.peti_remaining, 2)

        # Scenario 7: Record Wastage 1 Peti (12 units) -> 1 Peti remains in batch
        adj_r = web.post(f'/api/inventory/production-batches/{batch_id}/adjustment/', {
            'adjustment_type': 'WASTAGE', 'quantity': 12, 'reason': 'Scenario 7 wastage 1 Peti',
        }, format='json')
        self.assertEqual(adj_r.status_code, 200, adj_r.content)
        batch_obj.refresh_from_db()
        self.assertEqual(batch_obj.peti_remaining, 1)

        # Scenario 8: Check near-expiry stock alerts (batch expires in 5 days)
        exp_r = mob.get('/api/inventory/near-expiry-stock/')
        self.assertEqual(exp_r.status_code, 200)

        # Scenario 9: Customer order -> reserve -> dispatch -> stock deducts once
        from inventory.services import reserve_order_stock_fefo_atomic
        self.product.refresh_from_db()
        stock_before_order = self.product.stock
        ord_obj = Order.objects.create(
            created_by=self.customer, order_source='DIRECT_COMPANY', status='plant_approval',
            amount=Decimal('236.00'), grand_total=Decimal('236.00'), delivery_address='ERP12 Addr',
        )
        OrderItem.objects.create(order=ord_obj, product=self.product, quantity=2, unit_price=Decimal('118.00'))
        reserve_order_stock_fefo_atomic(ord_obj)
        disp_r = web.patch(f'/api/orders/{ord_obj.id}/status/', {'status': 'dispatch'}, format='json')
        self.assertEqual(disp_r.status_code, 200, disp_r.content)
        self.product.refresh_from_db()
        self.assertEqual(stock_before_order - self.product.stock, 2)

        # Scenario 10 & 11: Mobile & Web see identical Daily Business Register & Ledger
        reg_mob = mob.get('/api/inventory/daily-register/?period=today')
        reg_web = web.get('/api/inventory/daily-register/?period=today')
        self.assertEqual(reg_mob.status_code, 200)
        self.assertEqual(reg_mob.data['closing_summary'], reg_web.data['closing_summary'])
        self.assertGreater(reg_mob.data['closing_summary']['stock_in_units'], 0)
        self.assertGreater(reg_mob.data['closing_summary']['raw_material_consumed'], 0)
        self.assertGreater(reg_mob.data['closing_summary']['wastage_damage_units'], 0)

        # Scenario 12: Unauthorized employee blocked (403)
        self.assertEqual(emp.post('/api/inventory/stock-movement/', {
            'entity_type': 'PRODUCT', 'entity_id': self.product.id, 'movement_type': 'STOCK_IN',
            'unit_mode': 'PETI', 'quantity': 1, 'reason': 'Unauthorized',
        }, format='json').status_code, 403)
        self.assertEqual(emp.patch(f'/api/orders/{ord_obj.id}/status/', {'status': 'delivered'}, format='json').status_code, 403)
