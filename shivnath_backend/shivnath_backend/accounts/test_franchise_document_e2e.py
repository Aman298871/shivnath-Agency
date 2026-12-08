import tempfile
import shutil
from django.test import override_settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase, APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.models import UserProfile, FranchiseProfile, DealerDocument

User = get_user_model()


class FranchiseDocumentAccessE2ETests(APITestCase):
    def setUp(self):
        self.temp_media = tempfile.mkdtemp(prefix='ww_doc_test_')
        self.addCleanup(lambda: shutil.rmtree(self.temp_media, ignore_errors=True))

        self.admin = User.objects.create_user(username='doc_admin', password='Password@123', is_superuser=True, is_staff=True)
        UserProfile.objects.update_or_create(user=self.admin, defaults={'role': 'super_admin'})

        self.customer = User.objects.create_user(username='doc_customer', password='Password@123')
        UserProfile.objects.update_or_create(user=self.customer, defaults={'role': 'customer'})

        self.fr_a_user = User.objects.create_user(username='doc_fr_a', password='Password@123')
        UserProfile.objects.update_or_create(user=self.fr_a_user, defaults={'role': 'franchise'})
        self.fr_a = FranchiseProfile.objects.create(
            user=self.fr_a_user,
            business_name='Franchise Alpha',
            city='Raipur',
            status='approved',
        )

        self.fr_b_user = User.objects.create_user(username='doc_fr_b', password='Password@123')
        UserProfile.objects.update_or_create(user=self.fr_b_user, defaults={'role': 'franchise'})
        self.fr_b = FranchiseProfile.objects.create(
            user=self.fr_b_user,
            business_name='Franchise Beta',
            city='Bilaspur',
            status='approved',
        )

    def _auth_client(self, user):
        c = APIClient()
        token = str(RefreshToken.for_user(user).access_token)
        c.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        return c

    def test_all_document_types_upload_preview_download_and_negative_security(self):
        with override_settings(MEDIA_ROOT=self.temp_media):
            fr_a_client = self._auth_client(self.fr_a_user)
            admin_client = self._auth_client(self.admin)
            fr_b_client = self._auth_client(self.fr_b_user)
            cust_client = self._auth_client(self.customer)
            anon_client = APIClient()

            samples = [
                ('FSSAI_CERTIFICATE', '12345678901234', 'fssai_cert.pdf', b'%PDF-1.4\n%Test FSSAI PDF\n%%EOF', 'application/pdf'),
                ('AADHAAR', 'XXXX-XXXX-1234', 'aadhaar_kyc.pdf', b'%PDF-1.4\n%Test Aadhaar PDF\n%%EOF', 'application/pdf'),
                ('PAN', 'ABCDE1234F', 'pan_card.jpg', b'\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9', 'image/jpeg'),
                ('GST', '22ABCDE1234F1Z5', 'gst_cert.png', b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde', 'image/png'),
                ('TRADE_LICENSE', 'TL-2026-001', 'trade_lic.webp', b'RIFF\x1a\x00\x00\x00WEBPVP8 \x0e\x00\x00\x00\x00\x00\x00\x00', 'image/webp'),
            ]

            created_docs = []
            for doc_type, doc_num, fname, raw_bytes, expected_mime in samples:
                upload = SimpleUploadedFile(fname, raw_bytes, content_type=expected_mime)
                res = fr_a_client.post(
                    '/api/accounts/dealers/documents/',
                    {'document_type': doc_type, 'document_number': doc_num, 'document_file': upload},
                    format='multipart',
                )
                self.assertEqual(res.status_code, 201, res.content)
                doc_id = res.data['document_id']
                db_doc = DealerDocument.objects.get(pk=doc_id)
                self.assertEqual(db_doc.dealer_id, self.fr_a.id)
                self.assertEqual(db_doc.document_type, doc_type)
                self.assertTrue(db_doc.document_file.storage.exists(db_doc.document_file.name))
                created_docs.append((doc_id, expected_mime, raw_bytes, db_doc))

            # Admin list check
            list_res = admin_client.get(f'/api/accounts/dealers/{self.fr_a.id}/documents/')
            self.assertEqual(list_res.status_code, 200)
            self.assertEqual(len(list_res.data['documents']), len(samples))
            for item in list_res.data['documents']:
                self.assertTrue(item['file_exists'])
                self.assertIn('/view/', item['document_url'])
                self.assertIn('/download/', item['download_url'])

            # Fresh admin session (simulating logout/login & server restart persistence)
            fresh_admin_client = self._auth_client(self.admin)
            for doc_id, expected_mime, raw_bytes, _ in created_docs:
                view_res = fresh_admin_client.get(f'/api/accounts/dealers/documents/{doc_id}/view/')
                self.assertEqual(view_res.status_code, 200)
                self.assertIn(expected_mime.split('/')[1], view_res['Content-Type'].lower())
                view_bytes = b''.join(view_res.streaming_content)
                self.assertEqual(view_bytes, raw_bytes)

                dl_res = fresh_admin_client.get(f'/api/accounts/dealers/documents/{doc_id}/download/')
                self.assertEqual(dl_res.status_code, 200)
                self.assertIn('attachment;', dl_res.get('Content-Disposition', ''))
                dl_bytes = b''.join(dl_res.streaming_content)
                self.assertEqual(dl_bytes, raw_bytes)

            # Negative tests
            first_doc_id, _, _, first_db_doc = created_docs[0]
            self.assertEqual(anon_client.get(f'/api/accounts/dealers/documents/{first_doc_id}/view/').status_code, 401)
            self.assertEqual(cust_client.get(f'/api/accounts/dealers/documents/{first_doc_id}/view/').status_code, 403)
            self.assertEqual(fr_b_client.get(f'/api/accounts/dealers/documents/{first_doc_id}/view/').status_code, 403)
            self.assertEqual(fr_b_client.get(f'/api/accounts/dealers/{self.fr_a.id}/documents/').status_code, 403)
            self.assertEqual(admin_client.get('/api/accounts/dealers/documents/999999/view/').status_code, 404)

            # Invalid / expired token
            bad_client = APIClient()
            bad_client.credentials(HTTP_AUTHORIZATION='Bearer invalid.jwt.token')
            self.assertEqual(bad_client.get(f'/api/accounts/dealers/documents/{first_doc_id}/view/').status_code, 401)

            # Unsupported file format rejection
            bad_file = SimpleUploadedFile('malware.exe', b'MZ\x90\x00', content_type='application/x-msdownload')
            bad_up = fr_a_client.post(
                '/api/accounts/dealers/documents/',
                {'document_type': 'PAN', 'document_number': 'ABCDE1234F', 'document_file': bad_file},
                format='multipart',
            )
            self.assertEqual(bad_up.status_code, 400)

            # Missing file on storage returns clear 404
            first_db_doc.document_file.storage.delete(first_db_doc.document_file.name)
            missing_res = admin_client.get(f'/api/accounts/dealers/documents/{first_doc_id}/view/')
            self.assertEqual(missing_res.status_code, 404)
            self.assertIn('does not exist on storage', str(missing_res.data))
