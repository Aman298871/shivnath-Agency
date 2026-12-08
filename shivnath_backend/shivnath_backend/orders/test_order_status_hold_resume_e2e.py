from decimal import Decimal
from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase, APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.models import UserProfile, FranchiseProfile
from products.models import Product
from orders.models import Order, OrderItem, OrderStatusHistory
from billing.serializers import InvoiceSerializer

User = get_user_model()


class OrderStatusHoldResumeE2ETests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='ord_admin', password='Password@123', is_superuser=True, is_staff=True)
        UserProfile.objects.update_or_create(user=self.admin, defaults={'role': 'super_admin'})

        self.restricted_emp = User.objects.create_user(username='ord_viewer', password='Password@123', is_staff=True)
        UserProfile.objects.update_or_create(
            user=self.restricted_emp,
            defaults={'role': 'admin', 'granular_permissions': {'orders': {'view': True, 'edit': False}}},
        )

        self.customer = User.objects.create_user(username='ord_cust', password='Password@123')
        UserProfile.objects.update_or_create(user=self.customer, defaults={'role': 'customer'})

        self.fr_user = User.objects.create_user(username='ord_fr', password='Password@123')
        UserProfile.objects.update_or_create(user=self.fr_user, defaults={'role': 'franchise'})
        self.franchise = FranchiseProfile.objects.create(
            user=self.fr_user,
            business_name='Alpha Water Franchise',
            city='Raipur',
            status='approved',
        )

        self.product = Product.objects.create(
            name='SHIVNATH AGENCIES 500ml Bottle',
            sku='SHV-500-TEST',
            price=Decimal('120.00'),
            stock=500,
            status='Active',
        )

    def _client(self, user):
        c = APIClient()
        c.credentials(HTTP_AUTHORIZATION=f'Bearer {RefreshToken.for_user(user).access_token}')
        return c

    def _create_order(self, status='order_placement', order_source='CUSTOMER_APP', is_urgent=False, branding=''):
        order = Order.objects.create(
            created_by=self.customer,
            order_source=order_source,
            status=status,
            amount=Decimal('240.00'),
            grand_total=Decimal('240.00'),
            is_urgent=is_urgent,
            branding_requirement=branding,
            delivery_address='Raipur Test Address',
        )
        OrderItem.objects.create(
            order=order,
            product=self.product,
            quantity=2,
            unit_price=Decimal('120.00'),
        )
        return order

    def test_order_lifecycle_hold_resume_multiple_and_edge_cases(self):
        admin_c = self._client(self.admin)
        emp_c = self._client(self.restricted_emp)
        cust_c = self._client(self.customer)

        # 1. Hold newly placed order & resume back to order_placement
        o1 = self._create_order(status='order_placement', is_urgent=True, branding='Client Custom Brand XYZ')
        hold1 = admin_c.post(f'/api/orders/{o1.id}/hold/', {
            'reason_category': 'INSUFFICIENT_STOCK',
            'notes': 'Waiting for fresh batch',
        }, format='json')
        self.assertEqual(hold1.status_code, 200, hold1.content)
        o1.refresh_from_db()
        self.assertEqual(o1.status, 'on_hold')
        self.assertIsNotNone(o1.hold_at)
        self.assertEqual(o1.hold_reason, 'Waiting for fresh batch')

        # Appears in on_hold filter
        hold_list = admin_c.get('/api/orders/?status=on_hold')
        self.assertEqual(hold_list.status_code, 200)
        ids = [x['id'] for x in (hold_list.data if isinstance(hold_list.data, list) else hold_list.data.get('results', hold_list.data.get('orders', [])))]
        self.assertIn(o1.id, ids)

        # Resume without target_status -> restores exact previous state 'order_placement'
        res1 = admin_c.post(f'/api/orders/{o1.id}/resume/', {}, format='json')
        self.assertEqual(res1.status_code, 200, res1.content)
        o1.refresh_from_db()
        self.assertEqual(o1.status, 'order_placement')

        # 2. Advance to preparing -> hold -> resume back to preparing (NOT plant_approval)
        self.assertEqual(admin_c.patch(f'/api/orders/{o1.id}/status/', {'status': 'plant_approval'}, format='json').status_code, 200)
        self.assertEqual(admin_c.patch(f'/api/orders/{o1.id}/status/', {'status': 'preparing'}, format='json').status_code, 200)

        hold2 = admin_c.post(f'/api/orders/{o1.id}/hold/', {
            'reason_category': 'QUALITY_INSPECTION',
            'notes': 'Lab QC check in progress',
        }, format='json')
        self.assertEqual(hold2.status_code, 200)
        res2 = admin_c.post(f'/api/orders/{o1.id}/resume/', {}, format='json')
        self.assertEqual(res2.status_code, 200)
        o1.refresh_from_db()
        self.assertEqual(o1.status, 'preparing')
        self.assertEqual(o1.branding_requirement, 'Client Custom Brand XYZ')

        # Verify history persisted
        hist = OrderStatusHistory.objects.filter(order=o1).order_by('created_at', 'id')
        self.assertGreaterEqual(hist.count(), 6)

        # 3. Complete lifecycle to delivered
        self.assertEqual(admin_c.patch(f'/api/orders/{o1.id}/status/', {'status': 'dispatch'}, format='json').status_code, 200)
        self.assertEqual(admin_c.patch(f'/api/orders/{o1.id}/status/', {'status': 'out_for_delivery'}, format='json').status_code, 200)
        self.assertEqual(admin_c.patch(f'/api/orders/{o1.id}/status/', {'status': 'delivered'}, format='json').status_code, 200)

        # 4. Negative edge cases
        # Hold delivered order -> 400
        bad_hold = admin_c.post(f'/api/orders/{o1.id}/hold/', {
            'reason_category': 'OTHER',
            'notes': 'Cannot hold delivered',
        }, format='json')
        self.assertEqual(bad_hold.status_code, 400)

        # Resume non-held order -> 400
        bad_resume = admin_c.post(f'/api/orders/{o1.id}/resume/', {}, format='json')
        self.assertEqual(bad_resume.status_code, 400)

        # Invalid transition from delivered -> preparing -> 400
        bad_trans = admin_c.patch(f'/api/orders/{o1.id}/status/', {'status': 'preparing'}, format='json')
        self.assertEqual(bad_trans.status_code, 400)

        # Restricted employee & customer blocked -> 403
        o2 = self._create_order(status='order_placement')
        self.assertEqual(emp_c.patch(f'/api/orders/{o2.id}/status/', {'status': 'plant_approval'}, format='json').status_code, 403)
        self.assertEqual(emp_c.post(f'/api/orders/{o2.id}/hold/', {'reason_category': 'OTHER', 'notes': 'No perm'}, format='json').status_code, 403)
        self.assertEqual(cust_c.patch(f'/api/orders/{o2.id}/status/', {'status': 'plant_approval'}, format='json').status_code, 403)
