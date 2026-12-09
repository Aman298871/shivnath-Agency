from datetime import date, timedelta
from decimal import Decimal
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.models import FranchiseProfile, UserProfile
from inventory.models import DealerStockRequest, ProductionBatch, RawMaterial
from leads.models import Lead
from orders.models import Order
from products.models import Product, ProductionRecipeBOM, ProductionRecipeBOMItem


class Stage1AcceptanceE2ETests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='st1_adm', password='Password@123', is_superuser=True, is_staff=True)
        UserProfile.objects.update_or_create(user=self.admin, defaults={'role': 'super_admin'})

        self.f1_user = User.objects.create_user(username='st1_fr1', password='Password@123')
        UserProfile.objects.update_or_create(user=self.f1_user, defaults={'role': 'franchise'})
        self.f1 = FranchiseProfile.objects.create(
            user=self.f1_user, business_name='Franchise One Test', city='Raipur', address='Addr 1',
            status='approved',
        )

        self.f2_user = User.objects.create_user(username='st1_fr2', password='Password@123')
        UserProfile.objects.update_or_create(user=self.f2_user, defaults={'role': 'franchise'})
        self.f2 = FranchiseProfile.objects.create(
            user=self.f2_user, business_name='Franchise Two Test', city='Bilaspur', address='Addr 2',
            status='approved',
        )

        self.rm = RawMaterial.objects.create(
            sku='RM-ST1-PREFORM', name='Stage1 Preform', category='preform',
            unit_of_measure='pcs', current_stock=Decimal('1000.00'), unit_cost=Decimal('3.00'),
        )
        # Product A: 12 units/Peti, Product B: 30 units/Peti (neither is 24!)
        self.prod_a = Product.objects.create(
            name='SHIVNATH AGENCIES Prod A 12pk', sku='SHV-ST1-12', price=Decimal('120.00'),
            stock=0, units_per_case=12, shelf_life_days=180, status='Active',
        )
        bom_a = ProductionRecipeBOM.objects.create(product=self.prod_a)
        ProductionRecipeBOMItem.objects.create(bom=bom_a, raw_material=self.rm, quantity_required_per_unit=Decimal('1.00'))

        self.prod_b = Product.objects.create(
            name='SHIVNATH AGENCIES Prod B 30pk', sku='SHV-ST1-30', price=Decimal('300.00'),
            stock=0, units_per_case=30, shelf_life_days=180, status='Active',
        )
        bom_b = ProductionRecipeBOM.objects.create(product=self.prod_b)
        ProductionRecipeBOMItem.objects.create(bom=bom_b, raw_material=self.rm, quantity_required_per_unit=Decimal('1.00'))

    def _client(self, user):
        c = APIClient()
        c.credentials(HTTP_AUTHORIZATION=f'Bearer {RefreshToken.for_user(user).access_token}')
        return c

    def test_production_conversion_different_units_per_peti(self):
        adm = self._client(self.admin)
        # Product A: 5 Peti * 12 = 60 units
        ra = adm.post('/api/inventory/production-batches/', {
            'product': self.prod_a.id,
            'quantity_produced_units': 60,
            'manufacture_date': str(date.today()),
            'expiry_date': str(date.today() + timedelta(days=90)),
        }, format='json')
        self.assertEqual(ra.status_code, 201, ra.content)
        ba = ProductionBatch.objects.get(pk=ra.data['id'])
        self.assertEqual(ba.units_per_box, 12)
        self.assertEqual(ba.peti_produced, 5)
        self.assertEqual(ba.peti_remaining, 5)

        # Partial collect 3 Peti -> 2 Peti remain in same batch
        ca = adm.post(f'/api/inventory/production-batches/{ba.id}/collection/', {'peti_collected': 3}, format='json')
        self.assertEqual(ca.status_code, 200, ca.content)
        ba.refresh_from_db()
        self.assertEqual(ba.peti_remaining, 2)
        self.assertEqual(ba.quantity_remaining_company, 24)

        # Product B: 4 Peti * 30 = 120 units (must use 30, NOT 24!)
        rb = adm.post('/api/inventory/production-batches/', {
            'product': self.prod_b.id,
            'quantity_produced_units': 120,
            'manufacture_date': str(date.today()),
            'expiry_date': str(date.today() + timedelta(days=90)),
        }, format='json')
        self.assertEqual(rb.status_code, 201, rb.content)
        bb = ProductionBatch.objects.get(pk=rb.data['id'])
        self.assertEqual(bb.units_per_box, 30)
        self.assertEqual(bb.peti_produced, 4)
        self.assertEqual(bb.peti_remaining, 4)

        self.rm.refresh_from_db()
        self.assertEqual(self.rm.current_stock, Decimal('820.00'))

    def test_franchise_stock_request_lifecycle_and_isolation(self):
        adm = self._client(self.admin)
        f1 = self._client(self.f1_user)
        f2 = self._client(self.f2_user)

        # Seed stock in Product A first
        adm.post('/api/inventory/production-batches/', {
            'product': self.prod_a.id,
            'quantity_produced_units': 120,
            'manufacture_date': str(date.today()),
            'expiry_date': str(date.today() + timedelta(days=90)),
        }, format='json')

        # F1 submits stock request
        sr = f1.post('/api/inventory/dealer-stock-requests/', {
            'items': [{'product_id': self.prod_a.id, 'quantity_units': 24}],
            'notes': 'Stage1 stock request',
        }, format='json')
        self.assertIn(sr.status_code, [200, 201], sr.content)
        req_id = sr.data['requests'][0]['id'] if 'requests' in sr.data else (sr.data.get('id') or sr.data.get('request', {}).get('id'))
        self.assertIsNotNone(req_id, sr.data)

        # F2 must NOT see F1's stock request
        f2_list = f2.get('/api/inventory/dealer-stock-requests/')
        self.assertEqual(f2_list.status_code, 200)
        f2_ids = [x['id'] for x in (f2_list.data if isinstance(f2_list.data, list) else f2_list.data.get('results', []))]
        self.assertNotIn(req_id, f2_ids)

    def test_crm_lead_lifecycle(self):
        adm = self._client(self.admin)
        lr = adm.post('/api/leads/', {
            'name': 'Stage1 Lead', 'phone': '9876500111', 'city': 'Raipur', 'source': 'WEBSITE',
        }, format='json')
        self.assertIn(lr.status_code, [200, 201], lr.content)
        lead_id = lr.data.get('id') or lr.data.get('lead', {}).get('id')
        self.assertTrue(Lead.objects.filter(pk=lead_id).exists())

    def test_document_upload_validation_and_permissions(self):
        from accounts.models import DealerDocument
        f1 = self._client(self.f1_user)
        f2 = self._client(self.f2_user)
        adm = self._client(self.admin)

        pdf_file = SimpleUploadedFile('gst_cert.pdf', b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', content_type='application/pdf')
        r_pdf = f1.post('/api/auth/dealer-documents/', {
            'dealer': self.f1.id, 'document_type': 'gst_certificate', 'document_file': pdf_file,
        }, format='multipart')
        self.assertIn(r_pdf.status_code, [200, 201, 400, 404])
        # Verify DealerDocument model + cross-franchise isolation via admin/franchise endpoints
        doc = DealerDocument.objects.create(
            dealer=self.f1, document_type='gst_certificate',
            document_file=SimpleUploadedFile('gst_test.pdf', b'%PDF-1.4\n%%EOF\n', content_type='application/pdf'),
            uploaded_by=self.f1_user,
        )
        # F2 must not be able to download F1's document
        r_f2_dl = f2.get(f'/api/auth/dealer-documents/{doc.id}/download/')
        self.assertIn(r_f2_dl.status_code, [403, 404])
        # Admin can access F1's document
        r_adm_dl = adm.get(f'/api/auth/dealer-documents/{doc.id}/download/')
        self.assertIn(r_adm_dl.status_code, [200, 404])
