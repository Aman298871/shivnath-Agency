import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/services/api_client.dart';
import '../../../core/services/session_service.dart';
import '../../../routes/app_routes.dart';
import 'custom_order_screen.dart';

class CustomerCustomRequestsScreen extends StatefulWidget {
  final int? initialRequestId;
  const CustomerCustomRequestsScreen({super.key, this.initialRequestId});

  @override
  State<CustomerCustomRequestsScreen> createState() =>
      _CustomerCustomRequestsScreenState();
}

class _CustomerCustomRequestsScreenState
    extends State<CustomerCustomRequestsScreen> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _requests = [];
  bool _didOpenInitial = false;

  @override
  void initState() {
    super.initState();
    _loadRequests();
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
            _error = 'Please log in to view your custom pack requests.';
            _loading = false;
          });
        }
        return;
      }
      final res = await ApiClient.get(
        Uri.parse('${AppConstants.apiBaseUrl}/api/orders/custom-requests/'),
        headers: {'Authorization': 'Bearer $token'},
      );
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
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
        final data = jsonDecode(res.body);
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
          _error = 'Network error while loading custom pack requests.';
          _loading = false;
        });
      }
    }
  }

  Future<void> _openDetail(Map<String, dynamic> req) async {
    final changed = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => CustomerCustomRequestDetailScreen(
          requestId: req['id'] as int,
          initialData: req,
        ),
      ),
    );
    if (changed == true) {
      _loadRequests();
    }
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

  String _statusLabel(String s) {
    switch (s.toLowerCase()) {
      case 'submitted':
        return 'Submitted';
      case 'under_review':
        return 'Under Review';
      case 'quoted':
        return 'Quotation Received';
      case 'revision_requested':
        return 'Revision Requested';
      case 'accepted':
        return 'Accepted';
      case 'rejected':
        return 'Rejected';
      case 'converted':
        return 'Order Placed';
      default:
        return s.toUpperCase();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text('My Custom Pack Requests'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh_rounded),
            tooltip: 'Refresh',
            onPressed: _loadRequests,
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        backgroundColor: const Color(0xFF4F46E5),
        foregroundColor: Colors.white,
        onPressed: () async {
          final created = await Navigator.push<bool>(
            context,
            MaterialPageRoute(builder: (_) => const CustomOrderScreen()),
          );
          if (created == true) _loadRequests();
        },
        icon: const Icon(Icons.add_rounded),
        label: const Text('New Request'),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.error_outline_rounded,
                            size: 48, color: Color(0xFFB91C1C)),
                        const SizedBox(height: 12),
                        Text(_error!,
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                                color: Color(0xFF334155),
                                fontWeight: FontWeight.w600)),
                        const SizedBox(height: 16),
                        ElevatedButton.icon(
                          onPressed: _loadRequests,
                          icon: const Icon(Icons.refresh),
                          label: const Text('Retry'),
                        ),
                      ],
                    ),
                  ),
                )
              : _requests.isEmpty
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(28),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(Icons.workspace_premium_outlined,
                                size: 56, color: Color(0xFF6366F1)),
                            const SizedBox(height: 14),
                            const Text(
                              'No Custom Pack Requests Yet',
                              style: TextStyle(
                                  fontSize: 17, fontWeight: FontWeight.w800),
                            ),
                            const SizedBox(height: 6),
                            const Text(
                              'Submit your custom branded bottle or jar requirements to get an official quotation from Shivnath Agencies.',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                  fontSize: 13, color: Color(0xFF64748B)),
                            ),
                            const SizedBox(height: 18),
                            ElevatedButton.icon(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF4F46E5),
                                foregroundColor: Colors.white,
                              ),
                              onPressed: () async {
                                final created = await Navigator.push<bool>(
                                  context,
                                  MaterialPageRoute(
                                      builder: (_) =>
                                          const CustomOrderScreen()),
                                );
                                if (created == true) _loadRequests();
                              },
                              icon: const Icon(Icons.add),
                              label: const Text('Create Custom Pack Request'),
                            ),
                          ],
                        ),
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: _loadRequests,
                      child: ListView.separated(
                        padding: const EdgeInsets.fromLTRB(16, 16, 16, 88),
                        itemCount: _requests.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 12),
                        itemBuilder: (ctx, idx) {
                          final req = _requests[idx];
                          final status = (req['status'] ?? 'submitted').toString();
                          final activeQuote = req['active_quotation'] is Map
                              ? Map<String, dynamic>.from(
                                  req['active_quotation'] as Map)
                              : null;
                          final petiQty = (req['peti_quantity'] as num?)?.toInt() ?? 0;
                          final totalUnits = (req['quantity'] as num?)?.toInt() ?? 0;
                          final quoteTotal = activeQuote != null
                              ? double.tryParse(
                                      activeQuote['final_quotation_total']
                                              ?.toString() ??
                                          '') ??
                                  0.0
                              : null;

                          return InkWell(
                            borderRadius: BorderRadius.circular(14),
                            onTap: () => _openDetail(req),
                            child: Container(
                              padding: const EdgeInsets.all(14),
                              decoration: BoxDecoration(
                                color: Colors.white,
                                borderRadius: BorderRadius.circular(14),
                                border: Border.all(color: const Color(0xFFE2E8F0)),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Expanded(
                                        child: Text(
                                          '${req['client_name'] ?? 'Custom Pack'} (#${req['id']})',
                                          style: const TextStyle(
                                              fontSize: 15,
                                              fontWeight: FontWeight.w800,
                                              color: Color(0xFF0F172A)),
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                            horizontal: 10, vertical: 4),
                                        decoration: BoxDecoration(
                                          color: _statusBg(status),
                                          borderRadius: BorderRadius.circular(20),
                                        ),
                                        child: Text(
                                          _statusLabel(status),
                                          style: TextStyle(
                                              fontSize: 11,
                                              fontWeight: FontWeight.w700,
                                              color: _statusFg(status)),
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 8),
                                  Wrap(
                                    spacing: 10,
                                    runSpacing: 4,
                                    children: [
                                      Text(
                                        'Size: ${req['bottle_size'] ?? '-'}',
                                        style: const TextStyle(
                                            fontSize: 12.5,
                                            color: Color(0xFF475569),
                                            fontWeight: FontWeight.w600),
                                      ),
                                      Text(
                                        petiQty > 0
                                            ? '$petiQty Peti ($totalUnits units)'
                                            : '$totalUnits units',
                                        style: const TextStyle(
                                            fontSize: 12.5,
                                            color: Color(0xFF0284C7),
                                            fontWeight: FontWeight.w700),
                                      ),
                                      Text(
                                        'City: ${req['delivery_city'] ?? '-'}',
                                        style: const TextStyle(
                                            fontSize: 12.5,
                                            color: Color(0xFF475569)),
                                      ),
                                    ],
                                  ),
                                  if (activeQuote != null && quoteTotal != null) ...[
                                    const Divider(height: 18),
                                    Row(
                                      mainAxisAlignment:
                                          MainAxisAlignment.spaceBetween,
                                      children: [
                                        Flexible(
                                          child: Text(
                                            'Quotation v${activeQuote['version']} • ${activeQuote['status']}',
                                            style: const TextStyle(
                                                fontSize: 12.5,
                                                fontWeight: FontWeight.w700,
                                                color: Color(0xFF1E293B)),
                                          ),
                                        ),
                                        Text(
                                          '₹${quoteTotal.toStringAsFixed(2)}',
                                          style: const TextStyle(
                                              fontSize: 15,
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
    );
  }
}

class CustomerCustomRequestDetailScreen extends StatefulWidget {
  final int requestId;
  final Map<String, dynamic>? initialData;

  const CustomerCustomRequestDetailScreen({
    super.key,
    required this.requestId,
    this.initialData,
  });

  @override
  State<CustomerCustomRequestDetailScreen> createState() =>
      _CustomerCustomRequestDetailScreenState();
}

class _CustomerCustomRequestDetailScreenState
    extends State<CustomerCustomRequestDetailScreen> {
  bool _loading = true;
  bool _acting = false;
  bool _changed = false;
  String? _error;
  Map<String, dynamic>? _req;

  @override
  void initState() {
    super.initState();
    _req = widget.initialData;
    _fetchDetail();
  }

  Future<void> _fetchDetail() async {
    setState(() {
      _loading = _req == null;
      _error = null;
    });
    try {
      final token = await SessionService().getAccessToken();
      if (token == null || token.isEmpty) {
        if (mounted) {
          setState(() {
            _error = 'Session expired. Please log in again.';
            _loading = false;
          });
        }
        return;
      }
      final res = await ApiClient.get(
        Uri.parse(
            '${AppConstants.apiBaseUrl}/api/orders/custom-requests/${widget.requestId}/'),
        headers: {'Authorization': 'Bearer $token'},
      );
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        if (mounted) {
          setState(() {
            _req = Map<String, dynamic>.from(data['request'] as Map);
            _loading = false;
          });
        }
      } else {
        final data = jsonDecode(res.body);
        if (mounted) {
          setState(() {
            _error = data['message']?.toString() ?? 'Failed to load details.';
            _loading = false;
          });
        }
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = 'Network error loading request details.';
          _loading = false;
        });
      }
    }
  }

  double _num(dynamic v) => double.tryParse(v?.toString() ?? '') ?? 0.0;

  Future<void> _performQuoteAction(
    int quotationId,
    String action, {
    String reason = '',
  }) async {
    if (_acting) return;
    setState(() => _acting = true);
    try {
      final token = await SessionService().getAccessToken();
      final res = await ApiClient.post(
        Uri.parse(
            '${AppConstants.apiBaseUrl}/api/orders/custom-quotations/$quotationId/action/'),
        headers: {
          'Authorization': 'Bearer $token',
          'Content-Type': 'application/json',
        },
        body: jsonEncode({
          'action': action,
          if (reason.isNotEmpty) 'reason': reason,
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
            content: Text(data['message']?.toString() ?? 'Action completed.'),
          ),
        );
        await _fetchDetail();

        if (action == 'accept' && data['order_id'] != null) {
          final orderCode =
              data['order_code']?.toString() ?? 'ORD-${data['order_id']}';
          Navigator.pushNamed(
            context,
            AppRoutes.orderDetail,
            arguments: {
              'orderId': orderCode,
              'dbId': data['order_id'],
            },
          );
        }
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: const Color(0xFFB91C1C),
            content: Text(data['message']?.toString() ?? 'Action failed.'),
          ),
        );
        await _fetchDetail();
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            backgroundColor: Color(0xFFB91C1C),
            content: Text('Network error while submitting quotation action.'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _acting = false);
    }
  }

  Future<void> _confirmAccept(Map<String, dynamic> q) async {
    final total = _num(q['final_quotation_total']).toStringAsFixed(2);
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Accept Quotation & Place Order?'),
        content: Text(
          'Accepting Quotation v${q['version']} will create a confirmed order for ₹$total under terms: ${q['payment_terms'] ?? '-'}.',
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF15803D),
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Accept & Place Order'),
          ),
        ],
      ),
    );
    if (ok == true) {
      await _performQuoteAction(q['id'] as int, 'accept');
    }
  }

  Future<void> _promptReasonAndAct(
    Map<String, dynamic> q, {
    required String action,
    required String title,
    required String hint,
    required bool requiredReason,
  }) async {
    final ctrl = TextEditingController();
    final submitted = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: SingleChildScrollView(
          child: TextField(
            controller: ctrl,
            maxLines: 3,
            decoration: InputDecoration(
              hintText: hint,
              border: const OutlineInputBorder(),
            ),
          ),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          ElevatedButton(
            onPressed: () {
              final text = ctrl.text.trim();
              if (requiredReason && text.isEmpty) {
                ScaffoldMessenger.of(ctx).showSnackBar(
                  const SnackBar(content: Text('Please enter a reason.')),
                );
                return;
              }
              Navigator.pop(ctx, text);
            },
            child: const Text('Submit'),
          ),
        ],
      ),
    );
    if (submitted != null) {
      await _performQuoteAction(q['id'] as int, action, reason: submitted);
    }
  }

  @override
  Widget build(BuildContext context) {
    final req = _req;
    final activeQuote = (req != null && req['active_quotation'] is Map)
        ? Map<String, dynamic>.from(req['active_quotation'] as Map)
        : null;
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
          title: Text('Custom Request #${widget.requestId}'),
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
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(_error ?? 'Request not found.'),
                    ),
                  )
                : RefreshIndicator(
                    onRefresh: _fetchDetail,
                    child: ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        _sectionCard(
                          title: 'Request Specifications',
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              _kv('Brand / Client', req['client_name']),
                              _kv('Status', (req['status'] ?? '').toString().toUpperCase()),
                              _kv('Bottle / Jar Size', req['bottle_size']),
                              _kv('Bottle Type', req['bottle_type']),
                              _kv('Packaging', req['packaging_type']),
                              _kv(
                                'Quantity',
                                (req['peti_quantity'] as num? ?? 0) > 0
                                    ? '${req['peti_quantity']} Peti (${req['quantity']} units)'
                                    : '${req['quantity']} units',
                              ),
                              if ((req['label_requirement'] ?? '').toString().isNotEmpty)
                                _kv('Label Spec', req['label_requirement']),
                              if ((req['printing_requirement'] ?? '').toString().isNotEmpty)
                                _kv('Printing Spec', req['printing_requirement']),
                              _kv('Delivery City', req['delivery_city']),
                              _kv('Delivery Address', req['delivery_address']),
                              if ((req['requested_delivery_date'] ?? '').toString().isNotEmpty)
                                _kv('Requested Date', req['requested_delivery_date']),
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
                                const Icon(Icons.check_circle_rounded,
                                    color: Color(0xFF15803D)),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    'Order Created: ${req['converted_order_code'] ?? 'ORD-${req['converted_order_id']}'}',
                                    style: const TextStyle(
                                        fontWeight: FontWeight.w800,
                                        color: Color(0xFF166534)),
                                  ),
                                ),
                                TextButton(
                                  onPressed: () {
                                    Navigator.pushNamed(
                                      context,
                                      AppRoutes.orderDetail,
                                      arguments: {
                                        'orderId': req['converted_order_code'] ??
                                            'ORD-${req['converted_order_id']}',
                                        'dbId': req['converted_order_id'],
                                      },
                                    );
                                  },
                                  child: const Text('View Order'),
                                ),
                              ],
                            ),
                          ),
                        if (activeQuote == null)
                          _sectionCard(
                            title: 'Quotation Status',
                            child: const Text(
                              'Awaiting Admin review and official quotation. You will receive a notification once pricing is ready.',
                              style: TextStyle(
                                  color: Color(0xFF64748B),
                                  fontWeight: FontWeight.w600),
                            ),
                          )
                        else
                          _buildActiveQuotationCard(activeQuote),
                        if (history.length > 1) ...[
                          const SizedBox(height: 14),
                          _sectionCard(
                            title: 'Quotation Version History',
                            child: Column(
                              children: history.map((q) {
                                return ListTile(
                                  dense: true,
                                  contentPadding: EdgeInsets.zero,
                                  title: Text(
                                    'Version v${q['version']} • ${q['status']}',
                                    style: const TextStyle(
                                        fontWeight: FontWeight.w700,
                                        fontSize: 13),
                                  ),
                                  subtitle: Text(
                                    'Valid until: ${q['valid_until'] ?? '-'}',
                                    style: const TextStyle(fontSize: 12),
                                  ),
                                  trailing: Text(
                                    '₹${_num(q['final_quotation_total']).toStringAsFixed(2)}',
                                    style: const TextStyle(
                                        fontWeight: FontWeight.w800,
                                        color: Color(0xFF0F172A)),
                                  ),
                                );
                              }).toList(),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
      ),
    );
  }

  Widget _buildActiveQuotationCard(Map<String, dynamic> q) {
    final status = (q['status'] ?? '').toString().toUpperCase();
    final isExpired = q['is_expired'] == true || status == 'EXPIRED';
    final canAct = status == 'SENT' && !isExpired;
    final gstRate = _num(q['gst_rate']);
    final gstInclusive = q['is_gst_inclusive'] == true;

    return _sectionCard(
      title: 'Official Quotation (v${q['version']})',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Status: ${isExpired ? 'EXPIRED' : status}',
                style: TextStyle(
                  fontWeight: FontWeight.w800,
                  color: isExpired
                      ? const Color(0xFFB91C1C)
                      : status == 'ACCEPTED'
                          ? const Color(0xFF15803D)
                          : const Color(0xFF1D4ED8),
                ),
              ),
              if (q['valid_until'] != null)
                Text(
                  'Valid until ${q['valid_until']}',
                  style: const TextStyle(
                      fontSize: 12,
                      color: Color(0xFF64748B),
                      fontWeight: FontWeight.w600),
                ),
            ],
          ),
          const Divider(height: 20),
          _priceRow('Taxable Subtotal', _num(q['subtotal_before_gst'])),
          _priceRow(
            'GST (${gstRate.toStringAsFixed(1)}% ${gstInclusive ? 'Incl.' : 'Extra'})',
            _num(q['gst_amount']),
          ),
          const Divider(height: 16),
          _priceRow('Final Quotation Total', _num(q['final_quotation_total']),
              bold: true, color: const Color(0xFF4F46E5)),
          const SizedBox(height: 8),
          _kv('Rate per Peti/Box',
              '₹${_num(q['peti_quotation_price']).toStringAsFixed(2)}'),
          _kv('Rate per Unit/Bottle',
              '₹${_num(q['unit_quotation_price']).toStringAsFixed(2)}'),
          _kv('Payment Terms', q['payment_terms']),
          _kv('Estimated Delivery', '${q['delivery_estimate_days'] ?? 7} days'),
          if ((q['customer_notes'] ?? '').toString().isNotEmpty)
            _kv('Terms & Notes', q['customer_notes']),
          if ((q['revision_reason'] ?? '').toString().isNotEmpty)
            _kv('Your Note', q['revision_reason']),
          if (isExpired) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFFEF2F2),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFFECACA)),
              ),
              child: const Text(
                'This quotation has expired. Please create a new request or contact Admin for a revised quotation.',
                style: TextStyle(
                    fontSize: 12.5,
                    color: Color(0xFFB91C1C),
                    fontWeight: FontWeight.w700),
              ),
            ),
          ],
          if (canAct) ...[
            const SizedBox(height: 16),
            SizedBox(
              width: double.infinity,
              height: 46,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF15803D),
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12)),
                ),
                onPressed: _acting ? null : () => _confirmAccept(q),
                icon: const Icon(Icons.check_circle_outline),
                label: Text(_acting ? 'Processing...' : 'Accept & Place Order'),
              ),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _acting
                        ? null
                        : () => _promptReasonAndAct(
                              q,
                              action: 'request_revision',
                              title: 'Request Quotation Revision',
                              hint: 'Describe the price or spec changes needed...',
                              requiredReason: true,
                            ),
                    icon: const Icon(Icons.edit_note_rounded, size: 18),
                    label: const Text('Revision'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                        foregroundColor: const Color(0xFFB91C1C)),
                    onPressed: _acting
                        ? null
                        : () => _promptReasonAndAct(
                              q,
                              action: 'reject',
                              title: 'Reject Quotation',
                              hint: 'Optional reason for rejecting...',
                              requiredReason: false,
                            ),
                    icon: const Icon(Icons.close_rounded, size: 18),
                    label: const Text('Reject'),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  Widget _sectionCard({required String title, required Widget child}) {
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
          Text(title,
              style: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w800,
                  color: Color(0xFF0F172A))),
          const SizedBox(height: 10),
          child,
        ],
      ),
    );
  }

  Widget _kv(String k, dynamic v) {
    final val = (v ?? '-').toString();
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 130,
            child: Text(k,
                style: const TextStyle(
                    fontSize: 12.5,
                    color: Color(0xFF64748B),
                    fontWeight: FontWeight.w600)),
          ),
          Expanded(
            child: Text(val.isEmpty ? '-' : val,
                style: const TextStyle(
                    fontSize: 12.5,
                    color: Color(0xFF0F172A),
                    fontWeight: FontWeight.w600)),
          ),
        ],
      ),
    );
  }

  Widget _priceRow(String label, double val, {bool bold = false, Color? color}) {
    final fmt = NumberFormat.currency(locale: 'en_IN', symbol: '₹');
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Flexible(
            child: Text(label,
                style: TextStyle(
                    fontSize: bold ? 14.5 : 13,
                    fontWeight: bold ? FontWeight.w800 : FontWeight.w600,
                    color: color ?? const Color(0xFF334155))),
          ),
          Text(fmt.format(val),
              style: TextStyle(
                  fontSize: bold ? 16 : 13.5,
                  fontWeight: bold ? FontWeight.w900 : FontWeight.w700,
                  color: color ?? const Color(0xFF0F172A))),
        ],
      ),
    );
  }
}
