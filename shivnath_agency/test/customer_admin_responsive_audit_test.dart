import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shivnath_agency/core/providers/app_providers.dart';
import 'package:shivnath_agency/features/admin/admin_main_screen.dart';
import 'package:shivnath_agency/features/admin/billing/admin_billing_screen.dart';
import 'package:shivnath_agency/features/admin/billing/admin_franchise_accounts_screen.dart';
import 'package:shivnath_agency/features/admin/chat/admin_chat_conversations_screen.dart';
import 'package:shivnath_agency/features/admin/chat/admin_chatbot_management_screen.dart';
import 'package:shivnath_agency/features/admin/chat/admin_quotations_screen.dart';
import 'package:shivnath_agency/features/admin/customers/admin_customers_screen.dart';
import 'package:shivnath_agency/features/admin/dashboard/admin_performance_screen.dart';
import 'package:shivnath_agency/features/admin/followups/admin_followups_screen.dart';
import 'package:shivnath_agency/features/admin/followups/completed_followups_screen.dart';
import 'package:shivnath_agency/features/admin/franchises/admin_franchises_screen.dart';
import 'package:shivnath_agency/features/admin/franchises/admin_fssai_review_screen.dart';
import 'package:shivnath_agency/features/admin/inventory/admin_inventory_screen.dart';
import 'package:shivnath_agency/features/admin/inventory/admin_stock_management_screen.dart';
import 'package:shivnath_agency/features/admin/notifications/admin_notifications_screen.dart';
import 'package:shivnath_agency/features/admin/products/admin_products_screen.dart';
import 'package:shivnath_agency/features/admin/products/bom_recipe_screen.dart';
import 'package:shivnath_agency/features/admin/profile/admin_profile_screen.dart';
import 'package:shivnath_agency/features/admin/reports/admin_reports_screen.dart';
import 'package:shivnath_agency/features/admin/reports/daily_pl_report_screen.dart';
import 'package:shivnath_agency/features/admin/settings/admin_settings_screen.dart';
import 'package:shivnath_agency/features/admin/suppliers/admin_suppliers_screen.dart';
import 'package:shivnath_agency/features/admin/users/admin_users_screen.dart';
import 'package:shivnath_agency/features/admin/whatsapp/admin_whatsapp_screen.dart';
import 'package:shivnath_agency/features/customer/cart/customer_cart_screen.dart';
import 'package:shivnath_agency/features/customer/checkout/checkout_screen.dart';
import 'package:shivnath_agency/features/customer/customer_main_screen.dart';
import 'package:shivnath_agency/features/customer/customer_settings_screen.dart';
import 'package:shivnath_agency/features/customer/notifications/customer_notifications_screen.dart';
import 'package:shivnath_agency/features/customer/orders/custom_order_screen.dart';
import 'package:shivnath_agency/features/customer/orders/customer_orders_screen.dart';
import 'package:shivnath_agency/features/customer/products/customer_products_screen.dart';
import 'package:shivnath_agency/features/customer/profile/customer_profile_screen.dart';
import 'package:shivnath_agency/features/customer/stock/customer_stock_screen.dart';
import 'package:shivnath_agency/features/customer/wallet/customer_wallet_screen.dart';

