import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shivnath_agency/core/providers/auth_provider.dart';
import 'package:shivnath_agency/core/providers/product_provider.dart';
import 'package:shivnath_agency/features/admin/inventory/dealer_stock_request_fulfillment_screen.dart';
import 'package:shivnath_agency/features/franchise/categories/franchise_categories_screen.dart';
import 'package:shivnath_agency/features/franchise/customers/franchise_customer_stocks_screen.dart';
import 'package:shivnath_agency/features/franchise/customers/franchise_customers_screen.dart';
import 'package:shivnath_agency/features/franchise/dashboard/franchise_dashboard_screen.dart';
import 'package:shivnath_agency/features/franchise/documents/franchise_documents_screen.dart';
import 'package:shivnath_agency/features/franchise/franchise_main_screen.dart';
import 'package:shivnath_agency/features/franchise/franchise_settings_screen.dart';
import 'package:shivnath_agency/features/franchise/inventory/dealer_stock_screen.dart';
import 'package:shivnath_agency/features/franchise/inventory/franchise_inventory_screen.dart';
import 'package:shivnath_agency/features/franchise/invoices/dealer_credit_ledger_screen.dart';
import 'package:shivnath_agency/features/franchise/invoices/franchise_invoices_screen.dart';
import 'package:shivnath_agency/features/franchise/notifications/franchise_notifications_screen.dart';
import 'package:shivnath_agency/features/franchise/orders/franchise_orders_screen.dart';
import 'package:shivnath_agency/features/franchise/payments/franchise_payments_screen.dart';
import 'package:shivnath_agency/features/franchise/products/franchise_moq_dialog.dart';
import 'package:shivnath_agency/features/franchise/products/franchise_products_screen.dart';
import 'package:shivnath_agency/features/franchise/profile/franchise_profile_screen.dart';
import 'package:shivnath_agency/features/franchise/quotations/franchise_quotations_screen.dart';
import 'package:shivnath_agency/features/franchise/reports/franchise_reports_screen.dart';
import 'package:shivnath_agency/features/franchise/territory/franchise_territory_screen.dart';

