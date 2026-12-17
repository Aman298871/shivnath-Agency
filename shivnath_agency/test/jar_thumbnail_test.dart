import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shivnath_agency/core/widgets/product_thumbnail.dart';
import 'package:shivnath_agency/models/product_model.dart';

void main() {
  testWidgets('ProductThumbnail renders 20L stickered jar for SHV-20L and STOCK-JAR-20L', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Column(
            children: [
              ProductThumbnail.fromMap(
                data: {
                  'sku': 'SHV-20L',
                  'name': 'SHIVNATH AGENCIES 20 Litre Dispenser Jar',
                  'size': '20L',
                  'image': 'http://127.0.0.1:8022/media/products/shv_20l.jpg',
                },
                width: 80,
                height: 80,
              ),
              ProductThumbnail.fromMap(
                data: {
                  'sku': 'STOCK-JAR-20L',
                  'name': 'SHIVNATH AGENCIES 20L Purity Jar',
                  'size': '20L',
                  'image': '',
                },
                width: 80,
                height: 80,
              ),
            ],
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byType(ProductThumbnail), findsNWidgets(2));
    expect(find.byType(Image), findsAtLeastNWidgets(2));
    expect(
      ProductModel.resolveAssetFallback(
        sku: 'SHV-20L',
        name: 'SHIVNATH AGENCIES 20 Litre Dispenser Jar',
        size: '20L',
      ),
      'assets/images/products/shv_20l.jpg',
    );
    expect(tester.takeException(), isNull);
  });
}
