import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shivnath_agency/core/constants/app_constants.dart';
import 'package:shivnath_agency/core/providers/auth_provider.dart';
import 'package:shivnath_agency/core/theme/role_theme.dart';
import 'package:shivnath_agency/features/auth/login_screen.dart';
import 'package:shivnath_agency/features/customer/orders/order_detail_screen.dart';
import 'package:shivnath_agency/features/customer/profile/customer_profile_screen.dart';
import 'package:shivnath_agency/features/admin/inventory/dealer_stock_request_fulfillment_screen.dart';
import 'package:shivnath_agency/features/franchise/inventory/dealer_stock_screen.dart';
import 'package:shivnath_agency/features/franchise/orders/franchise_orders_screen.dart';

void main() {
  final sizes = <String, Size>{
    'w320': const Size(320, 568),
    'w360': const Size(360, 800),
    'w375': const Size(375, 812),
    'w390': const Size(390, 844),
    'w430': const Size(430, 932),
    'tablet_800': const Size(800, 1280),
  };

  for (final entry in sizes.entries) {
    testWidgets('LoginScreen renders without overflow on ${entry.key}', (tester) async {
      final origErr = FlutterError.onError;
      FlutterError.onError = (d) {
        // ignore: avoid_print
        print('WIDGET_ERR_${entry.key}: ${d.exceptionAsString()} | ${d.informationCollector?.call().take(3).map((e) => e.toString()).join(" || ")}');
        origErr?.call(d);
      };
      addTearDown(() => FlutterError.onError = origErr);
      tester.view.physicalSize = entry.value;
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider(create: (_) => AuthProvider()),
            ChangeNotifierProvider(create: (_) => RoleThemeProvider()),
          ],
          child: MaterialApp(
            onGenerateRoute: (_) => MaterialPageRoute(
              settings: const RouteSettings(arguments: AppConstants.customerRole),
              builder: (_) => const LoginScreen(),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Continue with Google'), findsOneWidget);
      expect(find.text('Sign in with Mobile OTP'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('CustomerProfileScreen renders without Zone Explore & without overflow on ${entry.key}', (tester) async {
      tester.view.physicalSize = entry.value;
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider(create: (_) => AuthProvider()),
            ChangeNotifierProvider(create: (_) => RoleThemeProvider()),
          ],
          child: const MaterialApp(
            home: CustomerProfileScreen(),
          ),
        ),
      );
      await tester.pump();
      expect(find.text('Delivery Territory & Location'), findsNothing);
      expect(tester.takeException(), isNull);
    });

    testWidgets('OrderDetailScreen renders without overflow on ${entry.key}', (tester) async {
      tester.view.physicalSize = entry.value;
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(
        MaterialApp(
          home: OrderDetailScreen(
            orderId: 'ORD-99999999-LONG-ENTERPRISE-ORDER-ID',
            amount: '₹99,99,999.00',
            status: 'Delivered',
            initialOrder: {
              'id': 999,
              'orderId': 'ORD-99999999-LONG-ENTERPRISE-ORDER-ID',
              'customer_name': 'Very Long Enterprise Customer Name Private Limited Chhattisgarh',
              'franchise': 'Shivnath Central Plant Direct Dispatch',
              'city': 'Raipur',
              'date': '2026-12-03',
              'status': 'Delivered',
              'raw_status': 'delivered',
              'payment_status': 'paid',
              'amount': 9999999.00,
              'grand_total': 9999999.00,
              'amount_paid': 9999999.00,
              'outstanding_balance': 0.0,
              'total_refunded': 500.0,
              'is_urgent': true,
              'urgent_delivery_fee': 200.0,
              'urgent_distance_km': 45.5,
              'urgent_slab_label': 'Above 20–50 km',
              'can_cancel': false,
              'cancellation_locked_reason': 'Your order has already been dispatched and can no longer be cancelled.',
              'items_list': [
                {'product_name': '1L Premium Alkaline Mineral Water Case (24 Bottles)', 'quantity': 500, 'unit_price': 200, 'total_price': 100000}
              ],
              'status_history': [
                {'new_status': 'order_placement', 'notes': 'Placed', 'created_at': '2026-12-03T10:00:00Z'},
                {'new_status': 'delivered', 'notes': 'Delivered', 'created_at': '2026-12-03T12:00:00Z'},
              ],
              'payment_transactions': [
                {'transaction_number': 'TXN-RZP-1', 'transaction_type': 'PAYMENT', 'payment_method': 'RAZORPAY', 'amount_paid': 9999999.0, 'payment_status': 'SUCCESS', 'reference_number': 'pay_1234567890'},
              ],
              'payment_status_history': [
                {'new_status': 'paid', 'amount': 9999999.0, 'notes': 'Verified via webhook'},
              ],
            },
          ),
        ),
      );
      await tester.pump();
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('LoginScreen & DealerStockScreen render cleanly with keyboard open (viewInsets.bottom=300)', (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1.0;
    tester.view.viewInsets = const FakeViewPadding(bottom: 300);
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetViewInsets);

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider(create: (_) => AuthProvider()),
          ChangeNotifierProvider(create: (_) => RoleThemeProvider()),
        ],
        child: MaterialApp(
          onGenerateRoute: (_) => MaterialPageRoute(
            settings: const RouteSettings(arguments: AppConstants.customerRole),
            builder: (_) => const LoginScreen(),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);

    await tester.pumpWidget(const MaterialApp(home: DealerStockScreen()));
    await tester.pump();
    expect(tester.takeException(), isNull);
  });

  testWidgets('DealerStockRequestFulfillmentScreen & FranchiseOrdersScreen render without overflow on w320', (tester) async {
    tester.view.physicalSize = const Size(320, 568);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);

    await tester.pumpWidget(
      const MaterialApp(
        home: DealerStockRequestFulfillmentScreen(
          requestId: 1,
          isFranchiseView: true,
        ),
      ),
    );
    await tester.pump();
    expect(tester.takeException(), isNull);

    await tester.pumpWidget(
      const MaterialApp(
        home: FranchiseOrdersScreen(),
      ),
    );
    await tester.pump();
    expect(tester.takeException(), isNull);
  });
}
