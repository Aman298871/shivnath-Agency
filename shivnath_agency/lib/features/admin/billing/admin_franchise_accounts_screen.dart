import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import '../../../core/constants/app_constants.dart';
import '../../../core/services/session_service.dart';
import '../../../core/widgets/app_toast.dart';

class AdminFranchiseAccountsScreen extends StatefulWidget {
  const AdminFranchiseAccountsScreen({super.key});

  @override
  State<AdminFranchiseAccountsScreen> createState() =>
      _AdminFranchiseAccountsScreenState();
}

class _AdminFranchiseAccountsScreenState
    extends State<AdminFranchiseAccountsScreen> {
  final SessionService _sessionService = SessionService();
  bool _loading = true;
  List<Map<String, dynamic>> _franchises = [];
  Map<String, dynamic> _summary = {};
  Map<String, dynamic>? _selectedDetail;
  bool _detailLoading = false;

  @override
  void initState() {
    super.initState();
    _loadOverview();
  }

  Future<Map<String, String>> _headers() async {
    final token = await _sessionService.getAccessToken();
    return {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  Future<void> _loadOverview() async {
    setState(() => _loading = true);
    try {
      final res = await http
          .get(
            Uri.parse('${AppConstants.apiBaseUrl}/api/billing/franchise-accounts/'),
            headers: await _headers(),
          )
          .timeout(const Duration(seconds: 15));
      if (!mounted) return;
      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body) as Map<String, dynamic>;
        setState(() {
          _summary = Map<String, dynamic>.from(decoded['summary'] ?? {});
          _franchises = List<Map<String, dynamic>>.from(
            (decoded['franchises'] as List? ?? [])
                .map((e) => Map<String, dynamic>.from(e as Map)),
          );
          _loading = false;
        });
      } else {
        setState(() => _loading = false);
        AppToast.error(context, 'Failed to load franchise accounts.');
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
      AppToast.error(context, 'Server unavailable.');
    }
  }

  Future<void> _loadDetail(int dealerId) async {
    setState(() => _detailLoading = true);
    try {
      final res = await http
          .get(
            Uri.parse(
              '${AppConstants.apiBaseUrl}/api/billing/franchise-accounts/$dealerId/',
            ),
            headers: await _headers(),
          )
          .timeout(const Duration(seconds: 15));
      if (!mounted) return;
      if (res.statusCode == 200) {
        setState(() {
          _selectedDetail = jsonDecode(res.body) as Map<String, dynamic>;
          _detailLoading = false;
        });
      } else {
        setState(() => _detailLoading = false);
        AppToast.error(context, 'Failed to load franchise account detail.');
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => _detailLoading = false);
      AppToast.error(context, 'Server unavailable.');
    }
  }

  void _openRecordPaymentDialog(int dealerId) {
    final amountCtrl = TextEditingController();
    final refCtrl = TextEditingController();
    final remarksCtrl = TextEditingController();
    String mode = 'BANK_TRANSFER';
    String allocMode = 'AUTO_FIFO';
    bool saving = false;

    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => AlertDialog(
          title: const Text('Record Franchise Payment'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: amountCtrl,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(
                    labelText: 'Amount (INR) *',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: mode,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Payment Mode',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                  items: const [
                    DropdownMenuItem(value: 'BANK_TRANSFER', child: Text('Bank Transfer / NEFT / RTGS')),
                    DropdownMenuItem(value: 'UPI', child: Text('UPI')),
                    DropdownMenuItem(value: 'CASH', child: Text('Cash')),
                    DropdownMenuItem(value: 'CHEQUE', child: Text('Cheque')),
                  ],
                  onChanged: (v) => setModalState(() => mode = v ?? 'BANK_TRANSFER'),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: allocMode,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Allocation Mode',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                  items: const [
                    DropdownMenuItem(value: 'AUTO_FIFO', child: Text('Auto-Allocate (Oldest Invoices First)')),
                    DropdownMenuItem(value: 'ADVANCE', child: Text('Keep as Advance Balance')),
                  ],
                  onChanged: (v) => setModalState(() => allocMode = v ?? 'AUTO_FIFO'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: refCtrl,
                  decoration: const InputDecoration(
                    labelText: 'UPI / Bank Reference #',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: remarksCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Remarks',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: saving ? null : () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              onPressed: saving
                  ? null
                  : () async {
                      final amt = double.tryParse(amountCtrl.text.trim()) ?? 0;
                      if (amt <= 0) {
                        AppToast.error(context, 'Enter a valid amount.');
                        return;
                      }
                      setModalState(() => saving = true);
                      try {
                        final res = await http
                            .post(
                              Uri.parse(
                                '${AppConstants.apiBaseUrl}/api/billing/franchise-accounts/$dealerId/payments/',
                              ),
                              headers: await _headers(),
                              body: jsonEncode({
                                'amount': amt,
                                'payment_mode': mode,
                                'payment_date': DateTime.now().toIso8601String().substring(0, 10),
                                'reference_number': refCtrl.text.trim(),
                                'allocation_mode': allocMode,
                                'remarks': remarksCtrl.text.trim(),
                              }),
                            )
                            .timeout(const Duration(seconds: 15));
                        if (!mounted) return;
                        setModalState(() => saving = false);
                        if (res.statusCode >= 200 && res.statusCode < 300) {
                          Navigator.pop(ctx);
                          AppToast.success(context, 'Payment recorded & ledger updated.');
                          _loadDetail(dealerId);
                          _loadOverview();
                        } else {
                          AppToast.error(context, 'Failed to record payment.');
                        }
                      } catch (_) {
                        if (!mounted) return;
                        setModalState(() => saving = false);
                        AppToast.error(context, 'Server unavailable.');
                      }
                    },
              child: Text(saving ? 'Saving...' : 'Record Payment'),
            ),
          ],
        ),
      ),
    );
  }

  String _fmt(dynamic val) {
    final num n = num.tryParse(val?.toString() ?? '0') ?? 0;
    return '₹${n.toStringAsFixed(2)}';
  }

  @override
  Widget build(BuildContext context) {
    if (_selectedDetail != null) {
      final d = _selectedDetail!;
      final summary = Map<String, dynamic>.from(d['summary'] ?? d['overview'] ?? {});
      final franchise = Map<String, dynamic>.from(d['dealer'] ?? d['franchise'] ?? {});
      final dealerId = (franchise['id'] as num?)?.toInt() ?? 0;
      final ledger = List<Map<String, dynamic>>.from(
        (d['ledger'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)),
      );
      final orders = List<Map<String, dynamic>>.from(
        ((d['orders'] ?? d['orders_and_stock']) as List? ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map)),
      );
      final payments = List<Map<String, dynamic>>.from(
        (d['payments'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)),
      );

      return DefaultTabController(
        length: 4,
        child: Scaffold(
          backgroundColor: const Color(0xFFF8FAFC),
          appBar: AppBar(
            leading: IconButton(
              icon: const Icon(Icons.arrow_back_rounded),
              onPressed: () => setState(() => _selectedDetail = null),
            ),
            title: Text(franchise['business_name']?.toString() ?? 'Franchise Account'),
            actions: [
              IconButton(
                icon: const Icon(Icons.add_card_rounded),
                tooltip: 'Record Payment',
                onPressed: () => _openRecordPaymentDialog(dealerId),
              ),
              IconButton(
                icon: const Icon(Icons.refresh_rounded),
                onPressed: () => _loadDetail(dealerId),
              ),
            ],
            bottom: const TabBar(
              isScrollable: true,
              tabs: [
                Tab(text: 'Overview'),
                Tab(text: 'Orders & Stock'),
                Tab(text: 'Payments'),
                Tab(text: 'Ledger'),
              ],
            ),
          ),
          body: _detailLoading
              ? const Center(child: CircularProgressIndicator())
              : TabBarView(
                  children: [
                    ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        _metricTile('Total Order Value', _fmt(summary['total_invoiced'] ?? summary['total_order_value'])),
                        _metricTile('Payments Received', _fmt(summary['total_paid'] ?? summary['total_payments_received'])),
                        _metricTile('Total Outstanding', _fmt(summary['current_outstanding'] ?? summary['total_outstanding'])),
                        _metricTile('Total Overdue', _fmt(summary['overdue_amount'] ?? summary['total_overdue'])),
                        _metricTile('Credit Limit', _fmt(summary['credit_limit'])),
                        _metricTile('Available Credit', _fmt(summary['available_credit'])),
                        _metricTile('Unallocated Advance', _fmt(summary['unallocated_advance'])),
                        _metricTile('Total Units Supplied', '${summary['total_units_supplied'] ?? 0}'),
                      ],
                    ),
                    ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: orders.length,
                      itemBuilder: (_, idx) {
                        final o = orders[idx];
                        return Card(
                          child: ListTile(
                            title: Text('${o['request_number'] ?? o['invoice_number'] ?? 'Order'} • ${o['product_name'] ?? ''}'),
                            subtitle: Text('Qty: ${o['requested_quantity'] ?? 0} • Status: ${o['status'] ?? ''} • Paid: ${_fmt(o['amount_paid'])} • Bal: ${_fmt(o['remaining_balance'])}'),
                            trailing: Text(_fmt(o['total_amount']), style: const TextStyle(fontWeight: FontWeight.bold)),
                          ),
                        );
                      },
                    ),
                    ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: payments.length,
                      itemBuilder: (_, idx) {
                        final p = payments[idx];
                        return Card(
                          child: ListTile(
                            title: Text('${p['payment_number']} • ${_fmt(p['amount'])}'),
                            subtitle: Text('${p['payment_mode']} • ${p['payment_date']} • Unallocated: ${_fmt(p['unallocated_amount'])}'),
                          ),
                        );
                      },
                    ),
                    ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: ledger.length,
                      itemBuilder: (_, idx) {
                        final l = ledger[idx];
                        return Card(
                          child: ListTile(
                            title: Text('${l['entry_type']} • ${l['reference_number'] ?? ''}'),
                            subtitle: Text('${l['description'] ?? ''}\nDebit: ${_fmt(l['debit_amount'])} | Credit: ${_fmt(l['credit_amount'])} | Bal: ${_fmt(l['running_balance'])}'),
                          ),
                        );
                      },
                    ),
                  ],
                ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text('Franchise Accounts & Ledger'),
        actions: [
          IconButton(icon: const Icon(Icons.refresh_rounded), onPressed: _loadOverview),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                _metricTile('Total Outstanding (All)', _fmt(_summary['total_outstanding'])),
                _metricTile('Total Overdue (All)', _fmt(_summary['total_overdue'])),
                _metricTile('Advance Balance (All)', _fmt(_summary['total_advance'])),
                const SizedBox(height: 12),
                ..._franchises.map((f) {
                  final id = (f['franchise_id'] as num?)?.toInt() ?? 0;
                  return Card(
                    margin: const EdgeInsets.only(bottom: 10),
                    child: ListTile(
                      title: Text(
                        f['business_name']?.toString() ?? 'Franchise',
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      subtitle: Text(
                        'Orders: ${f['total_orders'] ?? 0} • Outstanding: ${_fmt(f['total_outstanding'])} • Avail Credit: ${_fmt(f['available_credit'])}',
                      ),
                      trailing: const Icon(Icons.chevron_right_rounded),
                      onTap: () => _loadDetail(id),
                    ),
                  );
                }),
              ],
            ),
    );
  }

  Widget _metricTile(String label, String value) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: const TextStyle(fontSize: 13, color: Color(0xFF475569))),
          Text(value, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
        ],
      ),
    );
  }
}
