import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shivnath_agency/core/utils/safe_parse.dart';
import 'package:shivnath_agency/features/admin/inventory/admin_stock_movement_screen.dart';
import 'package:shivnath_agency/features/admin/inventory/custom_batch_pricing.dart';

class _MockStockHttpOverrides extends HttpOverrides {
  @override
  HttpClient createHttpClient(SecurityContext? context) => _MockClient();
}

class _MockClient implements HttpClient {
  @override
  bool autoUncompress = true;
  @override
  Future<HttpClientRequest> openUrl(String method, Uri url) async => _MockReq(url);
  @override
  Future<HttpClientRequest> getUrl(Uri url) => openUrl('GET', url);
  @override
  void close({bool force = false}) {}
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _MockReq implements HttpClientRequest {
  final Uri url;
  _MockReq(this.url);
  @override
  HttpHeaders get headers => _MockHeaders();
  @override
  Encoding encoding = utf8;
  @override
  bool followRedirects = true;
  @override
  int maxRedirects = 5;
  @override
  bool persistentConnection = true;
  @override
  bool bufferOutput = true;
  @override
  int contentLength = -1;
  @override
  void add(List<int> data) {}
  @override
  Future<void> addStream(Stream<List<int>> stream) async {}
  @override
  Future<HttpClientResponse> close() async {
    dynamic body = {};
    if (url.path.contains('/api/products/')) {
      body = {
        'results': [
          {'id': '1', 'name': 'SHIVNATH AGENCIES 1L Bottle', 'sku': 'SHV-1L', 'stock': '120', 'units_per_case': '12', 'status': 'Active'},
        ],
      };
    } else if (url.path.contains('/api/inventory/raw-materials/')) {
      body = {
        'raw_materials': [
          {'id': '10', 'name': '1L Preform', 'sku': 'RM-PRE-1L', 'current_stock': '500.00', 'is_active': true},
        ],
      };
    } else if (url.path.contains('/api/inventory/ledger/')) {
      // DRF DecimalField returns String quantities like "120.00" and "-24.00"
      body = {
        'transactions': [
          {'id': 1, 'item_name': 'SHIVNATH AGENCIES 1L Bottle', 'transaction_type': 'STOCK_IN', 'quantity': '120.00', 'actor_name': 'Admin', 'timestamp': '2026-12-08'},
          {'id': 2, 'item_name': 'SHIVNATH AGENCIES 1L Bottle', 'transaction_type': 'SALE', 'quantity': '-24.00', 'actor_name': 'Admin', 'timestamp': '2026-12-08'},
        ],
      };
    }
    return _MockResp(200, utf8.encode(jsonEncode(body)));
  }
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _MockHeaders implements HttpHeaders {
  @override
  void set(String name, Object value, {bool preserveHeaderCase = false}) {}
  @override
  void add(String name, Object value, {bool preserveHeaderCase = false}) {}
  @override
  void forEach(void Function(String name, List<String> values) action) {}
  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _MockResp extends Stream<List<int>> implements HttpClientResponse {
  @override
  final int statusCode;
  final List<int> _bytes;
  _MockResp(this.statusCode, this._bytes);
  @override
  int get contentLength => _bytes.length;
  @override
  HttpHeaders get headers => _MockHeaders();
  @override
  bool get isRedirect => false;
  @override
  bool get persistentConnection => false;
  @override
  List<RedirectInfo> get redirects => const [];
  @override
  String get reasonPhrase => 'OK';
  @override
  HttpClientResponseCompressionState get compressionState => HttpClientResponseCompressionState.notCompressed;
  @override
  StreamSubscription<List<int>> listen(void Function(List<int> event)? onData, {Function? onError, void Function()? onDone, bool? cancelOnError}) {
    return Stream<List<int>>.fromIterable([_bytes]).listen(onData, onError: onError, onDone: onDone, cancelOnError: cancelOnError);
  }
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() => HttpOverrides.global = _MockStockHttpOverrides());
  tearDownAll(() => HttpOverrides.global = null);

  group('SafeParse & Custom Batch Parity Tests', () {
    test('SafeParse handles int, double, numeric String, empty, null safely', () {
      expect(SafeParse.toDouble('120.00'), 120.0);
      expect(SafeParse.toDouble('-24.50'), -24.5);
      expect(SafeParse.toDouble(42), 42.0);
      expect(SafeParse.toDouble(''), 0.0);
      expect(SafeParse.toDouble(null, 5.0), 5.0);
      expect(SafeParse.toInt('240.00'), 240);
      expect(SafeParse.tryInt('abc'), isNull);
    });

    test('CustomBatchPricingCalculator matches backend UNIT costing & 10 boxes * 24 = 240 units', () {
      const boxes = 10;
      const upb = 24;
      const totalUnits = boxes * upb; // 240
      final summary = CustomBatchPricingCalculator.calculate(
        const CustomBatchPricingInput(
          totalUnits: totalUnits,
          totalBoxes: boxes,
          unitsPerBox: upb,
          costingUnit: 'UNIT',
          pricingBasis: 'PER_UNIT',
          components: [
            CustomComponentCost(name: 'Bottle', quantityPerUnit: 1, unitPrice: 8.0),
            CustomComponentCost(name: 'Cap', quantityPerUnit: 1, unitPrice: 2.0),
          ],
          perUnitAdditionalCharges: 1.0,
          additionalCharges: 240.0, // 1.0/unit
          marginType: 'PERCENT',
          marginValue: 25.0, // (8+2+1+1)*1.25 = 15.00/unit
          discountAmount: 100.0, // 15*240 - 100 = 3500.00
          applyGst: true, // +18% = 630.00 => 4130.00
          amountReceived: 1000.0,
        ),
      );
      expect(summary.componentCostPerCostingUnit, 10.0);
      expect(summary.effectiveCostPerCostingUnit, 12.0);
      expect(summary.sellingPricePerUnit, 15.0);
      expect(summary.sellingPricePerPeti, 360.0);
      expect(summary.taxableAmount, 3500.0);
      expect(summary.gstAmount, 630.0);
      expect(summary.finalOrderAmount, 4130.0);
      expect(summary.balanceDue, 3130.0);
    });

    testWidgets('AdminStockMovementScreen renders String API ledger quantities without crash or overflow at 360px', (tester) async {
      SharedPreferences.setMockInitialValues({'access_token': 'test_tok'});
      tester.view.physicalSize = const Size(360, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(const MaterialApp(home: AdminStockMovementScreen()));
      await tester.pumpAndSettle();

      expect(find.textContaining('+120'), findsOneWidget);
      expect(find.textContaining('-24'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });
}
