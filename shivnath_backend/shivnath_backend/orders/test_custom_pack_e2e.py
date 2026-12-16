from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import AdminNotification, CustomerNotification, NotificationOutbox, UserProfile
from orders.models import CustomBrandedOrderRequest, CustomOrderQuotation, Order
from products.models import Product


class CustomPackEndToEndTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='cp_admin', password='Password123!', is_staff=True, is_superuser=True)
        UserProfile.objects.update_or_create(user=self.admin, defaults={'role': 'admin', 'phone': '9000000001'})

        self.customer_a = User.objects.create_user(username='cp_cust_a', password='Password123!')
        UserProfile.objects.update_or_create(user=self.customer_a, defaults={'role': 'customer', 'phone': '9000000002'})

        self.customer_b = User.objects.create_user(username='cp_cust_b', password='Password123!')
        UserProfile.objects.update_or_create(user=self.customer_b, defaults={'role': 'customer', 'phone': '9000000003'})

        self.franchise = User.objects.create_user(username='cp_fran', password='Password123!')
        UserProfile.objects.update_or_create(user=self.franchise, defaults={'role': 'franchise', 'phone': '9000000004'})
        self.admin.refresh_from_db()
        self.customer_a.refresh_from_db()
        self.customer_b.refresh_from_db()
        self.franchise.refresh_from_db()

        self.product = Product.objects.create(
            name='SHIVNATH 500ml Bottle',
            sku='SHV-500-CP',
            size='500ml',
            category='Bottles',
            price=Decimal('10.00'),
            carton_price=Decimal('0.00'),
            units_per_case=24,
            gst=Decimal('18.00'),
            status='Active',
        )

    @patch('accounts.fcm_services._send_fcm_direct', return_value={'success': 1, 'failure': 0})
    def test_full_custom_pack_lifecycle_and_security(self, _mock_fcm):
        c_client = APIClient()
        c_client.force_authenticate(user=self.customer_a)

        # 1. Flow A endpoint with carton_price=0 must NOT create an Order; must create CustomBrandedOrderRequest
        res = c_client.post('/api/orders/custom-order/', {
            'product_id': self.product.id,
            'idempotency_key': 'idem-key-001',
            'package_name': 'Acme Wedding Water',
            'bottle_size': '500ml',
            'bottle_type': 'Premium Clear PET',
            'packaging_type': 'Master Carton (Peti)',
            'units_per_peti': 24,
            'peti_quantity': 10,
            'label_requirement': 'Gold Foil Custom Label',
            'printing_requirement': 'UV Print',
            'delivery_address': 'Civil Lines, Raipur',
            'city': 'Raipur',
        }, format='json')
        self.assertEqual(res.status_code, 201)
        self.assertTrue(res.data['is_quotation_request'])
        req_id = res.data['request_id']
        self.assertEqual(Order.objects.filter(is_custom_order=True).count(), 0)
        self.assertEqual(CustomBrandedOrderRequest.objects.count(), 1)
        self.assertTrue(AdminNotification.objects.filter(notification_type='custom_pack_request', reference_id=req_id).exists())
        self.assertTrue(NotificationOutbox.objects.filter(notification_type='custom_pack_request', reference_id=req_id).exists())

        # 2. Duplicate submission prevented via idempotency_key
        dup = c_client.post('/api/orders/custom-order/', {
            'product_id': self.product.id,
            'idempotency_key': 'idem-key-001',
            'package_name': 'Acme Wedding Water',
            'peti_quantity': 10,
        }, format='json')
        self.assertEqual(dup.status_code, 200)
        self.assertTrue(dup.data.get('duplicate_prevented'))
        self.assertEqual(CustomBrandedOrderRequest.objects.count(), 1)

        # 3. Invalid quantity rejected
        bad_qty = c_client.post('/api/orders/custom-requests/', {
            'client_name': 'Bad Qty Brand',
            'quantity': 0,
        }, format='json')
        self.assertEqual(bad_qty.status_code, 400)

        # 4. Franchise & Customer B denied access
        f_client = APIClient()
        f_client.force_authenticate(user=self.franchise)
        self.assertEqual(f_client.get('/api/orders/custom-requests/').status_code, 403)
        self.assertEqual(f_client.post('/api/orders/custom-requests/', {'client_name': 'X', 'quantity': 10}, format='json').status_code, 403)
        self.assertEqual(f_client.post(f'/api/orders/custom-requests/{req_id}/quotations/', {}, format='json').status_code, 403)

        b_client = APIClient()
        b_client.force_authenticate(user=self.customer_b)
        self.assertEqual(b_client.get(f'/api/orders/custom-requests/{req_id}/').status_code, 403)

        # 5. Admin saves DRAFT, edits DRAFT, then sends v1
        a_client = APIClient()
        a_client.force_authenticate(user=self.admin)

        # Invalid margin >= 100%
        bad_margin = a_client.post(f'/api/orders/custom-requests/{req_id}/quotations/', {
            'bottle_water_cost': '1000',
            'calculation_type': 'MARGIN',
            'target_percentage': '100',
        }, format='json')
        self.assertEqual(bad_margin.status_code, 400)

        draft = a_client.post(f'/api/orders/custom-requests/{req_id}/quotations/', {
            'bottle_water_cost': '1000',
            'sticker_material_cost': '200',
            'printing_cost': '150',
            'packaging_cost': '250',
            'labour_production_cost': '100',
            'transport_delivery_cost': '150',
            'setup_design_cost': '100',
            'wastage_allowance_cost': '50',
            'other_charges': '100',
            'calculation_type': 'MARKUP',
            'target_percentage': '20',
            'gst_rate': '18',
            'admin_notes': 'SECRET INTERNAL NOTE',
            'action': 'SAVE_DRAFT',
        }, format='json')
        self.assertEqual(draft.status_code, 201)
        draft_id = draft.data['quotation']['id']
        # Total cost C = 2000; Markup 20% -> 2400; +100 other_charges -> 2500 subtotal; +18% GST (450) = 2950.00
        self.assertEqual(Decimal(draft.data['quotation']['total_cost']), Decimal('2000.00'))
        self.assertEqual(Decimal(draft.data['quotation']['subtotal_before_gst']), Decimal('2500.00'))
        self.assertEqual(Decimal(draft.data['quotation']['gst_amount']), Decimal('450.00'))
        self.assertEqual(Decimal(draft.data['quotation']['final_quotation_total']), Decimal('2950.00'))

        # Customer must NOT see DRAFT quotation
        cust_view = c_client.get(f'/api/orders/custom-requests/{req_id}/')
        self.assertIsNone(cust_view.data['request']['active_quotation'])

        # Admin edits DRAFT and sends v1
        sent = a_client.post(f'/api/orders/custom-requests/{req_id}/quotations/', {
            'quotation_id': draft_id,
            'bottle_water_cost': '1000',
            'sticker_material_cost': '200',
            'printing_cost': '150',
            'packaging_cost': '250',
            'labour_production_cost': '100',
            'transport_delivery_cost': '150',
            'setup_design_cost': '100',
            'wastage_allowance_cost': '50',
            'other_charges': '100',
            'calculation_type': 'MARKUP',
            'target_percentage': '20',
            'gst_rate': '18',
            'admin_notes': 'SECRET INTERNAL NOTE',
            'action': 'SEND_TO_CUSTOMER',
        }, format='json')
        self.assertEqual(sent.status_code, 200)
        q1_id = sent.data['quotation']['id']
        self.assertEqual(sent.data['quotation']['version'], 1)
        self.assertTrue(CustomerNotification.objects.filter(customer=self.customer_a, notification_type='custom_quotation', reference_id=req_id).exists())

        # Customer sees quotation without internal costs or admin_notes
        cust_view2 = c_client.get(f'/api/orders/custom-requests/{req_id}/')
        aq = cust_view2.data['request']['active_quotation']
        self.assertIsNotNone(aq)
        self.assertNotIn('bottle_water_cost', aq)
        self.assertNotIn('target_percentage', aq)
        self.assertNotIn('admin_notes', aq)
        self.assertEqual(Decimal(aq['final_quotation_total']), Decimal('2950.00'))

        # Customer B & Franchise cannot act on q1
        self.assertEqual(b_client.post(f'/api/orders/custom-quotations/{q1_id}/action/', {'action': 'accept'}, format='json').status_code, 403)
        self.assertEqual(f_client.post(f'/api/orders/custom-quotations/{q1_id}/action/', {'action': 'accept'}, format='json').status_code, 403)

        # 6. Customer requests revision on v1
        rev = c_client.post(f'/api/orders/custom-quotations/{q1_id}/action/', {
            'action': 'request_revision',
            'reason': 'Please reduce setup cost',
        }, format='json')
        self.assertEqual(rev.status_code, 200)
        self.assertEqual(rev.data['quotation_status'], 'REVISION_REQUESTED')
        self.assertTrue(AdminNotification.objects.filter(notification_type='custom_quotation_revision').exists())

        # 7. Admin sends revised v2 (v1 becomes SUPERSEDED)
        sent2 = a_client.post(f'/api/orders/custom-requests/{req_id}/quotations/', {
            'bottle_water_cost': '1000',
            'sticker_material_cost': '200',
            'printing_cost': '150',
            'packaging_cost': '250',
            'labour_production_cost': '100',
            'transport_delivery_cost': '150',
            'wastage_allowance_cost': '50',
            'calculation_type': 'MARKUP',
            'target_percentage': '20',
            'gst_rate': '18',
            'action': 'SEND_TO_CUSTOMER',
        }, format='json')
        self.assertEqual(sent2.status_code, 201)
        q2_id = sent2.data['quotation']['id']
        self.assertEqual(sent2.data['quotation']['version'], 2)

        # Accepting old v1 must fail
        self.assertEqual(c_client.post(f'/api/orders/custom-quotations/{q1_id}/action/', {'action': 'accept'}, format='json').status_code, 400)

        # 8. Customer accepts v2 -> creates exactly 1 Order with locked price
        with self.captureOnCommitCallbacks(execute=True):
            acc = c_client.post(f'/api/orders/custom-quotations/{q2_id}/action/', {'action': 'accept'}, format='json')
        self.assertEqual(acc.status_code, 201)
        order_id = acc.data['order_id']
        order = Order.objects.get(id=order_id)
        self.assertTrue(order.is_custom_order)
        self.assertEqual(order.order_source, 'DIRECT_COMPANY')
        self.assertEqual(order.grand_total, Decimal(sent2.data['quotation']['final_quotation_total']))
        self.assertEqual(order.items.count(), 1)
        self.assertEqual(CustomOrderQuotation.objects.get(id=q2_id).converted_order_id, order_id)

        # Duplicate acceptance must fail and NOT create a second Order
        dup_acc = c_client.post(f'/api/orders/custom-quotations/{q2_id}/action/', {'action': 'accept'}, format='json')
        self.assertEqual(dup_acc.status_code, 400)
        self.assertEqual(Order.objects.filter(is_custom_order=True).count(), 1)

    @patch('accounts.fcm_services._send_fcm_direct', side_effect=RuntimeError('Simulated FCM outage'))
    def test_expired_rejected_and_fcm_failure_resilience(self, _mock_fcm_fail):
        c_client = APIClient()
        c_client.force_authenticate(user=self.customer_a)
        a_client = APIClient()
        a_client.force_authenticate(user=self.admin)

        # FCM failure during request creation must not fail the request
        r1 = c_client.post('/api/orders/custom-requests/', {
            'client_name': 'Expiry Test Brand',
            'bottle_size': '250ml',
            'quantity': 120,
        }, format='json')
        self.assertEqual(r1.status_code, 201)
        req_id = r1.data['request']['id']

        q_res = a_client.post(f'/api/orders/custom-requests/{req_id}/quotations/', {
            'bottle_water_cost': '500',
            'action': 'SEND_TO_CUSTOMER',
        }, format='json')
        self.assertEqual(q_res.status_code, 201)
        q_id = q_res.data['quotation']['id']

        # Force valid_until into the past
        CustomOrderQuotation.objects.filter(id=q_id).update(valid_until=timezone.localdate() - timedelta(days=1))
        exp = c_client.post(f'/api/orders/custom-quotations/{q_id}/action/', {'action': 'accept'}, format='json')
        self.assertEqual(exp.status_code, 400)
        self.assertTrue(exp.data.get('expired'))
        self.assertEqual(CustomOrderQuotation.objects.get(id=q_id).status, 'EXPIRED')
        self.assertEqual(Order.objects.filter(is_custom_order=True).count(), 0)

        # Reject flow
        r2 = c_client.post('/api/orders/custom-requests/', {
            'client_name': 'Reject Test Brand',
            'bottle_size': '1L',
            'quantity': 48,
        }, format='json')
        req2_id = r2.data['request']['id']
        q2_res = a_client.post(f'/api/orders/custom-requests/{req2_id}/quotations/', {
            'bottle_water_cost': '400',
            'action': 'SEND_TO_CUSTOMER',
        }, format='json')
        q2_id = q2_res.data['quotation']['id']
        rej = c_client.post(f'/api/orders/custom-quotations/{q2_id}/action/', {
            'action': 'reject',
            'reason': 'Budget exceeded',
        }, format='json')
        self.assertEqual(rej.status_code, 200)
        self.assertEqual(rej.data['quotation_status'], 'REJECTED')
        self.assertEqual(Order.objects.filter(is_custom_order=True).count(), 0)
