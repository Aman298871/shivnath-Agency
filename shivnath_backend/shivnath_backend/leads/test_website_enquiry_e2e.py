from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import AdminNotification, UserProfile
from chat.models import Quotation
from followups.models import FollowUp
from leads.models import Lead, LeadActivity
from orders.models import Order
from products.models import Product


class WebsiteEnquiryToOrderE2ETests(APITestCase):
    def setUp(self):
        cache.clear()
        self.admin = User.objects.create_user(
            username='admin_web_e2e',
            email='admin_web_e2e@example.com',
            password='Password123!',
            is_staff=True,
            is_superuser=True,
        )
        UserProfile.objects.update_or_create(
            user=self.admin,
            defaults={'role': 'admin', 'phone': '9999999900'},
        )
        self.product = Product.objects.create(
            name='Custom Branded 500ml Bottle',
            size='500ml',
            price=12.00,
            stock=1000,
        )

    def test_public_website_enquiry_capture_no_order_and_idempotency(self):
        initial_orders = Order.objects.count()
        initial_stock = self.product.stock

        payload = {
            'source': 'WEBSITE',
            'name': 'Rohan Sharma',
            'phone': '+91 98765-43210',
            'email': '',
            'inquiry_type': 'Custom Labeling',
            'notes': 'Need 5000 custom branded 500ml bottles for hotel event in Raipur.',
            'website_page': 'contact.php',
            'idempotency_key': 'web_idem_001',
        }
        res = self.client.post('/api/leads/public/', payload, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(res.data['success'])

        lead = Lead.objects.get(pk=res.data['lead']['id'])
        self.assertEqual(lead.source, 'WEBSITE')
        self.assertEqual(lead.phone, '9876543210')
        self.assertEqual(lead.lead_type, 'CUSTOMER')
        self.assertIn('Custom Labeling', lead.notes)
        self.assertIn('5000 custom branded', lead.notes)

        # Verify single AdminNotification created (no duplicates)
        self.assertEqual(AdminNotification.objects.filter(reference_id=lead.id, title__startswith='New Website Enquiry').count(), 1)

        # Verify NO order created and NO stock deducted
        self.assertEqual(Order.objects.count(), initial_orders)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, initial_stock)

        # Idempotent replay should not duplicate LeadActivity
        act_count_before = LeadActivity.objects.filter(lead=lead).count()
        res_replay = self.client.post('/api/leads/public/', payload, format='json')
        self.assertEqual(res_replay.status_code, status.HTTP_200_OK)
        self.assertTrue(res_replay.data.get('idempotent_replay'))
        self.assertEqual(LeadActivity.objects.filter(lead=lead).count(), act_count_before)

    def test_spam_validation_rate_limit_and_permissions(self):
        # Honeypot rejected
        res_hp = self.client.post('/api/leads/public/', {
            'source': 'WEBSITE',
            'name': 'Bot User',
            'phone': '9876543211',
            'website_hp': 'http://spam.example.com',
        }, format='json')
        self.assertEqual(res_hp.status_code, status.HTTP_400_BAD_REQUEST)

        # Invalid phone rejected
        res_bad_phone = self.client.post('/api/leads/public/', {
            'source': 'WEBSITE',
            'name': 'Valid Name',
            'phone': '12345',
        }, format='json')
        self.assertEqual(res_bad_phone.status_code, status.HTTP_400_BAD_REQUEST)

        # Anonymous access to admin CRM / Quotations / Orders blocked
        self.assertIn(self.client.get('/api/leads/').status_code, [401, 403])
        self.assertIn(self.client.get('/api/chat/quotations/').status_code, [401, 403])

        # Rate limit after 5 submissions
        for i in range(5):
            r = self.client.post('/api/leads/public/', {
                'source': 'WEBSITE',
                'name': f'Tester {i}',
                'phone': '9876543299',
                'notes': f'Message {i}',
            }, format='json')
            self.assertIn(r.status_code, [200, 201])
        r6 = self.client.post('/api/leads/public/', {
            'source': 'WEBSITE',
            'name': 'Tester 6',
            'phone': '9876543299',
            'notes': 'Message 6',
        }, format='json')
        self.assertEqual(r6.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_full_website_enquiry_to_quotation_to_order_conversion(self):
        # 1. Website customer submits enquiry
        res = self.client.post('/api/leads/public/', {
            'source': 'WEBSITE',
            'name': 'Priya Hospitality',
            'phone': '9123456789',
            'email': 'priya@hospitality.example.com',
            'inquiry_type': 'Bulk Order',
            'notes': 'Need 1000 bottles of 500ml with custom hotel label.',
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        lead_id = res.data['lead']['id']

        # 2. Admin authenticates, logs activity, schedules follow-up, creates quotation
        self.client.force_authenticate(user=self.admin)

        res_act = self.client.post(f'/api/leads/{lead_id}/activities/', {
            'activity_type': 'CALL',
            'title': 'Called customer',
            'description': 'Confirmed 1000 bottles @ Rs 12/unit.',
        }, format='json')
        self.assertEqual(res_act.status_code, status.HTTP_201_CREATED)

        res_q = self.client.post('/api/chat/quotations/', {
            'title': 'Priya Hospitality',
            'product': self.product.id,
            'quantity_tier': '1000 Units',
            'unit_price': 12.00,
            'total_price': 12000.00,
            'items_json': [{'product_id': self.product.id, 'product_name': self.product.name, 'quantity': 1000, 'unit_price': 12.00, 'total_price': 12000.00}],
            'status': 'published',
            'lead_id': lead_id,
            'lead_source': 'WEBSITE',
            'client_name': 'Priya Hospitality',
        }, format='json')
        self.assertEqual(res_q.status_code, status.HTTP_201_CREATED)
        q_id = res_q.data['quotation']['id']

        # 3. Convert quotation to Order
        res_conv = self.client.post(f'/api/chat/quotations/{q_id}/convert-to-order/', {}, format='json')
        self.assertEqual(res_conv.status_code, status.HTTP_201_CREATED)
        order_id = res_conv.data['order_id']

        order = Order.objects.get(pk=order_id)
        self.assertEqual(order.order_source, 'WEBSITE')
        self.assertEqual(order.franchise_name, 'Priya Hospitality')
        self.assertEqual(order.items_count, 1000)

        lead = Lead.objects.get(pk=lead_id)
        self.assertEqual(lead.status, 'CONVERTED')

        # 4. Duplicate conversion is idempotent
        res_conv2 = self.client.post(f'/api/chat/quotations/{q_id}/convert-to-order/', {}, format='json')
        self.assertEqual(res_conv2.status_code, status.HTTP_200_OK)
        self.assertTrue(res_conv2.data.get('already_converted'))
        self.assertEqual(Order.objects.filter(pk=order_id).count(), 1)
