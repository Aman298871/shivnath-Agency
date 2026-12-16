import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/services/api_client.dart';
import '../../../core/services/session_service.dart';
import '../../../routes/app_routes.dart';

class AdminCustomPackRequestsScreen extends StatefulWidget {
  final int? initialRequestId;
  const AdminCustomPackRequestsScreen({super.key, this.initialRequestId});

  @override
  State<AdminCustomPackRequestsScreen> createState() =>
      _AdminCustomPackRequestsScreenState();
}

class _AdminCustomPackRequestsScreenState
    extends State<AdminCustomPackRequestsScreen> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _requests = [];
  String _statusFilter = '';
  final _searchCtrl = TextEditingController();
  bool _didOpenInitial = false;

  static const _filters = [
    ('', 'All'),
    ('submitted', 'Submitted'),
    ('under_review', 'Under Review'),
    ('quoted', 'Quoted'),
    ('revision_requested', 'Revision'),
    ('converted', 'Converted'),
    ('rejected', 'Rejected'),
  ];

  @override
  void initState() {
    super.initState();
    _loadRequests();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadRequests() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final token = await SessionService().getAccessToken();
      if (token == null || token.isEmpty) {
        if (mounted) {
          setState(() {
            _error = 'Admin session required.';
            _loading = false;
          });
        }
        return;
      }
      final params = <String, String>{};
      if (_statusFilter.isNotEmpty) params['status'] = _statusFilter;
      if (_searchCtrl.text.trim().isNotEmpty) {
        params['q'] = _searchCtrl.text.trim();
      }
      final uri = Uri.parse(
              '${AppConstants.apiBaseUrl}/api/orders/custom-requests/')
          .replace(queryParameters: params.isEmpty ? null : params);

      final res = await ApiClient.get(
        uri,
        headers: {'Authorization': 'Bearer $token'},
      );
      final data = jsonDecode(res.body);
      if (res.statusCode == 200 && data['success'] == true) {
        final list = (data['requests'] as List? ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        if (!mounted) return;
        setState(() {
          _requests = list;
          _loading = false;
        });
        if (widget.initialRequestId != null && !_didOpenInitial) {
          _didOpenInitial = true;
          final target = list.firstWhere(
            (r) => r['id'] == widget.initialRequestId,
            orElse: () => {},
          );
          if (target.isNotEmpty) {
            WidgetsBinding.instance.addPostFrameCallback((_) {
              if (mounted) _openDetail(target);
            });
          }
        }
      } else {
        if (mounted) {
          setState(() {
            _error = data['message']?.toString() ??
                'Failed to load custom requests (${res.statusCode}).';
            _loading = false;
          });
        }
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = 'Network error loading custom pack requests.';
          _loading = false;
        });
      }
    }
  }

  Future<void> _openDetail(Map<String, dynamic> req) async {
    final changed = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => AdminCustomPackDetailScreen(
          requestId: req['id'] as int,
          initialData: req,
        ),
      ),
    );
    if (changed == true) _loadRequests();
  }

  Color _statusBg(String s) {
    switch (s.toLowerCase()) {
      case 'quoted':
        return const Color(0xFFDBEAFE);
      case 'converted':
      case 'accepted':
        return const Color(0xFFDCFCE7);
      case 'revision_requested':
        return const Color(0xFFFEF3C7);
      case 'rejected':
        return const Color(0xFFFEE2E2);
      case 'under_review':
        return const Color(0xFFE0E7FF);
      default:
        return const Color(0xFFF1F5F9);
    }
  }

  Color _statusFg(String s) {
    switch (s.toLowerCase()) {
      case 'quoted':
        return const Color(0xFF1D4ED8);
      case 'converted':
      case 'accepted':
        return const Color(0xFF15803D);
      case 'revision_requested':
        return const Color(0xFFB45309);
      case 'rejected':
        return const Color(0xFFB91C1C);
      case 'under_review':
        return const Color(0xFF4338CA);
      default:
        return const Color(0xFF334155);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text('Custom Pack Requests'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh_rounded),
            onPressed: _loadRequests,
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: TextField(
              controller: _searchCtrl,
              onSubmitted: (_) => _loadRequests(),
              decoration: InputDecoration(
                hintText: 'Search brand, customer, size, city...',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: IconButton(
                  icon: const Icon(Icons.arrow_forward_rounded),
                  onPressed: _loadRequests,
                ),
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
            ),
          ),
          SizedBox(
            height: 44,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              itemCount: _filters.length,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (ctx, idx) {
                final f = _filters[idx];
                final selected = _statusFilter == f.$1;
                return ChoiceChip(
                  label: Text(f.$2),
                  selected: selected,
                  onSelected: (_) {
                    setState(() => _statusFilter = f.$1);
                    _loadRequests();
                  },
                );
              },
            ),
          ),
          const SizedBox(height: 8),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(_error!, textAlign: TextAlign.center),
                              const SizedBox(height: 12),
                              ElevatedButton(
                                onPressed: _loadRequests,
                                child: const Text('Retry'),
                              ),
                            ],
                          ),
                        ),
                      )
                    : _requests.isEmpty
                        ? const Center(
                            child: Text('No custom pack requests found.'),
                          )
                        : RefreshIndicator(
                            onRefresh: _loadRequests,
                            child: ListView.separated(
                              padding: const EdgeInsets.all(16),
                              itemCount: _requests.length,
                              separatorBuilder: (_, __) =>
                                  const SizedBox(height: 10),
                              itemBuilder: (ctx, idx) {
                                final r = _requests[idx];
                                final st = (r['status'] ?? 'submitted').toString();
                                final peti = (r['peti_quantity'] as num?)?.toInt() ?? 0;
                                final qty = (r['quantity'] as num?)?.toInt() ?? 0;
                                final activeQ = r['active_quotation'] is Map
                                    ? Map<String, dynamic>.from(
                                        r['active_quotation'] as Map)
                                    : null;
                                return InkWell(
                                  borderRadius: BorderRadius.circular(14),
                                  onTap: () => _openDetail(r),
                                  child: Container(
                                    padding: const EdgeInsets.all(14),
                                    decoration: BoxDecoration(
                                      color: Colors.white,
                                      borderRadius: BorderRadius.circular(14),
                                      border: Border.all(
                                          color: const Color(0xFFE2E8F0)),
                                    ),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            Expanded(
                                              child: Text(
                                                '#${r['id']} • ${r['client_name']}',
                                                style: const TextStyle(
                                                    fontSize: 15,
                                                    fontWeight: FontWeight.w800),
                                              ),
                                            ),
                                            Container(
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                      horizontal: 10,
                                                      vertical: 4),
                                              decoration: BoxDecoration(
                                                color: _statusBg(st),
                                                borderRadius:
                                                    BorderRadius.circular(20),
                                              ),
                                              child: Text(
                                                st.toUpperCase(),
                                                style: TextStyle(
                                                    fontSize: 10.5,
                                                    fontWeight: FontWeight.w800,
                                                    color: _statusFg(st)),
                                              ),
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 6),
                                        Text(
                                          'Customer: ${r['customer_name'] ?? '-'} (${r['customer_phone'] ?? '-'})',
                                          style: const TextStyle(
                                              fontSize: 12.5,
                                              color: Color(0xFF475569)),
                                        ),
                                        const SizedBox(height: 4),
                                        Wrap(
                                          spacing: 12,
                                          children: [
                                            Text(
                                              '${r['bottle_size']} • ${peti > 0 ? '$peti Peti ($qty units)' : '$qty units'}',
                                              style: const TextStyle(
                                                  fontSize: 12.5,
                                                  fontWeight: FontWeight.w700,
                                                  color: Color(0xFF0284C7)),
                                            ),
                                            Text(
                                              'City: ${r['delivery_city'] ?? '-'}',
                                              style: const TextStyle(
                                                  fontSize: 12.5,
                                                  color: Color(0xFF64748B)),
                                            ),
                                          ],
                                        ),
                                        if (activeQ != null) ...[
                                          const Divider(height: 16),
                                          Row(
                                            mainAxisAlignment:
                                                MainAxisAlignment.spaceBetween,
                                            children: [
                                              Text(
                                                'Quote v${activeQ['version']} (${activeQ['status']})',
                                                style: const TextStyle(
                                                    fontSize: 12,
                                                    fontWeight: FontWeight.w700),
                                              ),
                                              Text(
                                                '₹${activeQ['final_quotation_total']}',
                                                style: const TextStyle(
                                                    fontSize: 14,
                                                    fontWeight: FontWeight.w900,
                                                    color: Color(0xFF4F46E5)),
                                              ),
                                            ],
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                                );
                              },
                            ),
                          ),
          ),
        ],
      ),
    );
  }
}

