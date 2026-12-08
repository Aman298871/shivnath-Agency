from decimal import Decimal
from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase, APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.models import UserProfile
from inventory.models import RawMaterial, InventoryTransactionLedger
from products.models import Product
from suppliers.models import Supplier, PurchaseOrder

User = get_user_model()


class SupplierPoAndUnifiedStockE2ETests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='sup_admin', password='Password@123', is_superuser=True, is_staff=True)
        UserProfile.objects.update_or_create(user=self.admin, defaults={'role': 'super_admin'})
        self.client = APIClient()
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {RefreshToken.for_user(self.admin).access_token}')

        self.rm = RawMaterial.objects.create(
            sku='RM-E2E-PREFORM',
            name='E2E 500ml Preform',
            category='preform',
            unit_of_measure='pcs',
            current_stock=Decimal('100.00'),
            unit_cost=Decimal('10.00'),
        )

    def test_supplier_po_partial_receive_payment_and_unified_product_stock(self):
        # 1. Create Supplier
        sup_res = self.client.post('/api/suppliers/', {
            'name': 'E2E Preform Vendor',
            'phone': '9811112233',
            'category': 'Preforms',
            'gst': '22ABCDE1234F1Z5',
            'city': 'Raipur',
            'payment_terms_days': 30,
        }, format='json')
        self.assertEqual(sup_res.status_code, 201, sup_res.content)
        sup_id = sup_res.data['supplier']['id'] if 'supplier' in sup_res.data else sup_res.data['id']

        # 2. Create PO (100 pcs @ ₹10 = ₹1000)
        po_res = self.client.post('/api/suppliers/purchase-orders/', {
            'supplier_id': sup_id,
            'tax_amount': 0,
            'items': [{'raw_material_id': self.rm.id, 'quantity': 100, 'unit_price': 10}],
        }, format='json')
        self.assertEqual(po_res.status_code, 201, po_res.content)
        po = po_res.data['purchase_order']
        po_id = po['id']
        item_id = po['items'][0]['id']
        self.assertEqual(po['grand_total'], 1000.0)

        # 3. Partial Receive 40 pcs -> RawMaterial stock 100 -> 140
        recv1 = self.client.post(f'/api/suppliers/purchase-orders/{po_id}/receive/', {
            'items': [{'item_id': item_id, 'received_quantity': 40}],
        }, format='json')
        self.assertEqual(recv1.status_code, 200, recv1.content)
        self.assertEqual(recv1.data['purchase_order']['status'], 'PARTIALLY_RECEIVED')
        self.rm.refresh_from_db()
        self.assertEqual(self.rm.current_stock, Decimal('140.00'))

        # 4. Receive remaining 60 pcs -> status RECEIVED, stock 200
        recv2 = self.client.post(f'/api/suppliers/purchase-orders/{po_id}/receive/', {
            'items': [{'item_id': item_id, 'received_quantity': 60}],
        }, format='json')
        self.assertEqual(recv2.status_code, 200, recv2.content)
        self.assertEqual(recv2.data['purchase_order']['status'], 'RECEIVED')
        self.rm.refresh_from_db()
        self.assertEqual(self.rm.current_stock, Decimal('200.00'))

        # 5. Record partial supplier payment ₹400 -> ₹600 due
        pay_res = self.client.post(f'/api/suppliers/purchase-orders/{po_id}/payments/', {
            'amount': 400,
            'payment_method': 'UPI',
            'reference_number': 'UTR-E2E-400',
        }, format='json')
        self.assertEqual(pay_res.status_code, 201, pay_res.content)
        self.assertEqual(pay_res.data['purchase_order']['outstanding_amount'], 600.0)

        stats = self.client.get('/api/suppliers/stats/').data['stats']
        self.assertEqual(stats['purchase_orders_count'], 1)
        self.assertEqual(stats['pending_payment_total'], 600.0)

        ledger = self.client.get(f'/api/suppliers/{sup_id}/ledger/').data
        self.assertEqual(ledger['total_billed'], 1000.0)
        self.assertEqual(ledger['total_paid'], 400.0)
        self.assertEqual(ledger['outstanding_balance'], 600.0)

        # 6. Product Master dynamic Stock In/Out with configurable 12/Peti + loose units + archive check
        prod = Product.objects.create(
            name='SHIVNATH AGENCIES 750ml Sport',
            sku='SHV-750-E2E',
            price=Decimal('15.00'),
            stock=0,
            units_per_case=12,
            status='Active',
        )
        in_res = self.client.post('/api/inventory/stock-movement/', {
            'entity_type': 'PRODUCT',
            'entity_id': prod.id,
            'movement_type': 'STOCK_IN',
            'unit_mode': 'PETI',
            'quantity': 10,
            'reason': 'Initial 10 Peti @ 12',
        }, format='json')
        self.assertEqual(in_res.status_code, 200, in_res.content)
        prod.refresh_from_db()
        self.assertEqual(prod.stock, 120)

        out_res = self.client.post('/api/inventory/stock-movement/', {
            'entity_type': 'PRODUCT',
            'entity_id': prod.id,
            'movement_type': 'STOCK_OUT',
            'unit_mode': 'PETI',
            'quantity': 2,
            'reason': 'Issue 2 Peti',
        }, format='json')
        self.assertEqual(out_res.status_code, 200)
        prod.refresh_from_db()
        self.assertEqual(prod.stock, 96)

        loose_res = self.client.post('/api/inventory/stock-movement/', {
            'entity_type': 'PRODUCT',
            'entity_id': prod.id,
            'movement_type': 'STOCK_IN',
            'unit_mode': 'UNIT',
            'quantity': 5,
            'reason': 'Loose 5 units',
        }, format='json')
        self.assertEqual(loose_res.status_code, 200)
        prod.refresh_from_db()
        self.assertEqual(prod.stock, 101)

        # Negative stock prevented
        neg_res = self.client.post('/api/inventory/stock-movement/', {
            'entity_type': 'PRODUCT',
            'entity_id': prod.id,
            'movement_type': 'STOCK_OUT',
            'unit_mode': 'UNIT',
            'quantity': 500,
            'reason': 'Over issue',
        }, format='json')
        self.assertEqual(neg_res.status_code, 400)

        # Archive product -> excluded from active GET /api/products/ while ledger preserved
        prod.status = 'Inactive'
        prod.save()
        active_skus = [x['sku'] for x in self.client.get('/api/products/').data['products']]
        self.assertNotIn('SHV-750-E2E', active_skus)
        self.assertGreaterEqual(InventoryTransactionLedger.objects.filter(product=prod).count(), 3)
