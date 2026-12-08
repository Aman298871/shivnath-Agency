from django.db import migrations


def forward_update_official_branding(apps, schema_editor):
    Product = apps.get_model('products', 'Product')
    updates = {
        'SHV-200': ('SHIVNATH AGENCIES 200ml Event Bottle', 'products/shv_200.png'),
        'SHV-250': ('SHIVNATH AGENCIES 250ml Mini Bottle', 'products/shv_250.png'),
        'SHV-500': ('SHIVNATH AGENCIES 500ml Travel Bottle', 'products/shv_500.png'),
        'SHV-1L': ('SHIVNATH AGENCIES 1 Litre Premium Mineral Bottle', 'products/shv_1l.png'),
        'SHV-20L': ('SHIVNATH AGENCIES 20 Litre Dispenser Jar', 'products/shv_20l.jpg'),
    }
    for sku, (official_name, official_img) in updates.items():
        Product.objects.filter(sku=sku).update(name=official_name, image=official_img)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ('products', '0011_product_carton_price_product_discount_price_and_more'),
    ]

    operations = [
        migrations.RunPython(forward_update_official_branding, noop_reverse),
    ]