void main() {
  final configs = <Map<String, dynamic>>[
    {'label': '320x568 (1.0x)', 'size': const Size(320, 568), 'scale': 1.0},
    {'label': '360x640 (1.0x)', 'size': const Size(360, 640), 'scale': 1.0},
    {'label': '412x915 (1.0x)', 'size': const Size(412, 915), 'scale': 1.0},
    {'label': '800x1280 (1.0x)', 'size': const Size(800, 1280), 'scale': 1.0},
    {'label': '1280x800 (1.0x)', 'size': const Size(1280, 800), 'scale': 1.0},
    {'label': '360x640 (1.5x)', 'size': const Size(360, 640), 'scale': 1.5},
    {'label': '320x568 (2.0x)', 'size': const Size(320, 568), 'scale': 2.0},
  ];

  final screens = <String, Widget Function()>{
    'CustomerMainScreen': () => const CustomerMainScreen(),
    'CustomerProductsScreen': () => const CustomerProductsScreen(),
    'CustomerCartScreen': () => const CustomerCartScreen(),
    'CheckoutScreen': () => const CheckoutScreen(),
    'CustomerOrdersScreen': () => const CustomerOrdersScreen(),
    'CustomOrderScreen': () => const CustomOrderScreen(),
    'CustomerProfileScreen': () => const CustomerProfileScreen(),
    'CustomerSettingsScreen': () => const CustomerSettingsScreen(),
    'CustomerNotificationsScreen': () => const CustomerNotificationsScreen(),
    'CustomerStockScreen': () => const CustomerStockScreen(),
    'CustomerWalletScreen': () => const CustomerWalletScreen(),
    'AdminMainScreen': () => const AdminMainScreen(),
    'AdminBillingScreen': () => const AdminBillingScreen(),
    'AdminFranchiseAccountsScreen': () => const AdminFranchiseAccountsScreen(),
    'AdminChatConversationsScreen': () => const AdminChatConversationsScreen(),
    'AdminChatbotManagementScreen': () => const AdminChatbotManagementScreen(),
    'AdminQuotationsScreen': () => const AdminQuotationsScreen(),
    'AdminCustomersScreen': () => const AdminCustomersScreen(),
    'AdminPerformanceScreen': () => const AdminPerformanceScreen(),
    'AdminFollowupsScreen': () => const AdminFollowupsScreen(),
    'CompletedFollowupsScreen': () => const CompletedFollowupsScreen(),
    'AdminFranchisesScreen': () => const AdminFranchisesScreen(),
    'AdminFssaiReviewScreen': () => const AdminFssaiReviewScreen(),
    'AdminInventoryScreen': () => const AdminInventoryScreen(),
    'AdminStockManagementScreen': () => const AdminStockManagementScreen(),
    'AdminNotificationsScreen': () => const AdminNotificationsScreen(),
    'AdminProductsScreen': () => const AdminProductsScreen(),
    'BomRecipeScreen': () => const BomRecipeScreen(),
    'AdminProfileScreen': () => const AdminProfileScreen(),
    'AdminReportsScreen': () => const AdminReportsScreen(),
    'DailyPlReportScreen': () => const DailyPlReportScreen(),
    'AdminSettingsScreen': () => const AdminSettingsScreen(),
    'AdminSuppliersScreen': () => const AdminSuppliersScreen(),
    'AdminUsersScreen': () => const AdminUsersScreen(),
    'AdminWhatsAppScreen': () => const AdminWhatsAppScreen(),
  };

  group('Customer & Admin Multi-Viewport Responsive Audit', () {
    for (final entry in screens.entries) {
      for (final cfg in configs) {
        final size = cfg['size'] as Size;
        final scale = cfg['scale'] as double;
        final label = cfg['label'] as String;

        testWidgets('${entry.key} @ $label', (tester) async {
          final errors = <String>[];
          final prev = FlutterError.onError;
          FlutterError.onError = (details) {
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
                  ChangeNotifierProvider(create: (_) => RoleThemeProvider()),
                  ChangeNotifierProvider(create: (_) => CartProvider()),
                  ChangeNotifierProvider(create: (_) => AuthProvider()),
                  ChangeNotifierProvider(create: (_) => ProductProvider()),
                  ChangeNotifierProvider(create: (_) => OrderProvider()),
                  ChangeNotifierProvider(create: (_) => WalletProvider()),
                  ChangeNotifierProvider(create: (_) => InventoryProvider()),
                  ChangeNotifierProvider(create: (_) => FranchiseProvider()),
                ],
                child: MaterialApp(
                  theme: ThemeData.light(),
                  builder: (ctx, w) => MediaQuery(
                    data: MediaQuery.of(ctx).copyWith(
                      textScaler: TextScaler.linear(scale),
                    ),
                    child: w!,
                  ),
                  home: entry.value(),
                ),
              ),
            );
            await tester.pump();
            await tester.pump(const Duration(milliseconds: 100));
          } finally {
            FlutterError.onError = prev;
          }

          final ex = tester.takeException();
          if (ex != null) errors.add(ex.toString());
          expect(errors, isEmpty, reason: '${entry.key} @ $label: $errors');
        });
      }
    }
  });
}