class AdminCustomPackDetailScreen extends StatefulWidget {
  final int requestId;
  final Map<String, dynamic>? initialData;

  const AdminCustomPackDetailScreen({
    super.key,
    required this.requestId,
    this.initialData,
  });

  @override
  State<AdminCustomPackDetailScreen> createState() =>
      _AdminCustomPackDetailScreenState();
}

class _AdminCustomPackDetailScreenState
    extends State<AdminCustomPackDetailScreen> {
  bool _loading = true;
  bool _submitting = false;
  bool _changed = false;
  String? _error;
  Map<String, dynamic>? _req;

  // Quotation Builder Controllers
  final _bottleWaterCtrl = TextEditingController(text: '0');
  final _stickerCtrl = TextEditingController(text: '0');
  final _printingCtrl = TextEditingController(text: '0');
  final _packagingCtrl = TextEditingController(text: '0');
  final _labourCtrl = TextEditingController(text: '0');
  final _transportCtrl = TextEditingController(text: '0');
  final _setupCtrl = TextEditingController(text: '0');
  final _wastageCtrl = TextEditingController(text: '0');
  final _otherChargesCtrl = TextEditingController(text: '0');
  final _targetPctCtrl = TextEditingController(text: '20');
  final _gstRateCtrl = TextEditingController(text: '18');
  final _validityDaysCtrl = TextEditingController(text: '15');
  final _deliveryDaysCtrl = TextEditingController(text: '7');
  final _paymentTermsCtrl =
      TextEditingController(text: '50% advance, balance on dispatch');
  final _adminNotesCtrl = TextEditingController();
  final _customerNotesCtrl = TextEditingController(
      text: 'Quotation valid per custom branding specifications.');

  String _calcType = 'MARGIN';
  bool _gstInclusive = false;
  bool _includeBreakdown = false;
  int? _editingDraftId;

  @override
  void initState() {
    super.initState();
    _req = widget.initialData;
    _fetchDetail();
  }

  @override
  void dispose() {
    for (final c in [
      _bottleWaterCtrl,
      _stickerCtrl,
      _printingCtrl,
      _packagingCtrl,
      _labourCtrl,
      _transportCtrl,
      _setupCtrl,
      _wastageCtrl,
      _otherChargesCtrl,
      _targetPctCtrl,
      _gstRateCtrl,
      _validityDaysCtrl,
      _deliveryDaysCtrl,
      _paymentTermsCtrl,
      _adminNotesCtrl,
      _customerNotesCtrl,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _fetchDetail() async {
    setState(() {
      _loading = _req == null;
      _error = null;
    });
    try {
      final token = await SessionService().getAccessToken();
      final res = await ApiClient.get(
        Uri.parse(
            '${AppConstants.apiBaseUrl}/api/orders/custom-requests/${widget.requestId}/'),
        headers: {'Authorization': 'Bearer $token'},
      );
      final data = jsonDecode(res.body);
      if (res.statusCode == 200 && data['success'] == true) {
        final req = Map<String, dynamic>.from(data['request'] as Map);
        if (mounted) {
          setState(() {
            _req = req;
            _loading = false;
          });
          _prefillFromLatestQuote(req);
        }
      } else {
        if (mounted) {
          setState(() {
            _error = data['message']?.toString() ?? 'Failed to load request.';
            _loading = false;
          });
        }
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = 'Network error loading request.';
          _loading = false;
        });
      }
    }
  }

  void _prefillFromLatestQuote(Map<String, dynamic> req) {
    final aq = req['active_quotation'];
    if (aq is! Map) return;
    final q = Map<String, dynamic>.from(aq);
    _editingDraftId = q['status'] == 'DRAFT' ? q['id'] as int? : null;
    _bottleWaterCtrl.text = (q['bottle_water_cost'] ?? '0').toString();
    _stickerCtrl.text = (q['sticker_material_cost'] ?? '0').toString();
    _printingCtrl.text = (q['printing_cost'] ?? '0').toString();
    _packagingCtrl.text = (q['packaging_cost'] ?? '0').toString();
    _labourCtrl.text = (q['labour_production_cost'] ?? '0').toString();
    _transportCtrl.text = (q['transport_delivery_cost'] ?? '0').toString();
    _setupCtrl.text = (q['setup_design_cost'] ?? '0').toString();
    _wastageCtrl.text = (q['wastage_allowance_cost'] ?? '0').toString();
    _otherChargesCtrl.text = (q['other_charges'] ?? '0').toString();
    _calcType = (q['calculation_type'] ?? 'MARGIN').toString();
    _targetPctCtrl.text = (q['target_percentage'] ?? '20').toString();
    _gstRateCtrl.text = (q['gst_rate'] ?? '18').toString();
    _gstInclusive = q['is_gst_inclusive'] == true;
    _includeBreakdown = q['include_breakdown_to_customer'] == true;
    _validityDaysCtrl.text = (q['quotation_validity_days'] ?? '15').toString();
    _deliveryDaysCtrl.text = (q['delivery_estimate_days'] ?? '7').toString();
    _paymentTermsCtrl.text =
        (q['payment_terms'] ?? '50% advance, balance on dispatch').toString();
    _adminNotesCtrl.text = (q['admin_notes'] ?? '').toString();
    _customerNotesCtrl.text = (q['customer_notes'] ?? '').toString();
  }

  double _d(TextEditingController c) => double.tryParse(c.text.trim()) ?? 0.0;

  Map<String, double> _computePreview() {
    final totalCost = _d(_bottleWaterCtrl) +
        _d(_stickerCtrl) +
        _d(_printingCtrl) +
        _d(_packagingCtrl) +
        _d(_labourCtrl) +
        _d(_transportCtrl) +
        _d(_setupCtrl) +
        _d(_wastageCtrl);
    final pct = _d(_targetPctCtrl);
    double sellingBefore;
    if (_calcType == 'MARGIN') {
      sellingBefore = pct >= 100 ? 0 : totalCost / (1 - pct / 100);
    } else {
      sellingBefore = totalCost * (1 + pct / 100);
    }
    final preGst = sellingBefore + _d(_otherChargesCtrl);
    final gstRate = _d(_gstRateCtrl);
    double taxable;
    double gstAmt;
    double finalTotal;
    if (_gstInclusive && gstRate > 0) {
      taxable = preGst / (1 + gstRate / 100);
      gstAmt = preGst - taxable;
      finalTotal = preGst;
    } else {
      taxable = preGst;
      gstAmt = preGst * gstRate / 100;
      finalTotal = taxable + gstAmt;
    }
    final qty = (_req?['quantity'] as num?)?.toInt() ?? 1;
    final peti = (_req?['peti_quantity'] as num?)?.toInt() ?? 0;
    final upb = (_req?['units_per_peti'] as num?)?.toInt() ?? 24;
    final unitPrice = qty > 0 ? finalTotal / qty : 0.0;
    final petiPrice = peti > 0 ? finalTotal / peti : unitPrice * upb;
    return {
      'totalCost': totalCost,
      'taxable': taxable,
      'gstAmt': gstAmt,
      'finalTotal': finalTotal,
      'unitPrice': unitPrice,
      'petiPrice': petiPrice,
    };
  }

  Future<void> _submitQuotation(String action) async {
    if (_submitting) return;
    setState(() => _submitting = true);
    try {
      final token = await SessionService().getAccessToken();
      final res = await ApiClient.post(
        Uri.parse(
            '${AppConstants.apiBaseUrl}/api/orders/custom-requests/${widget.requestId}/quotations/'),
        headers: {
          'Authorization': 'Bearer $token',
          'Content-Type': 'application/json',
        },
        body: jsonEncode({
          if (_editingDraftId != null) 'quotation_id': _editingDraftId,
          'bottle_water_cost': _d(_bottleWaterCtrl),
          'sticker_material_cost': _d(_stickerCtrl),
          'printing_cost': _d(_printingCtrl),
          'packaging_cost': _d(_packagingCtrl),
          'labour_production_cost': _d(_labourCtrl),
          'transport_delivery_cost': _d(_transportCtrl),
          'setup_design_cost': _d(_setupCtrl),
          'wastage_allowance_cost': _d(_wastageCtrl),
          'other_charges': _d(_otherChargesCtrl),
          'calculation_type': _calcType,
          'target_percentage': _d(_targetPctCtrl),
          'gst_rate': _d(_gstRateCtrl),
          'is_gst_inclusive': _gstInclusive,
          'include_breakdown_to_customer': _includeBreakdown,
          'quotation_validity_days': int.tryParse(_validityDaysCtrl.text.trim()) ?? 15,
          'delivery_estimate_days': int.tryParse(_deliveryDaysCtrl.text.trim()) ?? 7,
          'payment_terms': _paymentTermsCtrl.text.trim(),
          'admin_notes': _adminNotesCtrl.text.trim(),
          'customer_notes': _customerNotesCtrl.text.trim(),
          'action': action,
        }),
      );
      final data = jsonDecode(res.body);
      if (!mounted) return;
      if ((res.statusCode == 200 || res.statusCode == 201) &&
          data['success'] == true) {
        _changed = true;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: const Color(0xFF15803D),
            content: Text(data['message']?.toString() ?? 'Quotation saved.'),
          ),
        );
        await _fetchDetail();
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: const Color(0xFFB91C1C),
            content: Text(data['message']?.toString() ?? 'Failed to save quotation.'),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            backgroundColor: Color(0xFFB91C1C),
            content: Text('Network error saving quotation.'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final req = _req;
    final preview = _computePreview();
    final fmt = NumberFormat.currency(locale: 'en_IN', symbol: '₹');
    final history = (req != null && req['quotations'] is List)
        ? (req['quotations'] as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList()
        : <Map<String, dynamic>>[];

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) Navigator.pop(context, _changed);
      },
      child: Scaffold(
        backgroundColor: const Color(0xFFF8FAFC),
        appBar: AppBar(
          title: Text('Request #${widget.requestId}'),
          actions: [
            IconButton(
              icon: const Icon(Icons.refresh_rounded),
              onPressed: _fetchDetail,
            ),
          ],
        ),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null || req == null
                ? Center(child: Text(_error ?? 'Not found'))
                : ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      _card(
                        'Customer & Specs',
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            _kv('Brand / Client', req['client_name']),
                            _kv('Customer', '${req['customer_name']} (${req['customer_phone']})'),
                            _kv('Status', (req['status'] ?? '').toString().toUpperCase()),
                            _kv('Size & Type', '${req['bottle_size']} • ${req['bottle_type']}'),
                            _kv('Packaging', req['packaging_type']),
                            _kv('Quantity', '${req['peti_quantity']} Peti (${req['quantity']} units)'),
                            _kv('Label Spec', req['label_requirement']),
                            _kv('Printing Spec', req['printing_requirement']),
                            _kv('Delivery', '${req['delivery_address']}, ${req['delivery_city']}'),
                            if ((req['additional_notes'] ?? '').toString().isNotEmpty)
                              _kv('Notes', req['additional_notes']),
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),
                      if (req['converted_order_id'] != null)
                        Container(
                          margin: const EdgeInsets.only(bottom: 14),
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: const Color(0xFFDCFCE7),
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: const Color(0xFF86EFAC)),
                          ),
                          child: Row(
                            children: [
                              const Icon(Icons.check_circle_rounded, color: Color(0xFF15803D)),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  'Converted Order: ${req['converted_order_code'] ?? 'ORD-${req['converted_order_id']}'}',
                                  style: const TextStyle(fontWeight: FontWeight.w800),
                                ),
                              ),
                              TextButton(
                                onPressed: () {
                                  Navigator.pushNamed(
                                    context,
                                    AppRoutes.orderDetail,
                                    arguments: {
                                      'orderId': req['converted_order_code'] ?? 'ORD-${req['converted_order_id']}',
                                      'dbId': req['converted_order_id'],
                                    },
                                  );
                                },
                                child: const Text('Open Order'),
                              ),
                            ],
                          ),
                        ),
                      if (req['status'] != 'converted')
                        _card(
                          'Quotation Builder (Admin Costing)',
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              _numRow('Bottle & Water (₹)', _bottleWaterCtrl, 'Sticker Material (₹)', _stickerCtrl),
                              const SizedBox(height: 10),
                              _numRow('Printing (₹)', _printingCtrl, 'Packaging / Carton (₹)', _packagingCtrl),
                              const SizedBox(height: 10),
                              _numRow('Labour & Prod (₹)', _labourCtrl, 'Transport / Freight (₹)', _transportCtrl),
                              const SizedBox(height: 10),
                              _numRow('Setup / Design (₹)', _setupCtrl, 'Wastage Allowance (₹)', _wastageCtrl),
                              const SizedBox(height: 10),
                              _numRow('Other Charges (₹)', _otherChargesCtrl, 'GST Rate (%)', _gstRateCtrl),
                              const SizedBox(height: 10),
                              Row(
                                children: [
                                  Expanded(
                                    child: DropdownButtonFormField<String>(
                                      value: _calcType,
                                      isExpanded: true,
                                      decoration: const InputDecoration(labelText: 'Calc Mode', border: OutlineInputBorder()),
                                      items: const [
                                        DropdownMenuItem(value: 'MARGIN', child: Text('Margin %')),
                                        DropdownMenuItem(value: 'MARKUP', child: Text('Markup %')),
                                      ],
                                      onChanged: (v) => setState(() => _calcType = v ?? 'MARGIN'),
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: TextField(
                                      controller: _targetPctCtrl,
                                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                      onChanged: (_) => setState(() {}),
                                      decoration: const InputDecoration(labelText: 'Target %', border: OutlineInputBorder()),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 10),
                              _numRow('Validity (Days)', _validityDaysCtrl, 'Delivery Est. (Days)', _deliveryDaysCtrl),
                              const SizedBox(height: 10),
                              TextField(
                                controller: _paymentTermsCtrl,
                                decoration: const InputDecoration(labelText: 'Payment Terms', border: OutlineInputBorder()),
                              ),
                              const SizedBox(height: 10),
                              TextField(
                                controller: _customerNotesCtrl,
                                maxLines: 2,
                                decoration: const InputDecoration(labelText: 'Customer Terms / Notes', border: OutlineInputBorder()),
                              ),
                              const SizedBox(height: 10),
                              TextField(
                                controller: _adminNotesCtrl,
                                maxLines: 2,
                                decoration: const InputDecoration(labelText: 'Internal Admin Notes (Hidden)', border: OutlineInputBorder()),
                              ),
                              SwitchListTile(
                                contentPadding: EdgeInsets.zero,
                                title: const Text('GST Inclusive Pricing', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                                value: _gstInclusive,
                                onChanged: (v) => setState(() => _gstInclusive = v),
                              ),
                              SwitchListTile(
                                contentPadding: EdgeInsets.zero,
                                title: const Text('Show Cost Breakdown to Customer', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                                value: _includeBreakdown,
                                onChanged: (v) => setState(() => _includeBreakdown = v),
                              ),
                              const Divider(height: 20),
                              Container(
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFEEF2FF),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: Column(
                                  children: [
                                    _kv('Internal Cost (C)', fmt.format(preview['totalCost'])),
                                    _kv('Subtotal (Pre-GST)', fmt.format(preview['taxable'])),
                                    _kv('GST (${_d(_gstRateCtrl).toStringAsFixed(1)}%)', fmt.format(preview['gstAmt'])),
                                    _kv('Customer Final Total', fmt.format(preview['finalTotal'])),
                                    _kv('Rate / Peti', fmt.format(preview['petiPrice'])),
                                    _kv('Rate / Unit', fmt.format(preview['unitPrice'])),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 14),
                              Row(
                                children: [
                                  Expanded(
                                    child: OutlinedButton(
                                      onPressed: _submitting ? null : () => _submitQuotation('SAVE_DRAFT'),
                                      child: const Text('Save Draft'),
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    flex: 2,
                                    child: ElevatedButton.icon(
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: const Color(0xFF4F46E5),
                                        foregroundColor: Colors.white,
                                      ),
                                      onPressed: _submitting ? null : () => _submitQuotation('SEND_TO_CUSTOMER'),
                                      icon: const Icon(Icons.send_rounded, size: 18),
                                      label: Text(_submitting ? 'Sending...' : 'Send Quotation'),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      if (history.isNotEmpty) ...[
                        const SizedBox(height: 14),
                        _card(
                          'Quotation History',
                          Column(
                            children: history.map((q) {
                              return ListTile(
                                dense: true,
                                contentPadding: EdgeInsets.zero,
                                title: Text('v${q['version']} • ${q['status']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                                subtitle: Text(
                                  'Valid: ${q['valid_until'] ?? '-'} ${(q['revision_reason'] ?? '').toString().isNotEmpty ? '\nNote: ${q['revision_reason']}' : ''}',
                                ),
                                trailing: Text(fmt.format(double.tryParse(q['final_quotation_total']?.toString() ?? '') ?? 0), style: const TextStyle(fontWeight: FontWeight.w900)),
                              );
                            }).toList(),
                          ),
                        ),
                      ],
                    ],
                  ),
      ),
    );
  }

  Widget _numRow(String l1, TextEditingController c1, String l2, TextEditingController c2) {
    return Row(
      children: [
        Expanded(
          child: TextField(
            controller: c1,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(labelText: l1, border: const OutlineInputBorder()),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: TextField(
            controller: c2,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(labelText: l2, border: const OutlineInputBorder()),
          ),
        ),
      ],
    );
  }

  Widget _card(String title, Widget child) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
          const SizedBox(height: 10),
          child,
        ],
      ),
    );
  }

  Widget _kv(String k, dynamic v) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2.5),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(width: 125, child: Text(k, style: const TextStyle(fontSize: 12.5, color: Color(0xFF64748B), fontWeight: FontWeight.w600))),
          Expanded(child: Text((v ?? '-').toString(), style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700))),
        ],
      ),
    );
  }
}
