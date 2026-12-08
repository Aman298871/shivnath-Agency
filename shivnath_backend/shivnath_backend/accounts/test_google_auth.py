from unittest.mock import patch
from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import FranchiseProfile, UserProfile


class GoogleAuthFlowTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    @patch('accounts.auth_qr_views.GoogleAuthView._verify_google_id_token')
    def test_01_new_google_user_registered_as_customer(self, mock_verify):
        mock_verify.return_value = {
            'sub': 'google-sub-new-1',
            'email': 'new.customer@gmail.com',
            'name': 'New Google Customer',
            'email_verified': 'true',
        }
        res = self.client.post('/api/auth/google/', {'id_token': 'dummy-token'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['success'])
        self.assertEqual(res.data['user']['role'], 'customer')
        self.assertEqual(res.data['user']['email'], 'new.customer@gmail.com')
        self.assertTrue(bool(res.data.get('access')))

        prof = UserProfile.objects.get(google_sub='google-sub-new-1')
        self.assertEqual(prof.role, 'customer')
        self.assertEqual(prof.auth_provider, 'google')

    @patch('accounts.auth_qr_views.GoogleAuthView._verify_google_id_token')
    def test_02_existing_email_password_customer_links_without_duplicate(self, mock_verify):
        user = User.objects.create_user('existing_cust', 'existing.cust@gmail.com', 'Secret@123')
        prof, _ = UserProfile.objects.update_or_create(
            user=user,
            defaults={'role': 'Customer', 'phone': '9876543210', 'city': 'Raipur'},
        )
        mock_verify.return_value = {
            'sub': 'google-sub-link-2',
            'email': 'existing.cust@gmail.com',
            'name': 'Existing Customer',
            'email_verified': 'true',
        }
        res = self.client.post('/api/auth/google/', {'id_token': 'dummy-token'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(User.objects.filter(email__iexact='existing.cust@gmail.com').count(), 1)
        self.assertEqual(res.data['user']['role'], 'customer')
        prof.refresh_from_db()
        self.assertEqual(prof.google_sub, 'google-sub-link-2')
        self.assertEqual(prof.phone, '9876543210')

    @patch('accounts.auth_qr_views.GoogleAuthView._verify_google_id_token')
    def test_03_existing_admin_or_franchise_account_rejected_with_clear_role_message(self, mock_verify):
        adm = User.objects.create_superuser('adm_google', 'adm.owner@gmail.com', 'Admin@123')
        UserProfile.objects.update_or_create(user=adm, defaults={'role': 'admin', 'phone': '9000011111'})

        mock_verify.return_value = {
            'sub': 'google-sub-adm-3',
            'email': 'adm.owner@gmail.com',
            'name': 'Admin Owner',
            'email_verified': 'true',
        }
        res_adm = self.client.post('/api/auth/google/', {'id_token': 'dummy-token'}, format='json')
        self.assertEqual(res_adm.status_code, 403)
        self.assertIn('Admin', res_adm.data['message'])
        self.assertEqual(UserProfile.objects.get(user=adm).role, 'admin')

        fr_u = User.objects.create_user('fr_google', 'fr.partner@gmail.com', 'Fr@12345')
        UserProfile.objects.update_or_create(user=fr_u, defaults={'role': 'franchise', 'phone': '9000022222'})
        FranchiseProfile.objects.update_or_create(
            user=fr_u,
            defaults={'business_name': 'Partner Water', 'city': 'Raipur', 'address': 'Raipur', 'status': 'approved'},
        )
        mock_verify.return_value = {
            'sub': 'google-sub-fr-4',
            'email': 'fr.partner@gmail.com',
            'name': 'Franchise Partner',
            'email_verified': 'true',
        }
        res_fr = self.client.post('/api/auth/google/', {'id_token': 'dummy-token'}, format='json')
        self.assertEqual(res_fr.status_code, 403)
        self.assertIn('Franchise', res_fr.data['message'])
        self.assertEqual(UserProfile.objects.get(user=fr_u).role, 'franchise')
