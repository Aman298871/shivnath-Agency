import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/constants/app_constants.dart';
import '../../../core/providers/auth_provider.dart';
import '../../../core/repositories/app_repositories.dart';
import '../../../core/widgets/support_desk_modal.dart';
import '../../../models/user_model.dart';
import '../../../routes/app_routes.dart';
import '../notifications/customer_notifications_screen.dart';
import '../stock/customer_stock_screen.dart';
import '../wallet/customer_wallet_screen.dart';

class CustomerProfileScreen extends StatefulWidget {
  const CustomerProfileScreen({super.key});

  @override
  State<CustomerProfileScreen> createState() => _CustomerProfileScreenState();
}

class _CustomerProfileScreenState extends State<CustomerProfileScreen> {
  final AuthRepository _authRepository = AuthRepository();
  UserModel? _currentUser;
  bool _isLoading = false;
  String _savedAddress =
      'Farishta Complex, G.E. Road, Raipur, Chhattisgarh - 492001';

  Map<String, dynamic>? _territoryData;
  Map<String, dynamic>? _stockCycleData;
  bool _isUpdatingStatus = false;
  int _unreadNotificationsCount = 0;

  @override
  void initState() {
    super.initState();
    _loadUserDataInstant();
  }

  /// Phase 1 – show UI immediately from local session cache (no network).
  Future<void> _loadUserDataInstant() async {
    final prefs = await SharedPreferences.getInstance();
    final isGuest = prefs.getBool('is_guest_mode') ?? false;
    if (isGuest) {
      if (mounted) {
        setState(() {
          _currentUser = null;
          _isLoading = false;
        });
      }
      return;
    }

    final user = await _authRepository.getCachedUser();
    final address = prefs.getString('customer_delivery_address');

    if (mounted) {
      setState(() {
        _currentUser = user;
        if (address != null && address.isNotEmpty) {
          _savedAddress = address;
        }
        _isLoading = false; // show the screen immediately
      });
    }

    // Phase 2 – refresh territory/stock from network in the background.
    _refreshFromNetwork();
  }

  /// Phase 2 – silent background network refresh; updates UI when data arrives.
  Future<void> _refreshFromNetwork() async {
    final prefs = await SharedPreferences.getInstance();
    if (prefs.getBool('is_guest_mode') ?? false) return;
    if (!mounted) return;

    try {
      final authProvider = context.read<AuthProvider>();
      await authProvider.refreshUser();
      if (!mounted) return;
      if (authProvider.currentUser != null) {
        setState(() {
          _currentUser = authProvider.currentUser;
        });
      }
    } catch (_) {
      // Network unavailable – silently ignore; cached data is already shown.
    }

    try {
      final notifRes = await _authRepository.getCustomerNotifications();
      if (!mounted) return;
      if (notifRes['success'] == true && notifRes['data'] is Map<String, dynamic>) {
        final list = notifRes['data']['notifications'] as List? ?? [];
        final unread = list.where((n) => n['is_read'] != true).length;
        setState(() {
          _unreadNotificationsCount = unread;
        });
      }
    } catch (_) {}
  }

  Future<void> _loadUserData() async {
    await _loadUserDataInstant();
  }

  Future<void> _logout() async {
    try {
      await context.read<AuthProvider>().logout();
    } catch (_) {
      await _authRepository.clearSession();
    }
    if (!mounted) return;
    Navigator.pushNamedAndRemoveUntil(
      context,
      AppRoutes.roleSelection,
      (_) => false,
    );
  }

  String get _displayName {
    final name = _currentUser?.name.trim();
    if (name != null && name.isNotEmpty) return name;
    return 'Valued Customer';
  }

  String get _displayEmail {
    final email = _currentUser?.email.trim();
    if (email != null && email.isNotEmpty) return email;
    return 'customer@shivnath.com';
  }

  String get _displayPhone {
    final phone = _currentUser?.phone.trim();
    if (phone != null && phone.isNotEmpty) return phone;
    return '+91 89669 25257';
  }

  String get _initials {
    final parts = _displayName.split(' ');
    if (parts.length >= 2 && parts[0].isNotEmpty && parts[1].isNotEmpty) {
      return '${parts[0][0]}${parts[1][0]}'.toUpperCase();
    }
    return _displayName
        .substring(0, _displayName.length >= 2 ? 2 : 1)
        .toUpperCase();
  }

  // =========================================================
  // INTERACTIVE DIALOGS
  // =========================================================

