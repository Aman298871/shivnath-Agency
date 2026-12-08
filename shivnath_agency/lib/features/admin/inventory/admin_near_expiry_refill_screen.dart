import 'dart:convert';
import 'package:flutter/material.dart';

import '../../../core/constants/app_constants.dart';
import '../../../core/services/api_client.dart';
import '../../../core/services/session_service.dart';
import '../../../core/theme/brand_colors.dart';

class AdminNearExpiryRefillScreen extends StatefulWidget {
  final int initialTab; // 0 = Near Expiry, 1 = 10-Day Refills
  const AdminNearExpiryRefillScreen({super.key, this.initialTab = 0});

  @override
  State<AdminNearExpiryRefillScreen> createState() => _AdminNearExpiryRefillScreenState();
}

class _AdminNearExpiryRefillScreenState extends State<AdminNearExpiryRefillScreen>
    with SingleTickerProviderStateMixin {
  late TabController _tabCtrl;
  bool _loading = true;
  String? _error;

  String _expiryFilter = 'at_risk';
  Map<String, dynamic> _expiryCounts = {};
  List<dynamic> _expiryBatches = [];

  Map<String, dynamic> _refillCounts = {};
  List<dynamic> _refillReminders = [];
  int? _creatingOrderCycleId;

  @override
  void initState() {
    super.initState();
    _tabCtrl = TabController(length: 2, vsync: this, initialIndex: widget.initialTab);
    _fetchAll();
  }

  @override
  void dispose() {
    _tabCtrl.dispose();
    super.dispose();
  }

  Future<void> _fetchAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final token = await SessionService().getAccessToken();
      if (token == null || token.isEmpty) {
        setState(() {
          _loading = false;
          _error = 'Authentication required.';
        });
        return;
      }
      final headers = {'Authorization': 'Bearer $token'};
      final responses = await Future.wait([
        ApiClient.get(
          Uri.parse('${AppConstants.apiBaseUrl}/api/inventory/near-expiry-stock/?category=$_expiryFilter'),
          headers: headers,
        ),
        ApiClient.get(
          Uri.parse('${AppConstants.apiBaseUrl}/api/accounts/refill-reminders/?days=10'),
          headers: headers,
        ),
      ]);
      if (responses[0].statusCode == 200) {
        final d0 = jsonDecode(responses[0].body) as Map<String, dynamic>;
        _expiryCounts = (d0['counts'] as Map<String, dynamic>?) ?? {};
        _expiryBatches = (d0['batches'] as List?) ?? [];
      }
      if (responses[1].statusCode == 200) {
        final d1 = jsonDecode(responses[1].body) as Map<String, dynamic>;
        _refillCounts = (d1['counts'] as Map<String, dynamic>?) ?? {};
        _refillReminders = (d1['reminders'] as List?) ?? [];
      }
    } catch (_) {
      _error = 'Failed to sync near-expiry & refill data.';
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _runExpiryAlertSweep() async {
    final token = await SessionService().getAccessToken();
    if (token == null) return;
    final res = await ApiClient.post(
      Uri.parse('${AppConstants.apiBaseUrl}/api/inventory/near-expiry-stock/'),
      headers: {'Authorization': 'Bearer $token', 'Content-Type': 'application/json'},
      body: jsonEncode({}),
    );
    if (!mounted) return;
    final d = jsonDecode(res.body);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Batch expiry sweep complete. Dispatched: ${d['dispatched_count'] ?? 0}')),
    );
    _fetchAll();
  }

  Future<void> _openClearanceDialog(Map<String, dynamic> batch) async {
    String action = 'DISCOUNT_CLEARANCE';
    final reasonCtrl = TextEditingController();
    final qtyCtrl = TextEditingController(text: '${batch['quantity_remaining'] ?? 0}');
    final discCtrl = TextEditingController(text: '20');
    bool saving = false;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text('Clear / Write-Off ${batch['batch_code']}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${batch['product_name']} • ${batch['peti_remaining'] ?? 0} Peti (${batch['quantity_remaining']} units)',
                    style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600)),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  value: action,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Action', border: OutlineInputBorder()),
                  items: const [
                    DropdownMenuItem(value: 'DISCOUNT_CLEARANCE', child: Text('Discounted Clearance Sale')),
                    DropdownMenuItem(value: 'WRITE_OFF_EXPIRED', child: Text('Write-Off Expired Stock')),
                    DropdownMenuItem(value: 'WRITE_OFF_DAMAGED', child: Text('Write-Off Damaged Stock')),
                  ],
                  onChanged: (v) => setDlgState(() => action = v ?? action),
                ),
                const SizedBox(height: 10),
                if (action == 'DISCOUNT_CLEARANCE')
                  TextField(
                    controller: discCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(labelText: 'Discount %', border: OutlineInputBorder()),
                  )
                else
                  TextField(
                    controller: qtyCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(labelText: 'Write-Off Units', border: OutlineInputBorder()),
                  ),
                const SizedBox(height: 10),
                TextField(
                  controller: reasonCtrl,
                  maxLines: 2,
                  decoration: const InputDecoration(labelText: 'Mandatory Audit Reason *', border: OutlineInputBorder()),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            ElevatedButton(
              onPressed: saving
                  ? null
                  : () async {
                      if (reasonCtrl.text.trim().isEmpty) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('Audit reason is mandatory.')),
                        );
                        return;
                      }
                      setDlgState(() => saving = true);
                      final token = await SessionService().getAccessToken();
                      final res = await ApiClient.post(
                        Uri.parse('${AppConstants.apiBaseUrl}/api/inventory/near-expiry-stock/${batch['id']}/clearance/'),
                        headers: {'Authorization': 'Bearer $token', 'Content-Type': 'application/json'},
                        body: jsonEncode({
                          'action': action,
                          'reason': reasonCtrl.text.trim(),
                          if (action == 'DISCOUNT_CLEARANCE')
                            'discount_percent': double.tryParse(discCtrl.text) ?? 0
                          else
                            'quantity': int.tryParse(qtyCtrl.text) ?? batch['quantity_remaining'],
                        }),
                      );
                      if (ctx.mounted) Navigator.pop(ctx);
                      if (mounted) {
                        final d = jsonDecode(res.body);
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(content: Text(d['message']?.toString() ?? d['error']?.toString() ?? 'Updated')),
                        );
                        _fetchAll();
                      }
                    },
              child: Text(saving ? 'Saving...' : 'Confirm'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _updateRefillStatus(int cycleId, String newStatus) async {
    final token = await SessionService().getAccessToken();
    if (token == null) return;
    await ApiClient.patch(
      Uri.parse('${AppConstants.apiBaseUrl}/api/accounts/refill-reminders/'),
      headers: {'Authorization': 'Bearer $token', 'Content-Type': 'application/json'},
      body: jsonEncode({'cycle_id': cycleId, 'refill_followup_status': newStatus}),
    );
    _fetchAll();
  }

  Future<void> _createRefillOrder(Map<String, dynamic> r) async {
    final cycleId = r['cycle_id'] as int;
    setState(() => _creatingOrderCycleId = cycleId);
    try {
      final token = await SessionService().getAccessToken();
      final res = await ApiClient.post(
        Uri.parse('${AppConstants.apiBaseUrl}/api/accounts/refill-reminders/$cycleId/create-order/'),
        headers: {'Authorization': 'Bearer $token', 'Content-Type': 'application/json'},
        body: jsonEncode({'quantity': r['quantity'] ?? 1}),
      );
      if (!mounted) return;
      final d = jsonDecode(res.body);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(d['message']?.toString() ?? 'Refill order created.')),
      );
      _fetchAll();
    } finally {
      if (mounted) setState(() => _creatingOrderCycleId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Expiry & Refill CRM'),
        backgroundColor: BrandColors.primaryBlue,
        foregroundColor: Colors.white,
        actions: [
          IconButton(onPressed: _fetchAll, icon: const Icon(Icons.refresh)),
        ],
        bottom: TabBar(
          controller: _tabCtrl,
          labelColor: Colors.white,
          unselectedLabelColor: Colors.white70,
          indicatorColor: Colors.white,
          tabs: [
            Tab(text: 'Near Expiry (${(_expiryCounts['expired'] ?? 0) + (_expiryCounts['expiring_30'] ?? 0) + (_expiryCounts['expiring_15'] ?? 0) + (_expiryCounts['expiring_10'] ?? 0) + (_expiryCounts['expiring_7'] ?? 0)})'),
            Tab(text: '10-Day Refills (${_refillCounts['total_due_10d'] ?? _refillReminders.length})'),
          ],
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text(_error!))
              : TabBarView(
                  controller: _tabCtrl,
                  children: [
                    _buildExpiryTab(),
                    _buildRefillsTab(),
                  ],
                ),
    );
  }

  Widget _buildExpiryTab() {
    final filters = [
      ('at_risk', 'At Risk'),
      ('expired', 'Expired (${_expiryCounts['expired'] ?? 0})'),
      ('expiring_7', '≤7d (${_expiryCounts['expiring_7'] ?? 0})'),
      ('expiring_10', '≤10d (${_expiryCounts['expiring_10'] ?? 0})'),
      ('expiring_15', '≤15d (${_expiryCounts['expiring_15'] ?? 0})'),
      ('expiring_30', '≤30d (${_expiryCounts['expiring_30'] ?? 0})'),
    ];
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
          child: Row(
            children: [
              Expanded(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: filters.map((f) {
                      final selected = _expiryFilter == f.$1;
                      return Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ChoiceChip(
                          label: Text(f.$2, style: const TextStyle(fontSize: 11.5)),
                          selected: selected,
                          onSelected: (_) {
                            setState(() => _expiryFilter = f.$1);
                            _fetchAll();
                          },
                        ),
                      );
                    }).toList(),
                  ),
                ),
              ),
              IconButton(
                tooltip: 'Run Expiry Alert Sweep',
                onPressed: _runExpiryAlertSweep,
                icon: const Icon(Icons.notifications_active_outlined, color: Color(0xFFDC2626)),
              ),
            ],
          ),
        ),
        Expanded(
          child: _expiryBatches.isEmpty
              ? const Center(child: Text('No batches in this expiry bucket.'))
              : ListView.builder(
                  padding: const EdgeInsets.all(12),
                  itemCount: _expiryBatches.length,
                  itemBuilder: (_, i) {
                    final b = Map<String, dynamic>.from(_expiryBatches[i]);
                    final daysLeft = (b['days_to_expiry'] as num?)?.toInt() ?? 0;
                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text('${b['batch_code']}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                  decoration: BoxDecoration(
                                    color: daysLeft < 0 ? const Color(0xFFFEE2E2) : const Color(0xFFFEF3C7),
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: Text(
                                    daysLeft < 0 ? 'Expired (${daysLeft.abs()}d ago)' : '${daysLeft}d left',
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w800,
                                      color: daysLeft < 0 ? const Color(0xFFB91C1C) : const Color(0xFF92400E),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text('${b['product_name']} • ${b['warehouse_location']}', style: const TextStyle(fontSize: 12.5, color: Color(0xFF475569))),
                            const SizedBox(height: 4),
                            Text(
                              'Remaining: ${b['peti_remaining'] ?? 0} Peti (${b['quantity_remaining']} units) • Value: ₹${b['stock_value']} • Exp: ${b['expiry_date']}',
                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                            ),
                            const SizedBox(height: 8),
                            Align(
                              alignment: Alignment.centerRight,
                              child: OutlinedButton(
                                onPressed: () => _openClearanceDialog(b),
                                child: const Text('Clear / Write-Off'),
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _buildRefillsTab() {
    return _refillReminders.isEmpty
        ? const Center(child: Text('No customers due for refill within 10 days.'))
        : ListView.builder(
            padding: const EdgeInsets.all(12),
            itemCount: _refillReminders.length,
            itemBuilder: (_, i) {
              final r = Map<String, dynamic>.from(_refillReminders[i]);
              final cycleId = r['cycle_id'] as int;
              final orderCode = r['refill_order_code']?.toString();
              return Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(child: Text('${r['customer_name']}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14))),
                          Text('${r['days_remaining']}d left', style: const TextStyle(fontWeight: FontWeight.w800, color: Color(0xFFD97706))),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text('${r['product_name']} • Qty: ${r['quantity']} • Ends: ${r['expected_end_date']}', style: const TextStyle(fontSize: 12)),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Expanded(
                            child: DropdownButtonFormField<String>(
                              value: r['refill_followup_status']?.toString() ?? 'PENDING',
                              isExpanded: true,
                              decoration: const InputDecoration(isDense: true, border: OutlineInputBorder()),
                              items: const [
                                DropdownMenuItem(value: 'PENDING', child: Text('Pending')),
                                DropdownMenuItem(value: 'REMINDER_SENT', child: Text('Reminder Sent')),
                                DropdownMenuItem(value: 'FOLLOWED_UP', child: Text('Followed Up')),
                                DropdownMenuItem(value: 'RENEWED', child: Text('Renewed')),
                                DropdownMenuItem(value: 'CANCELLED', child: Text('Cancelled')),
                              ],
                              onChanged: (v) {
                                if (v != null) _updateRefillStatus(cycleId, v);
                              },
                            ),
                          ),
                          const SizedBox(width: 8),
                          if (orderCode != null && orderCode.isNotEmpty)
                            Chip(label: Text(orderCode, style: const TextStyle(fontWeight: FontWeight.w700)))
                          else
                            ElevatedButton(
                              onPressed: _creatingOrderCycleId == cycleId ? null : () => _createRefillOrder(r),
                              child: Text(_creatingOrderCycleId == cycleId ? '...' : 'Refill Order'),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              );
            },
          );
  }
}