void main() {
  final viewports = <String, Size>{
    '320x568': const Size(320, 568),
    '360x640': const Size(360, 640),
    '360x800': const Size(360, 800),
    '375x812': const Size(375, 812),
    '390x844': const Size(390, 844),
    '412x915': const Size(412, 915),
    '432x932': const Size(432, 932),
    '768x1024': const Size(768, 1024),
    '1024x768': const Size(1024, 768),
    '1280x800': const Size(1280, 800),
  };

  final screens = <String, Widget Function()>{
    'FranchiseMainScreen': () => const FranchiseMainScreen(),
    'FranchiseDashboardScreen': () => const FranchiseDashboardScreen(),
    'FranchiseOrdersScreen': () => const FranchiseOrdersScreen(),
    'FranchiseCustomersScreen': () => const FranchiseCustomersScreen(),
    'FranchiseCustomerStocksScreen': () => const FranchiseCustomerStocksScreen(),
    'FranchiseProductsScreen': () => const FranchiseProductsScreen(),
    'FranchiseCategoriesScreen': () => const FranchiseCategoriesScreen(),
    'DealerStockScreen': () => const DealerStockScreen(),
    'FranchiseInventoryScreen': () => const FranchiseInventoryScreen(),
    'DealerCreditLedgerScreen': () => const DealerCreditLedgerScreen(),
    'FranchiseDocumentsScreen': () => const FranchiseDocumentsScreen(),
    'FranchiseNotificationsScreen': () => const FranchiseNotificationsScreen(),
    'FranchiseProfileScreen': () => const FranchiseProfileScreen(),
    'FranchiseSettingsScreen': () => const FranchiseSettingsScreen(),
    'FranchiseReportsScreen': () => const FranchiseReportsScreen(),
    'FranchiseQuotationsScreen': () => const FranchiseQuotationsScreen(),
    'FranchiseTerritoryScreen': () => const FranchiseTerritoryScreen(),
    'FranchiseInvoicesScreen': () => const FranchiseInvoicesScreen(),
    'FranchisePaymentsScreen': () => const FranchisePaymentsScreen(),
    'FranchiseMoqDialog': () => const Scaffold(body: FranchiseMoqDialog()),
    'DealerStockRequestFulfillmentScreen': () => DealerStockRequestFulfillmentScreen(
          requestId: 99,
          isFranchiseView: true,
          initialRequest: {
            'id': 99,
            'request_number': 'SR-2026-0099-LONG-REQ-CODE',
            'franchise_name': 'Shivnath Water - Raipur East Wholesale & Distribution Hub',
            'territory': 'East Raipur • Budhapara / Purani Basti / Civil Lines',
            'status': 'DISPATCHED',
            'requested_at': '2026-12-15T10:30:00Z',
            'dealer_notes': 'Urgent delivery before evening slot.',
            'items': [
              {
                'id': 1,
                'product_name': 'SHIVNATH AGENCIES 20 Litre Dispenser Jar (Packaged Drinking Water)',
                'requested_qty': 120,
                'approved_qty': 120,
                'dispatched_qty': 120,
                'delivered_qty': 0,
                'unit_price': 45.0,
              }
            ],
          },
        ),
  };

  Future<void> pumpAndCheck(
    WidgetTester tester, {
    required String label,
    required Size size,
    required double textScale,
    required Widget child,
  }) async {
    final errors = <String>[];
    final prevOnError = FlutterError.onError;
    FlutterError.onError = (FlutterErrorDetails details) {
      final msg = details.exceptionAsString();
      if (msg.contains('overflowed') ||
          msg.contains('RenderFlex') ||
          msg.contains('BoxConstraints') ||
          msg.contains('unbounded')) {
        errors.add(msg.split('\n').first);
      }
    };

    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    try {
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider(create: (_) => AuthProvider()),
            ChangeNotifierProvider(create: (_) => ProductProvider()),
          ],
          child: MaterialApp(
            theme: ThemeData.light(),
            builder: (ctx, w) => MediaQuery(
              data: MediaQuery.of(ctx).copyWith(
                textScaler: TextScaler.linear(textScale),
              ),
              child: w!,
            ),
            home: child,
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
    } finally {
      FlutterError.onError = prevOnError;
    }

    final ex = tester.takeException();
    if (ex != null) {
      errors.add(ex.toString());
    }
    expect(
      errors,
      isEmpty,
      reason: 'Layout/overflow error on $label @ ${size.width.toInt()}x${size.height.toInt()} scale=$textScale: $errors',
    );
  }

  group('Franchise Full Responsive Audit (10 viewports + text scales)', () {
    for (final entry in screens.entries) {
      final screenName = entry.key;
      final builder = entry.value;

      // Test all 10 viewports at scale 1.0
      for (final vp in viewports.entries) {
        testWidgets('$screenName @ ${vp.key} (1.0x)', (tester) async {
          await pumpAndCheck(
            tester,
            label: screenName,
            size: vp.value,
            textScale: 1.0,
            child: builder(),
          );
        });
      }

      // Test text scales 1.3, 1.5, 2.0 on compact 360x800 & 320x568
      for (final scale in [1.3, 1.5, 2.0]) {
        testWidgets('$screenName @ 360x800 (${scale}x)', (tester) async {
          await pumpAndCheck(
            tester,
            label: screenName,
            size: const Size(360, 800),
            textScale: scale,
            child: builder(),
          );
        });
      }

      testWidgets('$screenName @ 320x568 (2.0x)', (tester) async {
        await pumpAndCheck(
          tester,
          label: screenName,
          size: const Size(320, 568),
          textScale: 2.0,
          child: builder(),
        );
      });
    }
  });
}