  void _showPersonalInfoDialog() {
    final nameController = TextEditingController(text: _displayName);
    final phoneController = TextEditingController(text: _displayPhone);

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        actionsOverflowDirection: VerticalDirection.down,
        actionsOverflowButtonSpacing: 8,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        title: const Row(
          children: [
            Icon(Icons.person_outline, color: Color(0xFF0284C7)),
            SizedBox(width: 10),
            Expanded(
              child: Text(
                'Personal Information',
                style: TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
          ],
        ),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameController,
              decoration: const InputDecoration(
                labelText: 'Full Name',
                prefixIcon: Icon(Icons.badge_outlined),
              ),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: phoneController,
              decoration: const InputDecoration(
                labelText: 'Phone Number',
                prefixIcon: Icon(Icons.phone_outlined),
              ),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: TextEditingController(text: _displayEmail),
              enabled: false,
              decoration: const InputDecoration(
                labelText: 'Email Address (Registered)',
                prefixIcon: Icon(Icons.email_outlined),
              ),
            ),
          ],
        ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF0284C7),
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(10),
              ),
            ),
            onPressed: () async {
              if (_currentUser != null) {
                final updated = _currentUser!.copyWith(
                  name: nameController.text.trim(),
                  phone: phoneController.text.trim(),
                );
                await _authRepository.saveUser(updated);
                setState(() => _currentUser = updated);
              }
              if (!ctx.mounted) return;
              Navigator.pop(ctx);
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(
                  content: Text('Personal information updated successfully!'),
                  backgroundColor: Color(0xFF0284C7),
                ),
              );
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );
  }

  void _showAddressesDialog() {
    final addressController = TextEditingController(text: _savedAddress);

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: EdgeInsets.only(
            bottom: MediaQuery.of(ctx).viewInsets.bottom + 20,
            left: 20,
            right: 20,
            top: 20,
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
              children: [
                const Icon(Icons.location_on, color: Color(0xFF0284C7)),
                const SizedBox(width: 8),
                const Text(
                  'Delivery Address',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                ),
                const Spacer(),
                IconButton(
                  onPressed: () => Navigator.pop(ctx),
                  icon: const Icon(Icons.close),
                ),
              ],
            ),
            const SizedBox(height: 10),
            const Text(
              'Set your primary address for water jar and bottle deliveries.',
              style: TextStyle(color: Color(0xFF64748B), fontSize: 13),
            ),
            const SizedBox(height: 16),
            TextField(
              controller: addressController,
              maxLines: 3,
              decoration: InputDecoration(
                labelText: 'Complete Street / Office Address',
                alignLabelWithHint: true,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
            ),
            const SizedBox(height: 18),
            SizedBox(
              width: double.infinity,
              height: 48,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF0284C7),
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                onPressed: () async {
                  final newAddr = addressController.text.trim();
                  if (newAddr.isNotEmpty) {
                    final prefs = await SharedPreferences.getInstance();
                    await prefs.setString('customer_delivery_address', newAddr);
                    setState(() => _savedAddress = newAddr);
                  }
                  if (!ctx.mounted) return;
                  Navigator.pop(ctx);
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text('Delivery address saved successfully!'),
                      backgroundColor: Color(0xFF0284C7),
                    ),
                  );
                },
                icon: const Icon(Icons.save_outlined),
                label: const Text('Save Delivery Address'),
              ),
            ),
          ],
        ),
      ),
    ),
  ),
);
  }

  void _showTerritoryLocationDialog() {
    final territoryController = TextEditingController(
      text: _currentUser?.territory.isNotEmpty == true
          ? _currentUser!.territory
          : (_territoryData?['territory']?.toString() ?? ''),
    );
    final districtController = TextEditingController(
      text: _currentUser?.district.isNotEmpty == true
          ? _currentUser!.district
          : (_territoryData?['district']?.toString() ?? 'Raipur'),
    );
    final addressController = TextEditingController(
      text: _currentUser?.address ?? _savedAddress,
    );

    const commonSuggestions = [
      'North Raipur',
      'South Raipur',
      'Central Raipur',
      'Tatibandh',
      'Shankar Nagar',
      'Pandri',
      'Bhilai',
      'Durg',
    ];

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) {
          return Padding(
            padding: EdgeInsets.only(
              bottom: MediaQuery.of(ctx).viewInsets.bottom + 20,
              left: 20,
              right: 20,
              top: 20,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(
                        Icons.add_location_alt_outlined,
                        color: Color(0xFF0284C7),
                      ),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'Delivery Territory & Location',
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                      IconButton(
                        onPressed: () => Navigator.pop(ctx),
                        icon: const Icon(Icons.close),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Enter your local delivery territory and area. We will assign the closest franchise to fulfill your orders quickly.',
                    style: TextStyle(color: Color(0xFF64748B), fontSize: 12),
                  ),
                  const SizedBox(height: 16),
                  TextField(
                    controller: territoryController,
                    decoration: const InputDecoration(
                      labelText: 'Territory / Zone',
                      hintText: 'e.g. North Raipur, Tatibandh, Shankar Nagar',
                      prefixIcon: Icon(Icons.location_city_outlined),
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: commonSuggestions.map((sug) {
                      return ActionChip(
                        label: Text(sug, style: const TextStyle(fontSize: 11)),
                        backgroundColor: const Color(0xFFF1F5F9),
                        onPressed: () {
                          setSheetState(() {
                            territoryController.text = sug;
                          });
                        },
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    controller: districtController,
                    decoration: const InputDecoration(
                      labelText: 'City / District',
                      hintText: 'e.g. Raipur, Durg, Bilaspur',
                      prefixIcon: Icon(Icons.map_outlined),
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    controller: addressController,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      labelText: 'Street Address / Landmark',
                      hintText: 'e.g. Flat 302, G.E. Road near Railway Station',
                      prefixIcon: Icon(Icons.home_outlined),
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 20),
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF0284C7),
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      onPressed: () async {
                        final terr = territoryController.text.trim();
                        final dist = districtController.text.trim();
                        final addr = addressController.text.trim();

                        if (terr.isEmpty) {
                          ScaffoldMessenger.of(ctx).showSnackBar(
                            const SnackBar(
                              content: Text(
                                'Please enter your delivery territory (e.g. North Raipur)',
                              ),
                              backgroundColor: Colors.orange,
                            ),
                          );
                          return;
                        }

                        final payload = {
                          'district': dist,
                          'city': dist,
                          'territory': terr,
                          'locality': terr,
                          'address': addr,
                        };

                        final res = await _authRepository.updateProfile(payload);
                        if (!ctx.mounted) return;

                        if (res['success'] == true) {
                          Navigator.pop(ctx);
                          final prefs = await SharedPreferences.getInstance();
                          if (addr.isNotEmpty) {
                            await prefs.setString(
                              'customer_delivery_address',
                              addr,
                            );
                            setState(() => _savedAddress = addr);
                          }
                          await _refreshFromNetwork();
                          if (!mounted) return;
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text(
                                'Territory and location saved successfully!',
                              ),
                              backgroundColor: Color(0xFF0284C7),
                            ),
                          );
                        } else {
                          ScaffoldMessenger.of(ctx).showSnackBar(
                            SnackBar(
                              content: Text(
                                res['message']?.toString() ??
                                    'Failed to update territory',
                              ),
                              backgroundColor: Colors.red.shade700,
                            ),
                          );
                        }
                      },
                      icon: const Icon(Icons.check_circle_outline),
                      label: const Text('Save Territory & Location'),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  void _showSettingsDialog() {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        actionsOverflowDirection: VerticalDirection.down,
        actionsOverflowButtonSpacing: 8,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        title: const Row(
          children: [
            Icon(Icons.settings_outlined, color: Color(0xFF0284C7)),
            SizedBox(width: 10),
            Expanded(
              child: Text(
                'App Preferences',
                style: TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
          ],
        ),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(
                Icons.water_drop_outlined,
                color: Color(0xFF0284C7),
              ),
              title: const Text('Water Brand Theme'),
              subtitle: const Text('Shivnath Pure Blue'),
              trailing: Container(
                width: 24,
                height: 24,
                decoration: const BoxDecoration(
                  color: Color(0xFF0284C7),
                  shape: BoxShape.circle,
                ),
              ),
            ),
            const Divider(),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(
                Icons.notifications_active_outlined,
                color: Color(0xFF0284C7),
              ),
              title: const Text('Order Tracking Updates'),
              subtitle: const Text('Real-time delivery status'),
              trailing: Switch(
                value: true,
                activeThumbColor: const Color(0xFF0284C7),
                onChanged: (_) {},
              ),
            ),
            const Divider(),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(
                Icons.privacy_tip_outlined,
                color: Color(0xFF0284C7),
              ),
              title: const Text('Privacy Policy'),
              subtitle: const Text('Official data protection and privacy details'),
              trailing: const Icon(Icons.open_in_new, size: 18, color: Color(0xFF94A3B8)),
              onTap: () {
                Navigator.pop(ctx);
                _openPrivacyPolicy();
              },
            ),
            const Divider(),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(
                Icons.delete_outline,
                color: Colors.red,
              ),
              title: const Text('Delete Account', style: TextStyle(color: Colors.red, fontWeight: FontWeight.w600)),
              subtitle: const Text('Permanently deactivate and anonymize account'),
              trailing: const Icon(Icons.chevron_right, size: 20, color: Colors.red),
              onTap: () {
                Navigator.pop(ctx);
                _showDeleteAccountDialog();
              },
            ),
          ],
        ),
        ),
        actions: [
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF0284C7),
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Done'),
          ),
        ],
      ),
    );
  }

  Future<void> _openPrivacyPolicy() async {
    final uri = Uri.parse('${AppConstants.apiBaseUrl}/privacy-policy/');
    try {
      if (await canLaunchUrl(uri)) {
        await launchUrl(uri, mode: LaunchMode.externalApplication);
      } else {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Could not open browser. Please visit: $uri')),
        );
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Privacy Policy URL: $uri')),
      );
    }
  }

  void _showDeleteAccountDialog() {
    final passCtrl = TextEditingController();
    final reasonCtrl = TextEditingController();
    bool isSubmitting = false;

    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          actionsOverflowDirection: VerticalDirection.down,
          actionsOverflowButtonSpacing: 8,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          title: Row(
            children: const [
              Icon(Icons.warning_amber_rounded, color: Colors.red, size: 26),
              SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Delete Account',
                  style: TextStyle(fontWeight: FontWeight.w700, fontSize: 18),
                ),
              ),
            ],
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Are you sure you want to delete your Water Wala account? This action will:',
                  style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                ),
                const SizedBox(height: 8),
                const Text(
                  '• Permanently deactivate your login credentials\n'
                  '• Remove active notification device tokens\n'
                  '• Anonymize your personal profile and address',
                  style: TextStyle(fontSize: 12, color: Color(0xFF475569)),
                ),
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF1F5F9),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: const Color(0xFFE2E8F0)),
                  ),
                  child: const Text(
                    'Statutory Notice: In accordance with Indian tax laws (CGST Act 2017), past invoice and financial transaction records are lawfully preserved for audit purposes.',
                    style: TextStyle(fontSize: 11, color: Color(0xFF64748B)),
                  ),
                ),
                const SizedBox(height: 14),
                const Text(
                  'Enter your password to confirm ownership:',
                  style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: passCtrl,
                  obscureText: true,
                  decoration: const InputDecoration(
                    hintText: 'Current Password',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: reasonCtrl,
                  decoration: const InputDecoration(
                    hintText: 'Reason for deletion (optional)',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: isSubmitting ? null : () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: Colors.red.shade700,
                foregroundColor: Colors.white,
              ),
              onPressed: isSubmitting
                  ? null
                  : () async {
                      final pass = passCtrl.text.trim();
                      if (pass.isEmpty) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('Please enter your password to confirm.')),
                        );
                        return;
                      }
                      setDialogState(() => isSubmitting = true);
                      final res = await _authRepository.deleteAccount(
                        password: pass,
                        reason: reasonCtrl.text.trim(),
                      );
                      if (!mounted) return;
                      if (res['success'] == true) {
                        Navigator.pop(ctx);
                        await _authRepository.logout();
                        if (!mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(res['message']?.toString() ?? 'Account deleted successfully.'),
                            backgroundColor: Colors.green.shade700,
                          ),
                        );
                        Navigator.pushNamedAndRemoveUntil(
                          context,
                          AppRoutes.roleSelection,
                          (_) => false,
                        );
                      } else {
                        setDialogState(() => isSubmitting = false);
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(res['message']?.toString() ?? 'Deletion failed. Check password.'),
                            backgroundColor: Colors.red.shade700,
                          ),
                        );
                      }
                    },
              child: isSubmitting
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                    )
                  : const Text('Permanently Delete'),
            ),
          ],
        ),
      ),
    );
  }

  void _showHelpSupportDialog() {
    SupportDeskModal.show(context);
  }

  Future<void> _handleCustomerServiceStatusChange(String currentStatus) async {
    final isHold = currentStatus == 'hold';
    final action = isHold ? 'resume' : 'hold';
    final reasonController = TextEditingController();

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        actionsOverflowDirection: VerticalDirection.down,
        actionsOverflowButtonSpacing: 8,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: Text(
          isHold ? 'Resume Water Delivery' : 'Pause Water Delivery (Hold)',
          style: const TextStyle(fontWeight: FontWeight.w700),
        ),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              isHold
                  ? 'Reactivate daily water deliveries. Your remaining stock cycle days will resume from today.'
                  : 'Going on vacation or renovation? Pause your service and freeze remaining days safely.',
              style: const TextStyle(fontSize: 13, color: Color(0xFF64748B)),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: reasonController,
              decoration: InputDecoration(
                labelText: isHold ? 'Notes (Optional)' : 'Reason for Hold *',
                hintText: isHold
                    ? 'e.g. Back from trip'
                    : 'e.g. Out of station for 10 days',
                border: const OutlineInputBorder(),
              ),
            ),
          ],
        ),
        ),
        actions: [
          Wrap(
            alignment: WrapAlignment.end,
            spacing: 8,
            runSpacing: 8,
            children: [
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Cancel'),
              ),
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: isHold
                      ? const Color(0xFF16A34A)
                      : const Color(0xFFE11D48),
                  foregroundColor: Colors.white,
                ),
                onPressed: () => Navigator.pop(ctx, true),
                child: Text(isHold ? 'Resume Now' : 'Confirm Pause'),
              ),
            ],
          ),
        ],
      ),
    );

    if (confirmed != true) return;

    setState(() => _isUpdatingStatus = true);
    final res = await _authRepository.updateServiceStatus(
      action: action,
      reason: reasonController.text.trim(),
    );
    setState(() => _isUpdatingStatus = false);

    if (!mounted) return;

    if (res['success'] == true) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            res['data']?['message']?.toString() ??
                'Service status updated successfully.',
          ),
          backgroundColor: isHold
              ? const Color(0xFF16A34A)
              : const Color(0xFF0284C7),
        ),
      );
      _loadUserData();
    } else {
      final msg = res['message'] ?? 'Failed to update service status';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(msg.toString()),
          backgroundColor: Colors.red.shade700,
        ),
      );
    }
  }

  Widget _buildServiceTerritoryCard() {
    final district =
        _currentUser?.district ??
        _territoryData?['district']?.toString() ??
        'Unassigned';
    final zone =
        _currentUser?.zoneName ??
        _territoryData?['zone_name']?.toString() ??
        _territoryData?['territory']?.toString() ??
        'Unassigned';
    final locality =
        _currentUser?.locality ??
        _territoryData?['locality']?.toString() ??
        _territoryData?['service_area']?.toString() ??
        'Unassigned';
    final address = _currentUser?.address ?? _savedAddress;
    final franchise =
        _territoryData?['current_serving_franchise_name']?.toString() ??
        _territoryData?['registered_franchise_name']?.toString() ??
        'Water Wala (Direct Fulfillment)';

    final cycleStatus = _stockCycleData?['status']?.toString() ?? 'none';
    final daysRemaining = _stockCycleData?['days_remaining'] ?? 0;
    final expectedEnd = _stockCycleData?['expected_end_date']?.toString() ?? '';

    final bool hasTerritory = district != 'Unassigned' && zone != 'Unassigned';

    return Container(
      margin: const EdgeInsets.symmetric(vertical: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: hasTerritory
              ? const Color(0xFFBAE6FD)
              : const Color(0xFFFED7AA),
          width: 1.5,
        ),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(8),
            blurRadius: 10,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              const Expanded(
                child: Row(
                  children: [
                    Icon(Icons.water_drop, color: Color(0xFF0284C7), size: 20),
                    SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Delivery Territory & Location',
                        style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                        overflow: TextOverflow.ellipsis,
                        maxLines: 1,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              if (cycleStatus == 'active')
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF0FDF4),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: const Color(0xFF86EFAC)),
                  ),
                  child: const Text(
                    'ACTIVE',
                    style: TextStyle(
                      color: Color(0xFF15803D),
                      fontWeight: FontWeight.w800,
                      fontSize: 11,
                    ),
                  ),
                )
              else if (cycleStatus == 'hold')
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFFFBEB),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: const Color(0xFFFDE68A)),
                  ),
                  child: const Text(
                    'ON HOLD',
                    style: TextStyle(
                      color: Color(0xFFB45309),
                      fontWeight: FontWeight.w800,
                      fontSize: 11,
                    ),
                  ),
                )
              else
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: hasTerritory
                        ? const Color(0xFFE0F2FE)
                        : const Color(0xFFFFF7ED),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    hasTerritory ? 'CONFIGURED' : 'ACTION REQUIRED',
                    style: TextStyle(
                      color: hasTerritory
                          ? const Color(0xFF0284C7)
                          : const Color(0xFFC2410C),
                      fontWeight: FontWeight.w800,
                      fontSize: 10,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              const Icon(
                Icons.location_city_outlined,
                size: 16,
                color: Color(0xFF64748B),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  'Territory: $zone ($district)',
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              const Icon(
                Icons.near_me_outlined,
                size: 16,
                color: Color(0xFF64748B),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  'Locality / Service Area: $locality',
                  style: const TextStyle(
                    fontSize: 12,
                    color: Color(0xFF475569),
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(
                Icons.home_outlined,
                size: 16,
                color: Color(0xFF64748B),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  'Address: $address',
                  style: const TextStyle(
                    fontSize: 12,
                    color: Color(0xFF475569),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              const Icon(
                Icons.storefront_outlined,
                size: 16,
                color: Color(0xFF64748B),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  'Serving Supply: $franchise',
                  style: const TextStyle(
                    fontSize: 12,
                    color: Color(0xFF0284C7),
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFF0284C7),
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10),
                ),
                padding: const EdgeInsets.symmetric(vertical: 10),
              ),
              icon: const Icon(Icons.edit_location_alt_outlined, size: 18),
              label: Text(
                hasTerritory
                    ? 'Change Delivery Territory & Location'
                    : 'Set Delivery Territory & Location',
              ),
              onPressed: _showTerritoryLocationDialog,
            ),
          ),
          if (cycleStatus == 'active' || cycleStatus == 'hold') ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: cycleStatus == 'active'
                    ? const Color(0xFFF0F9FF)
                    : const Color(0xFFFFFBEB),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Row(
                children: [
                  Icon(
                    cycleStatus == 'active'
                        ? Icons.timer_outlined
                        : Icons.pause_circle_outline,
                    color: cycleStatus == 'active'
                        ? const Color(0xFF0284C7)
                        : const Color(0xFFD97706),
                    size: 20,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          cycleStatus == 'active'
                              ? '$daysRemaining Days Supply Remaining'
                              : 'Service Paused ($daysRemaining Days Preserved)',
                          style: TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 12,
                            color: cycleStatus == 'active'
                                ? const Color(0xFF0369A1)
                                : const Color(0xFF92400E),
                          ),
                        ),
                        if (expectedEnd.isNotEmpty)
                          Text(
                            cycleStatus == 'active'
                                ? 'Ends around $expectedEnd'
                                : 'Countdown paused safely',
                            style: const TextStyle(
                              fontSize: 11,
                              color: Color(0xFF64748B),
                            ),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  _isUpdatingStatus
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : OutlinedButton(
                          style: OutlinedButton.styleFrom(
                            foregroundColor: cycleStatus == 'active'
                                ? const Color(0xFFDC2626)
                                : const Color(0xFF16A34A),
                            side: BorderSide(
                              color: cycleStatus == 'active'
                                  ? const Color(0xFFFCA5A5)
                                  : const Color(0xFF86EFAC),
                            ),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 6,
                            ),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(8),
                            ),
                          ),
                          onPressed: () =>
                              _handleCustomerServiceStatusChange(cycleStatus),
                          child: Text(
                            cycleStatus == 'active' ? 'Hold' : 'Resume',
                            style: const TextStyle(
                              fontWeight: FontWeight.w700,
                              fontSize: 11,
                            ),
                          ),
                        ),
                ],
              ),
            ),
          ],
          InkWell(
            onTap: () {
              Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const CustomerStockScreen()),
              );
            },
            child: const Padding(
              padding: EdgeInsets.only(top: 10),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  Text(
                    'View Stock Cycles & History',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF0284C7),
                    ),
                  ),
                  SizedBox(width: 4),
                  Icon(
                    Icons.arrow_forward_rounded,
                    size: 14,
                    color: Color(0xFF0284C7),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final authProvider = context.watch<AuthProvider>();
    final isGuest = authProvider.isGuestMode ||
        _currentUser == null ||
        authProvider.currentUser == null ||
        authProvider.token == null ||
        authProvider.token!.isEmpty;

    if (isGuest) {
      return _buildGuestProfileScreen(context);
    }

    if (_isLoading) {
      return const Scaffold(
        body: Center(
          child: CircularProgressIndicator(color: Color(0xFF0284C7)),
        ),
      );
    }

    return LayoutBuilder(
      builder: (context, constraints) {
        final desktop = constraints.maxWidth >= 800;
        if (desktop) {
          return _desktop(context);
        }
        return _mobile(context);
      },
    );
  }

  Widget _buildGuestProfileScreen(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text(
          'My Profile',
          style: TextStyle(fontWeight: FontWeight.w800),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 600),
            child: Column(
              children: [
                // Welcome Guest Card
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(24),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: const Color(0xFFE2E8F0)),
                    boxShadow: [
                      BoxShadow(
                        color: Colors.black.withValues(alpha: 0.04),
                        blurRadius: 16,
                        offset: const Offset(0, 4),
                      ),
                    ],
                  ),
                  child: Column(
                    children: [
                      Container(
                        width: 76,
                        height: 76,
                        decoration: const BoxDecoration(
                          color: Color(0xFFE0F2FE),
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(
                          Icons.account_circle_outlined,
                          size: 46,
                          color: Color(0xFF0284C7),
                        ),
                      ),
                      const SizedBox(height: 16),
                      const Text(
                        'Welcome, Guest!',
                        style: TextStyle(
                          fontSize: 22,
                          fontWeight: FontWeight.w800,
                          color: Color(0xFF0F172A),
                        ),
                      ),
                      const SizedBox(height: 8),
                      const Text(
                        'Sign in or register to manage your water delivery addresses, track empty jar deposits, check wallet balance, and review past orders.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 13.5,
                          color: Color(0xFF64748B),
                          height: 1.45,
                        ),
                      ),
                      const SizedBox(height: 24),
                      Row(
                        children: [
                          Expanded(
                            child: OutlinedButton(
                              style: OutlinedButton.styleFrom(
                                padding: const EdgeInsets.symmetric(vertical: 13),
                                side: const BorderSide(color: Color(0xFF0284C7), width: 1.5),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                              onPressed: () => Navigator.pushNamed(context, AppRoutes.customerRegister),
                              child: const Text(
                                'Register',
                                style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 14,
                                  color: Color(0xFF0284C7),
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: ElevatedButton(
                              style: ElevatedButton.styleFrom(
                                padding: const EdgeInsets.symmetric(vertical: 13),
                                backgroundColor: const Color(0xFF0284C7),
                                foregroundColor: Colors.white,
                                elevation: 0,
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                              onPressed: () => Navigator.pushNamed(
                                context,
                                AppRoutes.login,
                                arguments: AppConstants.customerRole,
                              ),
                              child: const Text(
                                'Login',
                                style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 14,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),

                const SizedBox(height: 24),

                // Guest Support & Information Cards
                Material(
                  color: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16),
                    side: const BorderSide(color: Color(0xFFE2E8F0)),
                  ),
                  clipBehavior: Clip.antiAlias,
                  child: Column(
                    children: [
                      ListTile(
                        leading: Container(
                          padding: const EdgeInsets.all(8),
                          decoration: BoxDecoration(
                            color: const Color(0xFFF0FDF4),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: const Icon(Icons.help_outline_rounded, color: Color(0xFF16A34A)),
                        ),
                        title: const Text('Help & Customer Support', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                        subtitle: const Text('Contact Shivnath Water Wala helpdesk', style: TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                        trailing: const Icon(Icons.chevron_right_rounded, color: Color(0xFF94A3B8)),
                        onTap: () => SupportDeskModal.show(context),
                      ),
                      const Divider(height: 1, indent: 56),
                      ListTile(
                        leading: Container(
                          padding: const EdgeInsets.all(8),
                          decoration: BoxDecoration(
                            color: const Color(0xFFEFF6FF),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: const Icon(Icons.privacy_tip_outlined, color: Color(0xFF0284C7)),
                        ),
                        title: const Text('Privacy Policy & Terms', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                        subtitle: const Text('Read customer rights & service policies', style: TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                        trailing: const Icon(Icons.chevron_right_rounded, color: Color(0xFF94A3B8)),
                        onTap: _openPrivacyPolicy,
                      ),
                      const Divider(height: 1, indent: 56),
                      ListTile(
                        leading: Container(
                          padding: const EdgeInsets.all(8),
                          decoration: BoxDecoration(
                            color: const Color(0xFFFEF3C7),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: const Icon(Icons.info_outline_rounded, color: Color(0xFFD97706)),
                        ),
                        title: const Text('About Shivnath Agency', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                        subtitle: const Text('${AppConstants.appName} • Enterprise Water Logistics', style: TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                        trailing: const Icon(Icons.chevron_right_rounded, color: Color(0xFF94A3B8)),
                        onTap: () {
                          showAboutDialog(
                            context: context,
                            applicationName: AppConstants.appName,
                            applicationVersion: '1.0.0 (Build 5)',
                            applicationLegalese: '© 2026 Shivnath Agency. All rights reserved.',
                          );
                        },
                      ),
                    ],
                  ),
                ),

                const SizedBox(height: 30),

                const Text(
                  '${AppConstants.appName} • Version 1.0.0+5',
                  style: TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  // ===========================
  // MOBILE
  // ===========================

  Widget _mobile(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text(
          'My Profile',
          style: TextStyle(fontWeight: FontWeight.w800),
        ),
      ),
      body: _profileContent(context, desktop: false),
    );
  }

  // ===========================
  // DESKTOP
  // ===========================

  Widget _desktop(BuildContext context) {
    return Container(
      color: const Color(0xFFF8FAFC),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(28),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 1100),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'My Profile',
                  style: TextStyle(fontSize: 28, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 5),
                const Text(
                  'Manage your account information and preferences.',
                  style: TextStyle(color: Color(0xFF64748B)),
                ),
                const SizedBox(height: 24),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // LEFT PROFILE CARD
                    Expanded(
                      child: Container(
                        padding: const EdgeInsets.all(24),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(18),
                          border: Border.all(color: const Color(0xFFE2E8F0)),
                        ),
                        child: Column(
                          children: [
                            CircleAvatar(
                              radius: 50,
                              backgroundColor: const Color(0xFFE0F2FE),
                              child: Text(
                                _initials,
                                style: const TextStyle(
                                  fontSize: 28,
                                  fontWeight: FontWeight.w800,
                                  color: Color(0xFF0284C7),
                                ),
                              ),
                            ),
                            const SizedBox(height: 16),
                            Text(
                              _displayName,
                              style: const TextStyle(
                                fontSize: 20,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            const SizedBox(height: 5),
                            Text(
                              _displayEmail,
                              style: const TextStyle(color: Color(0xFF64748B)),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              _displayPhone,
                              style: const TextStyle(
                                fontSize: 12,
                                color: Color(0xFF64748B),
                              ),
                            ),
                            const SizedBox(height: 16),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 6,
                              ),
                              decoration: BoxDecoration(
                                color: const Color(0xFFE0F2FE),
                                borderRadius: BorderRadius.circular(20),
                              ),
                              child: const Text(
                                '💧 Water Wala Customer',
                                style: TextStyle(
                                  color: Color(0xFF0284C7),
                                  fontSize: 11,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                            const SizedBox(height: 14),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 22),
                    // RIGHT OPTIONS
                    Expanded(
                      flex: 2,
                      child: Column(
                        children: [
                          _ProfileTile(
                            icon: Icons.person_outline,
                            title: 'Personal Information',
                            subtitle: 'Name, email and mobile number',
                            onTap: _showPersonalInfoDialog,
                          ),
                          _ProfileTile(
                            icon: Icons.location_on_outlined,
                            title: 'My Addresses',
                            subtitle: _savedAddress,
                            onTap: _showAddressesDialog,
                          ),
                          _ProfileTile(
                            icon: Icons.account_balance_wallet_outlined,
                            title: 'My Wallet',
                            subtitle: 'Balance and transactions',
                            onTap: () {
                              Navigator.push(
                                context,
                                MaterialPageRoute(
                                  builder: (_) => const CustomerWalletScreen(),
                                ),
                              );
                            },
                          ),
                          _ProfileTile(
                            icon: Icons.water_drop_outlined,
                            title: 'My Water Stock',
                            subtitle:
                                'Active stock cycles, countdown & refills',
                            onTap: () {
                              Navigator.push(
                                context,
                                MaterialPageRoute(
                                  builder: (_) => const CustomerStockScreen(),
                                ),
                              );
                            },
                          ),
                          _ProfileTile(
                            icon: Icons.notifications_none,
                            title: 'Notifications',
                            subtitle: _unreadNotificationsCount > 0
                                ? '$_unreadNotificationsCount new update${_unreadNotificationsCount > 1 ? "s" : ""} on your orders'
                                : 'View order and delivery updates',
                            trailing: _unreadNotificationsCount > 0
                                ? Container(
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 8, vertical: 3),
                                    decoration: BoxDecoration(
                                      color: const Color(0xFFEF4444),
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                    child: Text(
                                      '$_unreadNotificationsCount NEW',
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontSize: 10,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  )
                                : null,
                            onTap: () async {
                              await Navigator.push(
                                context,
                                MaterialPageRoute(
                                  builder: (_) =>
                                      const CustomerNotificationsScreen(),
                                ),
                              );
                              if (mounted) _refreshFromNetwork();
                            },
                          ),
                          _ProfileTile(
                            icon: Icons.settings_outlined,
                            title: 'Settings',
                            subtitle: 'App preferences and delivery alerts',
                            onTap: _showSettingsDialog,
                          ),
                          _ProfileTile(
                            icon: Icons.support_agent,
                            title: 'Help & Admin Support',
                            subtitle:
                                'Admin Helpline: +91 89669 25257 (Call / Chat)',
                            onTap: _showHelpSupportDialog,
                          ),
                          const SizedBox(height: 12),
                          SizedBox(
                            width: double.infinity,
                            child: OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(
                                side: const BorderSide(color: Colors.red),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(14),
                                ),
                                minimumSize: const Size(double.infinity, 48),
                              ),
                              onPressed: _logout,
                              icon: const Icon(Icons.logout, color: Colors.red),
                              label: const Text(
                                'Logout',
                                style: TextStyle(
                                  color: Colors.red,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _profileContent(BuildContext context, {required bool desktop}) {
    return ListView(
      padding: const EdgeInsets.all(18),
      children: [
        Center(
          child: CircleAvatar(
            radius: 46,
            backgroundColor: const Color(0xFFE0F2FE),
            child: Text(
              _initials,
              style: const TextStyle(
                fontSize: 26,
                fontWeight: FontWeight.w800,
                color: Color(0xFF0284C7),
              ),
            ),
          ),
        ),
        const SizedBox(height: 12),
        Center(
          child: Text(
            _displayName,
            style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
          ),
        ),
        const SizedBox(height: 4),
        Center(
          child: Text(
            _displayEmail,
            style: const TextStyle(color: Color(0xFF64748B)),
          ),
        ),
        const SizedBox(height: 4),
        Center(
          child: Text(
            _displayPhone,
            style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
          ),
        ),
        const SizedBox(height: 14),
        if (_unreadNotificationsCount > 0) ...[
          const SizedBox(height: 12),
          InkWell(
            onTap: () async {
              await Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => const CustomerNotificationsScreen(),
                ),
              );
              if (mounted) _refreshFromNetwork();
            },
            borderRadius: BorderRadius.circular(14),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  colors: [Color(0xFF0284C7), Color(0xFF0369A1)],
                ),
                borderRadius: BorderRadius.circular(14),
                boxShadow: [
                  BoxShadow(
                    color: const Color(0xFF0284C7).withValues(alpha: 0.25),
                    blurRadius: 8,
                    offset: const Offset(0, 3),
                  ),
                ],
              ),
              child: Row(
                children: [
                  const Icon(
                    Icons.notifications_active_rounded,
                    color: Colors.white,
                    size: 24,
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '$_unreadNotificationsCount New Order & Delivery Update${_unreadNotificationsCount > 1 ? "s" : ""}!',
                          style: const TextStyle(
                            color: Colors.white,
                            fontWeight: FontWeight.w800,
                            fontSize: 13,
                          ),
                        ),
                        const SizedBox(height: 2),
                        const Text(
                          'Tap to view your latest fulfillment details.',
                          style: TextStyle(
                            color: Color(0xFFE0F2FE),
                            fontSize: 11,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const Icon(
                    Icons.arrow_forward_ios_rounded,
                    color: Colors.white,
                    size: 14,
                  ),
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: 14),
        _buildServiceTerritoryCard(),
        const SizedBox(height: 10),
        _ProfileTile(
          icon: Icons.person_outline,
          title: 'Personal Information',
          subtitle: 'Name, email and mobile number',
          onTap: _showPersonalInfoDialog,
        ),
        _ProfileTile(
          icon: Icons.location_on_outlined,
          title: 'My Addresses',
          subtitle: _savedAddress,
          onTap: _showAddressesDialog,
        ),
        _ProfileTile(
          icon: Icons.account_balance_wallet_outlined,
          title: 'My Wallet',
          subtitle: 'Balance and transactions',
          onTap: () {
            Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => const CustomerWalletScreen()),
            );
          },
        ),
        _ProfileTile(
          icon: Icons.water_drop_outlined,
          title: 'My Water Stock',
          subtitle: 'Active stock cycles, countdown & refills',
          onTap: () {
            Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => const CustomerStockScreen()),
            );
          },
        ),
        _ProfileTile(
          icon: Icons.notifications_none,
          title: 'Notifications',
          subtitle: _unreadNotificationsCount > 0
              ? '$_unreadNotificationsCount new update${_unreadNotificationsCount > 1 ? "s" : ""} on your orders'
              : 'View order and delivery updates',
          trailing: _unreadNotificationsCount > 0
              ? Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: const Color(0xFFEF4444),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    '$_unreadNotificationsCount NEW',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 10,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                )
              : null,
          onTap: () async {
            await Navigator.push(
              context,
              MaterialPageRoute(
                builder: (_) => const CustomerNotificationsScreen(),
              ),
            );
            if (mounted) _refreshFromNetwork();
          },
        ),
        _ProfileTile(
          icon: Icons.settings_outlined,
          title: 'Settings',
          subtitle: 'App preferences and delivery alerts',
          onTap: _showSettingsDialog,
        ),
        _ProfileTile(
          icon: Icons.support_agent,
          title: 'Help & Admin Support',
          subtitle: 'Admin Helpline: +91 89669 25257 (Call / Chat)',
          onTap: _showHelpSupportDialog,
        ),
        _ProfileTile(
          icon: Icons.privacy_tip_outlined,
          title: 'Privacy Policy',
          subtitle: 'Data protection and compliance documentation',
          onTap: _openPrivacyPolicy,
        ),
        _ProfileTile(
          icon: Icons.delete_forever_outlined,
          title: 'Delete Account',
          subtitle: 'Settings → Account → Permanently delete account',
          onTap: _showDeleteAccountDialog,
        ),
        const SizedBox(height: 20),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            side: const BorderSide(color: Colors.red),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
            ),
            minimumSize: const Size(double.infinity, 48),
          ),
          onPressed: _logout,
          icon: const Icon(Icons.logout, color: Colors.red),
          label: const Text(
            'Logout',
            style: TextStyle(color: Colors.red, fontWeight: FontWeight.w700),
          ),
        ),
      ],
    );
  }
}

class _ProfileTile extends StatelessWidget {
  final IconData icon;
  final String title;
  final String? subtitle;
  final VoidCallback onTap;
  final Widget? trailing;

  const _ProfileTile({
    required this.icon,
    required this.title,
    this.subtitle,
    required this.onTap,
    this.trailing,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        leading: Container(
          width: 42,
          height: 42,
          decoration: BoxDecoration(
            color: const Color(0xFFE0F2FE),
            borderRadius: BorderRadius.circular(11),
          ),
          child: Icon(icon, color: const Color(0xFF0284C7)),
        ),
        title: Text(
          title,
          style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
        ),
        subtitle: subtitle == null
            ? null
            : Text(
                subtitle!,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 11, color: Color(0xFF64748B)),
              ),
        trailing: trailing ??
            const Icon(
              Icons.chevron_right,
              size: 20,
              color: Color(0xFF94A3B8),
            ),
        onTap: onTap,
      ),
    );
  }
}
