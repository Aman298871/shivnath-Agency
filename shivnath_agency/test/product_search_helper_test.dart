import 'package:flutter_test/flutter_test.dart';
import 'package:shivnath_agency/core/utils/product_search_helper.dart';
import 'package:shivnath_agency/models/product_model.dart';

void main() {
  final sampleProducts = [
    ProductModel.fromJson({
      'id': 1,
      'name': 'SHIVNATH AGENCIES 200ml Event Bottle',
      'sku': 'SHV-200',
      'size': '200 ML',
      'package_type': 'BOTTLE',
      'category': 'Water Bottles',
      'price': 5.0,
    }),
    ProductModel.fromJson({
      'id': 2,
      'name': 'SHIVNATH AGENCIES 250ml Mini Bottle',
      'sku': 'SHV-250',
      'size': '250 ML',
      'package_type': 'BOTTLE',
      'category': 'Water Bottles',
      'price': 6.0,
    }),
    ProductModel.fromJson({
      'id': 3,
      'name': 'SHIVNATH AGENCIES 500ml Travel Bottle',
      'sku': 'SHV-500',
      'size': '500 ML',
      'package_type': 'BOTTLE',
      'category': 'Water Bottles',
      'price': 10.0,
    }),
    ProductModel.fromJson({
      'id': 20,
      'name': 'Bhoomi 500ml Bottle',
      'sku': 'BH-500ML',
      'size': '500 ml',
      'package_type': 'BOTTLE',
      'category': 'Water Bottles',
      'price': 20.0,
    }),
    ProductModel.fromJson({
      'id': 22,
      'name': 'SHIVNATH AGENCIES 1L Stage1.1',
      'sku': 'SHV-1L-S1',
      'size': '',
      'package_type': 'BOTTLE',
      'category': 'Bottle',
      'price': 20.0,
    }),
    ProductModel.fromJson({
      'id': 5,
      'name': 'SHIVNATH AGENCIES 20 Litre Dispenser Jar',
      'sku': 'SHV-20L',
      'size': '20 Litre',
      'package_type': 'JAR',
      'category': 'Water Jars',
      'price': 60.0,
    }),
  ];

  List<String> searchNames(String q) => sampleProducts
      .where((p) => matchesProductSearch(p, q))
      .map((p) => p.name)
      .toList();

  test('Matches case-insensitively, trims spaces, and handles size synonyms', () {
    expect(searchNames('SHIVNATH AGENCIES').length, 5);
    expect(searchNames('  shivnath agencies  ').length, 5);
    expect(searchNames('250ml'), ['SHIVNATH AGENCIES 250ml Mini Bottle']);
    expect(searchNames('  250 ML '), ['SHIVNATH AGENCIES 250ml Mini Bottle']);
    expect(searchNames('500ml'), [
      'SHIVNATH AGENCIES 500ml Travel Bottle',
      'Bhoomi 500ml Bottle',
    ]);
    expect(searchNames('1 Litre'), ['SHIVNATH AGENCIES 1L Stage1.1']);
    expect(searchNames('20 Litre'), ['SHIVNATH AGENCIES 20 Litre Dispenser Jar']);
    expect(searchNames('Mini Bottle'), ['SHIVNATH AGENCIES 250ml Mini Bottle']);
    expect(searchNames('Jar'), ['SHIVNATH AGENCIES 20 Litre Dispenser Jar']);
    expect(searchNames('Bottle').length, 5);
    expect(searchNames(''), hasLength(6));
    expect(searchNames('NonExistentXYZ'), isEmpty);
  });
}
