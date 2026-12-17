import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shivnath_agency/features/customer/orders/custom_order_screen.dart';
import 'package:shivnath_agency/features/customer/orders/customer_custom_requests_screen.dart';
import 'package:shivnath_agency/features/admin/orders/admin_custom_pack_requests_screen.dart';

void main() {
  testWidgets('CustomOrderScreen renders cleanly at 360x640 without overflow', (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    await tester.pumpWidget(const MaterialApp(home: CustomOrderScreen()));
    await tester.pump();
    expect(find.byType(CustomOrderScreen), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('CustomerCustomRequestsScreen renders cleanly at 360x640 without overflow', (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    await tester.pumpWidget(const MaterialApp(home: CustomerCustomRequestsScreen()));
    await tester.pump();
    expect(find.byType(CustomerCustomRequestsScreen), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('AdminCustomPackRequestsScreen renders cleanly at 360x640 without overflow', (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    await tester.pumpWidget(const MaterialApp(home: AdminCustomPackRequestsScreen()));
    await tester.pump();
    expect(find.byType(AdminCustomPackRequestsScreen), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
