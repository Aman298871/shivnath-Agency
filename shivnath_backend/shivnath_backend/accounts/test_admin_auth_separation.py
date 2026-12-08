from decimal import Decimal
from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase, APIClient

from accounts.models import UserProfile
from products.models import Product

User = get_user_model()


class AdminAuthSeparationAndDuplicateResolutionTests(APITestCase):
    def setUp(self):
        # Mobile Admin equivalent (preserved)
        self.mobile_admin = User.objects.create_user(
            username='admin@gmail.com',
            email='admin@gmail.com',
            password='MobileAdminPassword!1',
            is_superuser=True,
            is_staff=True,
        )
        UserProfile.objects.update_or_create(user=self.mobile_admin, defaults={'role': 'super_admin'})

        # Dedicated Web Admin equivalent
        self.web_admin = User.objects.create_user(
            username='ShivnathAgency',
            email='admin@shivnathagencies.com',
            password='WebAdminPassword!2',
            is_superuser=True,
            is_staff=True,
        )
        UserProfile.objects.update_or_create(user=self.web_admin, defaults={'role': 'super_admin'})

        # Duplicate-email legacy account sharing email (verifies LoginSerializer disambiguation)
        self.dup_user = User.objects.create_user(
            username='legacy_dup_admin',
            email='admin@shivnathagencies.com',
            password='LegacyDupPassword!3',
            is_superuser=True,
            is_staff=True,
        )
        UserProfile.objects.update_or_create(user=self.dup_user, defaults={'role': 'admin'})

        self.product = Product.objects.create(
            name='SHIVNATH AGENCIES 500ml Shared Record',
            sku='SHV-AUTH-TEST',
            price=Decimal('100.00'),
            stock=250,
            status='Active',
        )

    def test_independent_logins_jwt_refresh_shared_db_and_duplicate_email_resolution(self):
        c = APIClient()

        # 1. Mobile admin logs in cleanly
        m_login = c.post('/api/accounts/login/', {
            'email': 'admin@gmail.com',
            'username': 'admin@gmail.com',
            'password': 'MobileAdminPassword!1',
        }, format='json')
        self.assertEqual(m_login.status_code, 200, m_login.content)
        m_access = m_login.data['access']
        m_refresh = m_login.data['refresh']

        # 2. Web admin logs in by email even when duplicate email exists with different password
        w_login = c.post('/api/accounts/login/', {
            'email': 'admin@shivnathagencies.com',
            'password': 'WebAdminPassword!2',
        }, format='json')
        self.assertEqual(w_login.status_code, 200, w_login.content)
        w_access = w_login.data['access']
        w_refresh = w_login.data['refresh']
        self.assertEqual(w_login.data['user']['id'], self.web_admin.id)

        # 3. Duplicate user can also log in by shared email with its own password
        d_login = c.post('/api/accounts/login/', {
            'email': 'admin@shivnathagencies.com',
            'password': 'LegacyDupPassword!3',
        }, format='json')
        self.assertEqual(d_login.status_code, 200, d_login.content)
        self.assertEqual(d_login.data['user']['id'], self.dup_user.id)

        # 4. JWT refresh works independently for both accounts
        m_ref_res = c.post('/api/token/refresh/', {'refresh': m_refresh}, format='json')
        self.assertEqual(m_ref_res.status_code, 200)
        w_ref_res = c.post('/api/token/refresh/', {'refresh': w_refresh}, format='json')
        self.assertEqual(w_ref_res.status_code, 200)

        # 5. Both see the exact same business records
        mc = APIClient()
        mc.credentials(HTTP_AUTHORIZATION=f'Bearer {m_access}')
        wc = APIClient()
        wc.credentials(HTTP_AUTHORIZATION=f'Bearer {w_access}')

        self.assertEqual(mc.get('/api/accounts/me/').status_code, 200)
        self.assertEqual(wc.get('/api/accounts/me/').status_code, 200)
        m_prods = mc.get('/api/products/').data
        w_prods = wc.get('/api/products/').data
        self.assertEqual(len(m_prods), len(w_prods))

        # 6. Changing Web Admin password does NOT affect Mobile Admin login
        self.web_admin.set_password('WebAdminRotated!9')
        self.web_admin.save()

        m_relogin = c.post('/api/accounts/login/', {
            'email': 'admin@gmail.com',
            'password': 'MobileAdminPassword!1',
        }, format='json')
        self.assertEqual(m_relogin.status_code, 200)

        w_old_fail = c.post('/api/accounts/login/', {
            'username': 'ShivnathAgency',
            'password': 'WebAdminPassword!2',
        }, format='json')
        self.assertEqual(w_old_fail.status_code, 400)

        w_new_ok = c.post('/api/accounts/login/', {
            'username': 'ShivnathAgency',
            'password': 'WebAdminRotated!9',
        }, format='json')
        self.assertEqual(w_new_ok.status_code, 200)
