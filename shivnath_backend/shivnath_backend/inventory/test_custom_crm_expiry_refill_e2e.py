from datetime import timedelta
from decimal import Decimal
from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import UserProfile, CustomerStockCycle, CustomerNotification, AdminNotification
from accounts.services import trigger_daily_low_stock_alerts
from inventory.models import ProductionBatch, InventoryTransactionLedger
from products.models import Product


class CustomCrmExpiryRefillE2ETests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(username='e2e_admin', password='pw', is_staff=True, is_superuser=True)
        UserProfile.objects.update_or_create(user=self.admin, defaults={'role': 'admin', 'phone': '9999999999'})
        self.customer = User.objects.create_user(username='e2e_cust', password='pw', first_name='Ravi', last_name='Sharma', email='ravi@example.com')
        UserProfile.objects.update_or_create(user=self.customer, defaults={'role': 'customer', 'phone': '9876543210'})

        self.product = Product.objects.create(
            name='500ml Custom Water Bottle',
            sku='SHV-CUSTOM-500',
            size='500ml',
            units_per_case=24,
            price=Decimal('20.00'),
            carton_price=Decimal('150.00'),
            dealer_transfer_price=Decimal('118.00'),
            gst=18,
            is_price_inclusive_gst=False,
            stock=0,
            status='Active',
        )
        self.client.force_authenticate(user=self.admin)

    def test_custom_batch_quotation_order_and_reports_e2e(self):
        # 1. Create Custom Branded Batch (100 boxes * 24 units = 2400 units)
        res = self.client.post('/api/inventory/production-batches/', {
            'batch_number': 'SHV-CUST-E2E-1',
            'product': self.product.id,
            'quantity_manufactured': 2400,
            'is_custom_batch': True,
            'client_name': 'Apex Events',
            'client_contact': '9876500001',
            'client_email': 'apex@events.in',
            'package_name': 'Apex Gold 500ml',
            'bottle_size': '500ml',
            'carton_type': '24-pack Master Carton',
            'units_per_box': 24,
            'total_boxes': 100,
            'discount_amount': 500,
            'per_unit_additional_charges': 1,
            'additional_charges': 2400,
            'margin_type': 'PERCENT',
            'margin_value': 20,
            'apply_gst': True,
            'amount_received': 15000,
            'component_costs': [
                {'component_name': 'Bottle', 'quantity_per_unit': 1, 'unit_price': 5},
                {'component_name': 'Cap & Label', 'quantity_per_unit': 1, 'unit_price': 3},
            ],
        }, format='json')
        self.assertIn(res.status_code, (200, 201), res.content)
        batch = ProductionBatch.objects.get(batch_number='SHV-CUST-E2E-1')
        self.assertTrue(batch.is_custom_batch)
        self.assertEqual(batch.total_boxes, 100)
        self.assertEqual(batch.units_per_box, 24)
        self.assertEqual(batch.quantity_produced_units, 2400)
        self.assertEqual(batch.package_name, 'Apex Gold 500ml')
        self.assertEqual(batch.client_email, 'apex@events.in')
        self.assertGreater(batch.final_order_amount, Decimal('0.00'))
        self.assertEqual(batch.amount_received, Decimal('15000.00'))

        # 2. Generate Quotation from Custom Batch
        q_res = self.client.post(f'/api/inventory/production-batches/{batch.id}/create-quotation/', {}, format='json')
        self.assertEqual(q_res.status_code, 201, q_res.content)
        q_id = q_res.data['quotation_id']
        batch.refresh_from_db()
        self.assertEqual(batch.linked_quotation_id, q_id)

        # 3. Convert Quotation to Order (and verify idempotency)
        o_res = self.client.post(f'/api/chat/quotations/{q_id}/convert-to-order/', {}, format='json')
        self.assertEqual(o_res.status_code, 201, o_res.content)
        order_id = o_res.data['order_id']
        o_res_2 = self.client.post(f'/api/chat/quotations/{q_id}/convert-to-order/', {}, format='json')
        self.assertEqual(o_res_2.status_code, 200)
        self.assertTrue(o_res_2.data.get('already_converted'))
        self.assertEqual(o_res_2.data['order_id'], order_id)

        # 4. Verify Reports reconciliation (customer_orders + custom_package_sales)
        rep_res = self.client.get('/api/inventory/daily-reports/?period=today')
        self.assertEqual(rep_res.status_code, 200)
        self.assertGreaterEqual(len(rep_res.data.get('customer_orders', [])), 1)
        self.assertGreaterEqual(len(rep_res.data.get('custom_package_sales', [])), 1)
        self.assertIn('customer_wise_sales', rep_res.data)
        self.assertIn('expected_profit', rep_res.data['summary'])

    def test_near_expiry_and_clearance_audit_trail(self):
        today = timezone.now().date()
        expired_batch = ProductionBatch.objects.create(
            batch_number='SHV-EXP-001',
            product=self.product,
            quantity_produced_units=50,
            quantity_remaining_company=50,
            manufacture_date=today - timedelta(days=182),
            expiry_date=today - timedelta(days=2),
        )
        soon_batch = ProductionBatch.objects.create(
            batch_number='SHV-EXP-010',
            product=self.product,
            quantity_produced_units=40,
            quantity_remaining_company=40,
            manufacture_date=today - timedelta(days=172),
            expiry_date=today + timedelta(days=8),
        )
        self.product.stock = 90
        self.product.save(update_fields=['stock'])

        res = self.client.get('/api/inventory/near-expiry-stock/?category=at_risk')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['counts']['expired'], 1)
        self.assertEqual(res.data['counts']['expiring_10'], 1)

        # Mandatory reason check
        bad_res = self.client.post(f'/api/inventory/near-expiry-stock/{expired_batch.id}/clearance/', {
            'action': 'WRITE_OFF_EXPIRED',
            'quantity': 50,
            'reason': '',
        }, format='json')
        self.assertEqual(bad_res.status_code, 400)

        # Valid write-off
        ok_res = self.client.post(f'/api/inventory/near-expiry-stock/{expired_batch.id}/clearance/', {
            'action': 'WRITE_OFF_EXPIRED',
            'quantity': 50,
            'reason': 'Expired batch disposed per QA SOP',
        }, format='json')
        self.assertEqual(ok_res.status_code, 200, ok_res.content)
        expired_batch.refresh_from_db()
        self.assertEqual(expired_batch.quantity_remaining_company, 0)
        self.assertEqual(expired_batch.status, 'EXPIRED')
        self.assertTrue(
            InventoryTransactionLedger.objects.filter(
                production_batch=expired_batch,
                transaction_type='EXPIRED',
                quantity=-Decimal('50'),
            ).exists()
        )
        self.assertEqual(soon_batch.quantity_remaining_company, 40)

    def test_10_day_refill_reminder_and_crm_order(self):
        today = timezone.now().date()
        cycle = CustomerStockCycle.objects.create(
            customer=self.customer,
            product_name='500ml Custom Water Bottle',
            quantity=20,
            start_date=today - timedelta(days=20),
            expected_end_date=today + timedelta(days=10),
            service_status='active',
        )

        # First sweep triggers 10-day reminder
        dispatched = trigger_daily_low_stock_alerts()
        self.assertEqual(len(dispatched), 1)
        cycle.refresh_from_db()
        self.assertIsNotNone(cycle.reminder_10d_sent_at)
        self.assertEqual(cycle.refill_followup_status, 'REMINDER_SENT')
        self.assertEqual(CustomerNotification.objects.filter(customer=self.customer, stock_cycle=cycle).count(), 1)
        self.assertGreaterEqual(AdminNotification.objects.filter(reference_id=cycle.id).count(), 1)

        # Same-day second sweep must NOT duplicate
        dispatched_2 = trigger_daily_low_stock_alerts()
        self.assertEqual(len(dispatched_2), 0)

        # 1-click Refill Order via CRM API
        list_res = self.client.get('/api/accounts/refill-reminders/?days=10')
        self.assertEqual(list_res.status_code, 200)
        self.assertEqual(len(list_res.data['reminders']), 1)

        ord_res = self.client.post(f'/api/accounts/refill-reminders/{cycle.id}/create-order/', {'quantity': 20}, format='json')
        self.assertEqual(ord_res.status_code, 201, ord_res.content)
        cycle.refresh_from_db()
        self.assertEqual(cycle.refill_followup_status, 'RENEWED')
        self.assertIsNotNone(cycle.refill_order_id)

    def test_real_life_peti_custom_order_partial_collection_and_expiry_e2e(self):
        # 1. Customer places a Custom Package order for 5 Peti
        self.client.force_authenticate(user=self.customer)
        cust_res = self.client.post('/api/orders/custom-order/', {
            'product_id': self.product.id,
            'package_name': 'Wedding 500ml Gold Pack',
            'bottle_size': '500ml',
            'bottle_type': 'Premium Clear PET',
            'packaging_type': 'Master Carton (Peti)',
            'units_per_peti': 24,
            'peti_quantity': 5,
            'printing_requirement': 'Bride & Groom Monogram',
            'city': 'Raipur',
        }, format='json')
        self.assertEqual(cust_res.status_code, 201, cust_res.content)
        order_id = cust_res.data['order_id']
        self.assertTrue(cust_res.data['order']['is_custom_order'])
        self.assertEqual(cust_res.data['order']['custom_peti_quantity'], 5)
        self.assertEqual(cust_res.data['order']['custom_peti_remaining'], 5)
        self.assertEqual(Decimal(str(cust_res.data['order']['amount'])), Decimal('750.00'))
        self.assertEqual(Decimal(str(cust_res.data['order']['tax_amount'])), Decimal('135.00'))
        self.assertEqual(Decimal(str(cust_res.data['order']['grand_total'])), Decimal('885.00'))

        # 2. Admin creates Custom Production Batch for 5 Peti with ₹118/Peti component cost
        self.client.force_authenticate(user=self.admin)
        today = timezone.now().date()
        batch_res = self.client.post('/api/inventory/production-batches/', {
            'batch_number': 'SHV-PETI-5',
            'product': self.product.id,
            'quantity_manufactured': 120,
            'manufacture_date': today.isoformat(),
            'expiry_date': (today + timedelta(days=5)).isoformat(),
            'is_custom_batch': True,
            'costing_unit': 'PETI',
            'units_per_box': 24,
            'total_boxes': 5,
            'linked_order': order_id,
            'client_name': 'Ravi Sharma',
            'package_name': 'Wedding 500ml Gold Pack',
            'margin_type': 'NONE',
            'apply_gst': True,
            'component_costs': [
                {'component_name': 'Empty Bottles (24)', 'quantity_per_unit': 1, 'unit_price': 50},
                {'component_name': 'Caps & Labels (24)', 'quantity_per_unit': 1, 'unit_price': 20},
                {'component_name': 'Liquid, Carton & Pack', 'quantity_per_unit': 1, 'unit_price': 48},
            ],
        }, format='json')
        self.assertIn(batch_res.status_code, (200, 201), batch_res.content)
        batch = ProductionBatch.objects.get(batch_number='SHV-PETI-5')
        self.assertEqual(batch.cost_per_peti, Decimal('118.00'))
        self.assertEqual(batch.peti_produced, 5)
        self.assertEqual(batch.peti_remaining, 5)
        self.assertEqual(sum(c.total_component_cost for c in batch.component_costs.all()), Decimal('590.00'))

        # 3. Customer collects 3 out of 5 Peti (2 Peti must remain in inventory!)
        col_res = self.client.post(f'/api/inventory/production-batches/{batch.id}/collection/', {
            'peti_collected': 3,
            'client_name': 'Ravi Sharma',
        }, format='json')
        self.assertEqual(col_res.status_code, 200, col_res.content)
        batch.refresh_from_db()
        self.assertEqual(batch.peti_dispatched, 3)
        self.assertEqual(batch.peti_remaining, 2)
        self.assertEqual(batch.quantity_remaining_company, 48)
        batch.linked_order.refresh_from_db()
        self.assertEqual(batch.linked_order.custom_peti_fulfilled, 3)
        self.assertEqual(batch.linked_order.custom_peti_remaining, 2)
        self.assertNotEqual(batch.linked_order.status, 'delivered')

        # 4. Trigger Batch Expiry Alert Sweep (batch expires in 5 days with 2 Peti remaining)
        sweep_res = self.client.post('/api/inventory/near-expiry-stock/', {}, format='json')
        self.assertEqual(sweep_res.status_code, 200)
        self.assertGreaterEqual(sweep_res.data['dispatched_count'], 1)
        self.assertTrue(
            AdminNotification.objects.filter(
                notification_type='expiry_alert',
                reference_id=batch.id,
                message__icontains='2 Peti remaining',
            ).exists()
        )

        # 5. Verify CRM Customer Segmentation & Integrated Dashboard Stats
        seg_res = self.client.get('/api/auth/admin/customers/?segment=new')
        self.assertEqual(seg_res.status_code, 200)
        self.assertIn('results', seg_res.data)

        dash_res = self.client.get('/api/auth/admin/dashboard-stats/?period=this_month')
        self.assertEqual(dash_res.status_code, 200)
        self.assertIn('crm', dash_res.data)
        self.assertIn('erp', dash_res.data)
        self.assertIn('finance', dash_res.data)
        self.assertGreaterEqual(dash_res.data['erp']['near_expiry_stock'], 1)

        # 6. Verify Stock In (+10 Peti) & Stock Out (-2 Peti) -> net +8 Peti & no negative stock
        in_res = self.client.post('/api/inventory/stock-movement/', {
            'movement_type': 'STOCK_IN',
            'entity_type': 'PRODUCT',
            'entity_id': self.product.id,
            'unit_mode': 'PETI',
            'quantity': 10,
            'supplier_name': 'Central Bottling',
        }, format='json')
        self.assertEqual(in_res.status_code, 200, in_res.content)
        prev_peti = in_res.data['previous_peti']
        self.assertEqual(in_res.data['new_peti'], prev_peti + 10)

        out_res = self.client.post('/api/inventory/stock-movement/', {
            'movement_type': 'STOCK_OUT',
            'entity_type': 'PRODUCT',
            'entity_id': self.product.id,
            'unit_mode': 'PETI',
            'quantity': 2,
            'reason': 'Customer order',
        }, format='json')
        self.assertEqual(out_res.status_code, 200, out_res.content)
        self.assertEqual(out_res.data['new_peti'], prev_peti + 8)

        neg_res = self.client.post('/api/inventory/stock-movement/', {
            'movement_type': 'STOCK_OUT',
            'entity_type': 'PRODUCT',
            'entity_id': self.product.id,
            'unit_mode': 'PETI',
            'quantity': 50,
            'reason': 'Damaged product',
        }, format='json')
        self.assertEqual(neg_res.status_code, 400)

    def test_security_rbac_health_applinks_and_cancellation(self):
        # 1. Health & Android App Links (.well-known/assetlinks.json)
        self.client.force_authenticate(user=None)
        h_res = self.client.get('/api/health/')
        self.assertEqual(h_res.status_code, 200)
        al_res = self.client.get('/.well-known/assetlinks.json')
        self.assertEqual(al_res.status_code, 200)
        self.assertIn('com.shivnath.waterwala', al_res.content.decode('utf-8'))

        # 2. RBAC: Customer must be blocked from Admin inventory & stock movement
        self.client.force_authenticate(user=self.customer)
        self.assertEqual(self.client.get('/api/inventory/near-expiry-stock/').status_code, 403)
        self.assertEqual(self.client.post('/api/inventory/stock-movement/', {}, format='json').status_code, 403)

        # 3. Order Cancellation before dispatch (allowed) vs after dispatch (blocked)
        from orders.models import Order
        ord_pre = Order.objects.create(
            created_by=self.customer,
            franchise_name='Ravi Sharma',
            city='Raipur',
            items_count=24,
            amount=Decimal('150.00'),
            grand_total=Decimal('150.00'),
            status='order_placement',
        )
        c_ok = self.client.post(f'/api/orders/{ord_pre.id}/cancel/', {'reason': 'Changed mind'}, format='json')
        self.assertEqual(c_ok.status_code, 200, c_ok.content)

        ord_post = Order.objects.create(
            created_by=self.customer,
            franchise_name='Ravi Sharma',
            city='Raipur',
            items_count=24,
            amount=Decimal('150.00'),
            grand_total=Decimal('150.00'),
            status='dispatch',
        )
        c_blk = self.client.post(f'/api/orders/{ord_post.id}/cancel/', {'reason': 'Too late'}, format='json')
        self.assertEqual(c_blk.status_code, 400)

    def test_all_admin_apis_and_document_bytes(self):
        from chat.models import Quotation

        q = Quotation.objects.create(
            title='SHIVNATH AGENCIES 500ml Peti Quote',
            quotation_type='custom',
            product=self.product,
            quantity_tier='5 Peti',
            unit_price=Decimal('150.00'),
            total_price=Decimal('750.00'),
            taxable_amount=Decimal('750.00'),
            gst_rate=Decimal('18.00'),
            total_tax=Decimal('135.00'),
            final_amount=Decimal('885.00'),
        )

        # Document access without token must fail (401/403), and with admin token must return valid %PDF bytes
        self.client.force_authenticate(user=None)
        unauth_pdf = self.client.get(f'/api/chat/quotations/{q.id}/pdf/')
        self.assertIn(unauth_pdf.status_code, (401, 403))

        self.client.force_authenticate(user=self.customer)
        cust_pdf = self.client.get(f'/api/chat/quotations/{q.id}/pdf/')
        self.assertIn(cust_pdf.status_code, (401, 403))

        self.client.force_authenticate(user=self.admin)
        auth_pdf = self.client.get(f'/api/chat/quotations/{q.id}/pdf/')
        self.assertEqual(auth_pdf.status_code, 200)
        self.assertTrue(auth_pdf.content.startswith(b'%PDF'), 'PDF response must start with %PDF magic bytes, not HTML')

        # Sweep all core Admin Web & Mobile GET endpoints for 200 JSON (zero 500s / zero HTML)
        admin_endpoints = [
            '/api/auth/admin/dashboard-stats/?period=this_month',
            '/api/auth/admin/customers/?segment=all',
            '/api/auth/franchises/',
            '/api/orders/',
            '/api/products/?all=true',
            '/api/inventory/raw-materials/',
            '/api/inventory/production-batches/',
            '/api/inventory/near-expiry-stock/?category=at_risk',
            '/api/inventory/dealer-stock-requests/',
            '/api/inventory/daily-reports/?period=today',
            '/api/accounts/refill-reminders/?days=10',
            '/api/chat/quotations/',
            '/api/suppliers/',
            '/api/leads/',
            '/api/followups/',
        ]
        for ep in admin_endpoints:
            resp = self.client.get(ep)
            self.assertEqual(resp.status_code, 200, f'{ep} returned {resp.status_code}: {resp.content[:200]}')
            ctype = resp.get('Content-Type', '')
            self.assertIn('application/json', ctype, f'{ep} returned non-JSON Content-Type: {ctype}')

    def test_batch_adjustment_types_and_daily_business_register(self):
        today = timezone.now().date()
        batch = ProductionBatch.objects.create(
            batch_number='PB-ADJ-TEST-001',
            product=self.product,
            quantity_produced_units=100,
            quantity_remaining_company=100,
            manufacture_date=today,
            expiry_date=today + timedelta(days=90),
            units_per_box=24,
            total_boxes=4,
            peti_produced=4,
            peti_remaining=4,
        )
        self.product.stock = 100
        self.product.save(update_fields=['stock'])

        # 1. Test SUBTRACT / WASTAGE (fixes reported bug: "Unsupported adjustment type: SUBTRACT")
        sub_res = self.client.post(f'/api/inventory/production-batches/{batch.id}/adjustment/', {
            'adjustment_type': 'SUBTRACT',
            'quantity': 20,
            'reason': 'Wastage during loading',
        }, format='json')
        self.assertEqual(sub_res.status_code, 200, sub_res.content)
        batch.refresh_from_db()
        self.assertEqual(batch.quantity_remaining_company, 80)

        # 2. Prevent deducting more than remaining
        over_res = self.client.post(f'/api/inventory/production-batches/{batch.id}/adjustment/', {
            'adjustment_type': 'WASTAGE',
            'quantity': 500,
            'reason': 'Too much',
        }, format='json')
        self.assertEqual(over_res.status_code, 400)

        # 3. Test ADD
        add_res = self.client.post(f'/api/inventory/production-batches/{batch.id}/adjustment/', {
            'adjustment_type': 'ADD',
            'quantity': 10,
            'reason': 'Audit addition',
        }, format='json')
        self.assertEqual(add_res.status_code, 200, add_res.content)
        batch.refresh_from_db()
        self.assertEqual(batch.quantity_remaining_company, 90)

        # 4. Test RETURN (pending QC must NOT inflate sellable stock)
        ret_res = self.client.post(f'/api/inventory/production-batches/{batch.id}/adjustment/', {
            'adjustment_type': 'RETURN',
            'quantity': 5,
            'reason': 'Customer return pending QC',
        }, format='json')
        self.assertEqual(ret_res.status_code, 200, ret_res.content)
        batch.refresh_from_db()
        self.assertEqual(batch.quantity_returned, 5)
        self.assertEqual(batch.quantity_remaining_company, 90)

        # 5. Verify Daily Business Register & Daily Closing Summary
        reg_res = self.client.get('/api/inventory/daily-register/?period=today')
        self.assertEqual(reg_res.status_code, 200, reg_res.content)
        self.assertIn('closing_summary', reg_res.data)
        self.assertGreaterEqual(len(reg_res.data.get('entries', [])), 3)

