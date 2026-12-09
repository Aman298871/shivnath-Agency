from datetime import date, timedelta
from decimal import Decimal
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from rest_framework.test import APITestCase

from accounts.models import UserProfile
from inventory.models import ProductionBatch
from inventory.services import apply_custom_batch_pricing_atomic
from products.models import Product


class CustomBatchPricingBasisTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username='admin_cb_test',
            email='admin_cb@example.com',
            password='Password123!',
            is_staff=True,
            is_superuser=True,
        )
        UserProfile.objects.update_or_create(user=self.admin, defaults={'role': 'admin', 'phone': '9999998888'})
        self.product = Product.objects.create(
            name='Custom 500ml Bottle',
            sku='SHV-CB-500',
            size='500ml',
            price=10.00,
            stock=0,
        )

    def _make_batch(self, qty=240, upb=24, boxes=10, code='B1'):
        return ProductionBatch.objects.create(
            product=self.product,
            batch_number=f'CB-{code}',
            manufacture_date=date.today(),
            expiry_date=date.today() + timedelta(days=180),
            quantity_produced_units=qty,
            quantity_remaining_company=qty,
            units_per_box=upb,
            total_boxes=boxes,
            is_custom_batch=True,
            client_name='Demo Client',
        )

    def test_scenario_a_per_box_92(self):
        batch = self._make_batch(qty=240, upb=24, boxes=10, code='A')
        updated = apply_custom_batch_pricing_atomic(batch, {
            'pricing_basis': 'PER_BOX',
            'total_boxes': 10,
            'units_per_box': 24,
            'entered_price': '92.00',
            'apply_gst': False,
        }, actor=self.admin, is_initial=True)
        self.assertEqual(updated.pricing_basis, 'PER_BOX')
        self.assertEqual(updated.entered_price, Decimal('92.00'))
        self.assertEqual(updated.selling_price_per_peti, Decimal('92.00'))
        self.assertEqual(updated.selling_price_per_unit, Decimal('3.83'))
        self.assertEqual(updated.total_order_amount, Decimal('920.00'))
        self.assertEqual(updated.final_order_amount, Decimal('920.00'))

    def test_scenario_b_per_unit_92(self):
        batch = self._make_batch(qty=240, upb=24, boxes=10, code='B')
        updated = apply_custom_batch_pricing_atomic(batch, {
            'pricing_basis': 'PER_UNIT',
            'total_boxes': 10,
            'units_per_box': 24,
            'entered_price': '92.00',
            'apply_gst': False,
        }, actor=self.admin, is_initial=True)
        self.assertEqual(updated.pricing_basis, 'PER_UNIT')
        self.assertEqual(updated.entered_price, Decimal('92.00'))
        self.assertEqual(updated.selling_price_per_unit, Decimal('92.00'))
        self.assertEqual(updated.selling_price_per_peti, Decimal('2208.00'))
        self.assertEqual(updated.total_order_amount, Decimal('22080.00'))

    def test_scenario_c_unit_only_100_at_5(self):
        batch = self._make_batch(qty=100, upb=1, boxes=0, code='C')
        updated = apply_custom_batch_pricing_atomic(batch, {
            'pricing_basis': 'PER_UNIT',
            'total_boxes': 0,
            'units_per_box': 1,
            'entered_price': '5.00',
            'apply_gst': False,
        }, actor=self.admin, is_initial=True)
        self.assertEqual(updated.pricing_basis, 'PER_UNIT')
        self.assertEqual(updated.selling_price_per_unit, Decimal('5.00'))
        self.assertEqual(updated.total_order_amount, Decimal('500.00'))

    def test_scenario_d_per_box_2208_equivalent_92(self):
        batch = self._make_batch(qty=240, upb=24, boxes=10, code='D')
        updated = apply_custom_batch_pricing_atomic(batch, {
            'pricing_basis': 'PER_BOX',
            'total_boxes': 10,
            'units_per_box': 24,
            'entered_price': '2208.00',
            'apply_gst': False,
        }, actor=self.admin, is_initial=True)
        self.assertEqual(updated.selling_price_per_peti, Decimal('2208.00'))
        self.assertEqual(updated.selling_price_per_unit, Decimal('92.00'))
        self.assertEqual(updated.total_order_amount, Decimal('22080.00'))

    def test_validation_guards(self):
        batch = self._make_batch(qty=240, upb=24, boxes=10, code='V1')
        with self.assertRaises(ValidationError):
            apply_custom_batch_pricing_atomic(batch, {
                'pricing_basis': 'INVALID',
            }, actor=self.admin)

        with self.assertRaises(ValidationError):
            apply_custom_batch_pricing_atomic(batch, {
                'pricing_basis': 'PER_BOX',
                'total_boxes': 0,
                'units_per_box': 24,
                'entered_price': '92.00',
            }, actor=self.admin)

        with self.assertRaises(ValidationError):
            apply_custom_batch_pricing_atomic(batch, {
                'pricing_basis': 'PER_UNIT',
                'entered_price': '-10.00',
            }, actor=self.admin)
