import 'dart:io';
import 'package:file_saver/file_saver.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:http/http.dart' as http;
import 'package:intl/intl.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';

import '../../../core/constants/app_constants.dart';
import '../../../core/providers/auth_provider.dart';
import '../../../core/repositories/app_repositories.dart';
import '../../../core/services/OrderService.dart';
import '../../../core/services/session_service.dart';
import '../../../core/theme/brand_colors.dart';
import '../../../core/widgets/app_components.dart';
import '../../../core/widgets/app_toast.dart';
import '../../../core/widgets/cancel_order_dialog.dart';
import '../../../core/widgets/product_thumbnail.dart';
import '../../../core/widgets/thermal_bill_preview_modal.dart';
import '../../../core/utils/contact_action_helper.dart';
import '../../../core/widgets/customer_outstanding_breakdown_modal.dart';

class OrderDetailScreen extends StatefulWidget {
  final String orderId;
  final String? amount;
  final String? status;
  final Map<String, dynamic>? initialOrder;
  final int? dbId;

  const OrderDetailScreen({
    super.key,
    required this.orderId,
    this.amount,
    this.status,
    this.initialOrder,
    this.dbId,
  });

  @override
  State<OrderDetailScreen> createState() => _OrderDetailScreenState();
}

class _OrderDetailScreenState extends State<OrderDetailScreen> {
  final OrderRepository _orderRepository = OrderRepository();
  final AuthRepository _authRepository = AuthRepository();
  Map<String, dynamic>? _order;
  bool _loading = false;
  bool _updatingStatus = false;
  String? _error;
  String? _userRole;

  bool get _isAdminOrStaff {
    final r = (_userRole ?? '').toLowerCase();
    return r == 'admin' || r == 'super_admin' || r == 'staff' || r == 'franchise';
  }

  bool get _canUpdateOrders {
    try {
      final auth = context.read<AuthProvider>();
      final u = auth.currentUser;
      if (u == null) return _isAdminOrStaff;
      if (u.isSuperAdmin) return true;
      if (u.isCustomer) return false;
      if (u.isFranchise) return true;
      return u.hasPermission('orders', 'edit');
    } catch (_) {
      return _isAdminOrStaff;
    }
  }

  @override
  void initState() {
    super.initState();
    _loadUserRole();
    if (widget.initialOrder != null) {
      _order = Map<String, dynamic>.from(widget.initialOrder!);
    }
    _fetchLatestOrder();
  }

  Future<void> _loadUserRole() async {
    try {
      final user = await _authRepository.getCachedUser();
      if (user != null && mounted) {
        setState(() {
          _userRole = user.role;
        });
      }
    } catch (_) {}
  }

  int? get _resolvedDbId {
    if (widget.dbId != null && widget.dbId! > 0) return widget.dbId;
    if (_order != null && _order!['id'] != null) {
      final parsed = int.tryParse(_order!['id'].toString());
      if (parsed != null && parsed > 0) return parsed;
    }
    final raw = widget.orderId.replaceAll('ORD-', '').replaceAll('#', '').trim();
    final parsed = int.tryParse(raw);
    return parsed;
  }

  Future<void> _fetchLatestOrder() async {
    int? id = _resolvedDbId;
    if (id == null || id <= 0) {
      try {
        final cleanWidgetId = widget.orderId.replaceAll('#', '').toLowerCase().trim();
        final searchRes = await _orderRepository.getOrders(search: cleanWidgetId);
        if (searchRes['success'] == true && searchRes['data'] != null) {
          final List ordersList = searchRes['data']['orders'] ?? (searchRes['data'] is List ? searchRes['data'] : []);
          for (final item in ordersList) {
            if (item is Map) {
              final mapped = _orderRepository.mapOrder(Map<String, dynamic>.from(item));
              final ordIdStr = (mapped['orderId'] ?? '').toString().replaceAll('#', '').toLowerCase().trim();
              final dbIdStr = (mapped['id'] ?? '').toString().trim();
              if (ordIdStr == cleanWidgetId || dbIdStr == cleanWidgetId) {
                id = mapped['id'] is int ? mapped['id'] as int : int.tryParse('${mapped['id']}');
                _order = mapped;
                break;
              }
            }
          }
        }
      } catch (_) {}
    }
    if (id == null || id <= 0) {
      if (_order == null && mounted) {
        setState(() {
          _loading = false;
          _error = 'Order "${widget.orderId}" could not be loaded. It may have been deleted, updated, or the server is unreachable.';
        });
      }
      return;
    }

    if (_order == null) {
      setState(() => _loading = true);
    }

    try {
      final res = await _orderRepository.getOrder(id);
      if (!mounted) return;

      if (res['success'] == true && res['data'] is Map) {
        final raw = res['data']['order'] ?? res['data'];
        if (raw is Map) {
          final mapped = _orderRepository.mapOrder(Map<String, dynamic>.from(raw));
          setState(() {
            _order = mapped;
            _loading = false;
            _error = null;
          });
          return;
        }
      }

      if (_order == null) {
        setState(() {
          _loading = false;
          _error = res['message']?.toString() ?? 'Unable to fetch order details.';
        });
      }
    } catch (e) {
      if (!mounted) return;
      if (_order == null) {
        setState(() {
          _loading = false;
          _error = 'Network error while loading order: $e';
        });
      }
    }
  }

  String _formatDateTime(dynamic value) {
    if (value == null || value.toString().isEmpty) return '';
    try {
      final dt = DateTime.parse(value.toString()).toLocal();
      return DateFormat('dd MMM yyyy • hh:mm a').format(dt);
    } catch (_) {
      return value.toString();
    }
  }

  @override
  Widget build(BuildContext context) {
    final orderCode = _order?['orderId']?.toString() ??
        (widget.orderId.startsWith('#') ? widget.orderId : '#${widget.orderId}');

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: Text(
          orderCode,
          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18),
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.receipt_long_rounded),
            tooltip: 'View Bill / Tax Invoice',
            onPressed: _showInvoiceModal,
          ),
          IconButton(
            icon: const Icon(Icons.refresh_rounded),
            tooltip: 'Refresh order status',
            onPressed: _fetchLatestOrder,
          ),
        ],
      ),
      body: _loading && _order == null
          ? const Center(child: CircularProgressIndicator())
          : _error != null && _order == null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(Icons.error_outline_rounded,
                            size: 48, color: Color(0xFFEF4444)),
                        const SizedBox(height: 12),
                        Text(
                          _error!,
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w600,
                              color: Color(0xFF64748B)),
                        ),
                        const SizedBox(height: 16),
                        ElevatedButton.icon(
                          onPressed: _fetchLatestOrder,
                          icon: const Icon(Icons.refresh_rounded, size: 18),
                          label: const Text('Retry'),
                        ),
                        const SizedBox(height: 10),
                        OutlinedButton.icon(
                          onPressed: () => Navigator.pop(context),
                          icon: const Icon(Icons.arrow_back_rounded, size: 18),
                          label: const Text('Back to Dashboard'),
                        ),
                      ],
                    ),
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _fetchLatestOrder,
                  child: Center(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 820),
                      child: ListView(
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 20),
                        children: [
                          _buildHeaderCard(),
                          const SizedBox(height: 16),
                          _buildStatusReasonAlertCard(),
                          const SizedBox(height: 16),
                          _buildInvoiceCard(),
                          if (_isAdminOrStaff && _canUpdateOrders) ...[
                            const SizedBox(height: 16),
                            _buildAdminActionsCard(),
                          ],
                          const SizedBox(height: 16),
                          _buildFulfillmentCard(),
                          const SizedBox(height: 16),
                          _buildDeliveryAddressCard(),
                          const SizedBox(height: 16),
                          _buildItemsCard(),
                          const SizedBox(height: 16),
                          _buildPriceSummaryCard(),
                          if (_order?['is_urgent'] == true) ...[
                            const SizedBox(height: 12),
                            Card(
                              elevation: 0,
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(14),
                                side: const BorderSide(color: Color(0xFFFED7AA)),
                              ),
                              color: const Color(0xFFFFF7ED),
                              child: Padding(
                                padding: const EdgeInsets.all(14),
                                child: Row(
                                  children: [
                                    const Icon(Icons.bolt_rounded, color: Color(0xFFEA580C), size: 22),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: Text(
                                        'URGENT ORDER • Fee: ₹${(double.tryParse((_order?['urgent_delivery_fee'] ?? 0).toString()) ?? 0.0).toStringAsFixed(2)}'
                                        '${_order?['urgent_distance_km'] != null ? ' • ${_order?['urgent_distance_km']} km' : ''}'
                                        '${(_order?['urgent_slab_label'] ?? '').toString().isNotEmpty ? ' • ${_order?['urgent_slab_label']}' : ''}',
                                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xFF9A3412)),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                          const SizedBox(height: 16),
                          _buildCustomerCancellationCard(),
                          const SizedBox(height: 16),
                          _buildPaymentHelpAndContactCard(),
                          const SizedBox(height: 16),
                          _buildTimelineCard(),
                          const SizedBox(height: 16),
                          _buildPaymentHistoryCard(),
                          const SizedBox(height: 24),
                        ],
                      ),
                    ),
                  ),
                ),
    );
  }

  Widget _buildAdminActionsCard() {
    final curStatus = (_order?['status'] ?? widget.status ?? 'Order Placement').toString();
    final lower = curStatus.toLowerCase();
    final dbId = _resolvedDbId;

    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Color(0xFFBAE6FD), width: 1.5),
      ),
      color: const Color(0xFFF0F9FF),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: const Color(0xFF0284C7),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(
                    Icons.admin_panel_settings_rounded,
                    color: Colors.white,
                    size: 20,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'ADMIN ORDER OPERATIONS',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w900,
                          color: Color(0xFF0369A1),
                          letterSpacing: 0.5,
                        ),
                      ),
                      Text(
                        'Current Stage: $curStatus',
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFF0F172A),
                        ),
                      ),
                    ],
                  ),
                ),
                if (_updatingStatus)
                  const SizedBox(
                    width: 20,
                    height: 20,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
              ],
            ),
            const SizedBox(height: 14),
            const Divider(color: Color(0xFFBAE6FD)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF0284C7),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                  ),
                  icon: const Icon(Icons.published_with_changes_rounded, size: 18),
                  label: const Text(
                    'UPDATE STATUS / FULFILL',
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                  ),
                  onPressed: (_updatingStatus || dbId == null) ? null : () => _showStatusUpdateDialog(dbId, curStatus),
                ),
                if (lower.contains('placement') || lower.contains('pending'))
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF0D9488),
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    ),
                    icon: const Icon(Icons.check_circle_outline_rounded, size: 18),
                    label: const Text(
                      'APPROVE ORDER',
                      style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                    ),
                    onPressed: (_updatingStatus || dbId == null) ? null : () => _performStatusUpdate(dbId, 'Plant Approval'),
                  ),
                if (lower.contains('approval') || lower.contains('prep'))
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF2563EB),
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    ),
                    icon: const Icon(Icons.local_shipping_outlined, size: 18),
                    label: const Text(
                      'DISPATCH ORDER',
                      style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                    ),
                    onPressed: (_updatingStatus || dbId == null) ? null : () => _performStatusUpdate(dbId, 'Dispatch'),
                  ),
                if (lower.contains('dispatch') && !lower.contains('out_for_delivery'))
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF0284C7),
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    ),
                    icon: const Icon(Icons.delivery_dining_rounded, size: 18),
                    label: const Text(
                      'OUT FOR DELIVERY',
                      style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                    ),
                    onPressed: (_updatingStatus || dbId == null) ? null : () => _performStatusUpdate(dbId, 'out_for_delivery'),
                  ),
                if (lower.contains('dispatch') || lower.contains('out_for_delivery'))
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF16A34A),
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    ),
                    icon: const Icon(Icons.task_alt_rounded, size: 18),
                    label: const Text(
                      'CONFIRM DELIVERED',
                      style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                    ),
                    onPressed: (_updatingStatus || dbId == null) ? null : () => _performStatusUpdate(dbId, 'Delivered'),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _performStatusUpdate(int id, String newStatus) async {
    if (!_canUpdateOrders) {
      AppToast.show(context, 'Access restricted: You do not have permission to update this order.');
      return;
    }
    if (newStatus.toLowerCase() == 'cancelled') {
      final confirmed = await CancelOrderDialog.show(
        context,
        orderCode: widget.orderId.isNotEmpty ? widget.orderId : 'ORD-$id',
      );
      if (confirmed != true) {
        return;
      }
    }

    setState(() => _updatingStatus = true);
    try {
      final res = await _orderRepository.updateOrderStatus(id, newStatus);
      if (!mounted) return;
      if (res['success'] == true) {
        AppToast.success(context, 'Order transitioned to $newStatus successfully!');
        await _fetchLatestOrder();
      } else {
        AppToast.error(context, res['message'] ?? 'Failed to update order status.');
      }
    } catch (e) {
      if (mounted) {
        AppToast.error(context, 'Network error updating status: $e');
      }
    } finally {
      if (mounted) setState(() => _updatingStatus = false);
    }
  }

  Future<void> _showStatusUpdateDialog(int id, String currentStatus) async {
    final String currentCanonical = _orderRepository.canonicalStatus(currentStatus);
    final List<String> statuses = _orderRepository.getAllowedNextStatuses(currentCanonical);

    if (statuses.isEmpty) {
      if (!mounted) return;
      showDialog(
        context: context,
        builder: (ctx) => AlertDialog(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          title: const Row(
            children: [
              Icon(Icons.info_outline_rounded, color: Color(0xFF0284C7)),
              SizedBox(width: 8),
              Expanded(child: Text('Terminal Status')),
            ],
          ),
          content: Text(
            'This order is currently in "${_orderRepository.getStatusLabel(currentCanonical)}".\n\n'
            'It has reached a terminal state and cannot be transitioned to any other fulfillment stage.',
            style: const TextStyle(fontSize: 14, color: Color(0xFF334155)),
          ),
          actions: [
            ElevatedButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('OK'),
            ),
          ],
        ),
      );
      return;
    }

    String selected = statuses.first;

    final updated = await showDialog<String>(
      context: context,
      builder: (ctx) {
        String val = selected;
        return StatefulBuilder(
          builder: (context, setDlgState) => AlertDialog(
            insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
            actionsOverflowDirection: VerticalDirection.down,
            actionsOverflowButtonSpacing: 8,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            title: const Text('Update Order Status', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
            content: ConstrainedBox(
              constraints: BoxConstraints(
                maxWidth: 480,
                maxHeight: MediaQuery.of(context).size.height * 0.72,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Select target lifecycle stage:', style: TextStyle(fontSize: 13, color: Color(0xFF64748B))),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      initialValue: statuses.contains(val) ? val : statuses.first,
                      isExpanded: true,
                      decoration: InputDecoration(
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      ),
                      items: statuses
                          .map((s) => DropdownMenuItem(
                                value: s,
                                child: Text(
                                  _orderRepository.getStatusLabel(s),
                                  style: const TextStyle(fontWeight: FontWeight.w600),
                                  overflow: TextOverflow.ellipsis,
                                  maxLines: 1,
                                ),
                              ))
                          .toList(),
                      onChanged: (nv) {
                        if (nv != null) setDlgState(() => val = nv);
                      },
                    ),
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF0284C7),
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                ),
                onPressed: () => Navigator.pop(ctx, val),
                child: const Text('Apply Status'),
              ),
            ],
          ),
        );
      },
    );

    if (updated != null && updated.isNotEmpty && mounted) {
      await _performStatusUpdate(id, updated);
    }
  }

  Widget _buildHeaderCard() {
    final status = _order?['status']?.toString() ?? widget.status ?? 'Order Placement';
    final amount = _order?['amount'] != null
        ? '₹${_order!['amount']}'
        : (widget.amount ?? '₹0.00');
    final rawDate = _order?['raw']?['created_at'] ?? _order?['date'];
    final dateDisplay = _formatDateTime(rawDate).isNotEmpty
        ? _formatDateTime(rawDate)
        : (_order?['date']?.toString() ?? '');

    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: 48,
                  height: 48,
                  decoration: BoxDecoration(
                    color: const Color(0xFFE0F2FE),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: const Icon(
                    Icons.inventory_2_outlined,
                    color: Color(0xFF0284C7),
                    size: 26,
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        _order?['orderId']?.toString() ?? widget.orderId,
                        style: const TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w900,
                          color: Color(0xFF0F172A),
                        ),
                      ),
                      if (dateDisplay.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Row(
                          children: [
                            const Icon(Icons.access_time_rounded,
                                size: 14, color: Color(0xFF64748B)),
                            const SizedBox(width: 4),
                            Expanded(
                              child: Text(
                                dateDisplay,
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: Color(0xFF64748B),
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Flexible(
                  child: AppStatusBadge.order(status),
                ),
              ],
            ),
            const Divider(height: 28),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Grand Total',
                        style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        amount,
                        style: const TextStyle(
                          fontSize: 20,
                          fontWeight: FontWeight.w900,
                          color: BrandColors.redDark,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Flexible(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      const Text(
                        'Payment Status',
                        style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                      ),
                      const SizedBox(height: 2),
                      AppStatusBadge.payment(_order?['payment_status']?.toString() ?? _order?['payment']?.toString() ?? 'Pending'),
                    ],
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildStatusReasonAlertCard() {
    final status = (_order?['status'] ?? widget.status ?? '').toString().toLowerCase().trim();
    final isHold = status == 'on_hold' || status == 'hold';
    final isRejected = status == 'rejected';
    final isDelayed = _order?['is_delayed'] == true || (_order?['delay_reason'] ?? '').toString().trim().isNotEmpty;
    final customerMsg = (_order?['customer_status_message'] ?? '').toString().trim();
    final holdReason = (_order?['hold_reason'] ?? '').toString().trim();
    final holdCat = (_order?['hold_reason_category'] ?? '').toString().trim();
    final rejReason = (_order?['rejection_reason'] ?? '').toString().trim();
    final rejCat = (_order?['rejection_reason_category'] ?? '').toString().trim();
    final delayReason = (_order?['delay_reason'] ?? '').toString().trim();
    final expectedDispatch = (_order?['expected_dispatch_date'] ?? '').toString().trim();
    final revisedDate = (_order?['revised_delivery_date'] ?? '').toString().trim();

    if (!isHold && !isRejected && !isDelayed && customerMsg.isEmpty) {
      return const SizedBox.shrink();
    }

    if (isHold) {
      return Card(
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: const BorderSide(color: Color(0xFFFDE68A), width: 1.5),
        ),
        color: const Color(0xFFFFFBEB),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFDE68A),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const Icon(Icons.pause_circle_filled_rounded, color: Color(0xFFB45309), size: 22),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Order Temporarily On Hold',
                          style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: Color(0xFF92400E)),
                        ),
                        if (holdCat.isNotEmpty)
                          Text(
                            'Reason: ${holdCat.replaceAll('_', ' ')}',
                            style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 12, color: Color(0xFFB45309)),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                holdReason.isNotEmpty ? holdReason : (customerMsg.isNotEmpty ? customerMsg : 'Your order is currently undergoing processing. Our team will update you shortly.'),
                style: const TextStyle(fontSize: 13, color: Color(0xFF78350F), height: 1.4),
              ),
              if (expectedDispatch.isNotEmpty) ...[
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFEF3C7),
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.event_available_rounded, size: 14, color: Color(0xFFB45309)),
                      const SizedBox(width: 6),
                      Text(
                        'Estimated Dispatch: $expectedDispatch',
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12, color: Color(0xFF92400E)),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
      );
    }

    if (isRejected) {
      return Card(
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: const BorderSide(color: Color(0xFFFECACA), width: 1.5),
        ),
        color: const Color(0xFFFEF2F2),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEE2E2),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const Icon(Icons.cancel_rounded, color: Color(0xFFDC2626), size: 22),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Order Could Not Be Fulfilled',
                          style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: Color(0xFF991B1B)),
                        ),
                        if (rejCat.isNotEmpty)
                          Text(
                            'Reason: ${rejCat.replaceAll('_', ' ')}',
                            style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 12, color: Color(0xFFB91C1C)),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                rejReason.isNotEmpty ? rejReason : (customerMsg.isNotEmpty ? customerMsg : 'This order was rejected and cannot be fulfilled.'),
                style: const TextStyle(fontSize: 13, color: Color(0xFF7F1D1D), height: 1.4),
              ),
              const SizedBox(height: 8),
              const Text(
                'Note: If payment was already debited, your refund is handled automatically to your original payment method or wallet.',
                style: TextStyle(fontSize: 11, fontStyle: FontStyle.italic, color: Color(0xFF991B1B)),
              ),
            ],
          ),
        ),
      );
    }

    if (isDelayed) {
      return Card(
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: const BorderSide(color: Color(0xFFFED7AA), width: 1.5),
        ),
        color: const Color(0xFFFFF7ED),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFFEDD5),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const Icon(Icons.schedule_rounded, color: Color(0xFFEA580C), size: 22),
                  ),
                  const SizedBox(width: 12),
                  const Expanded(
                    child: Text(
                      'Delivery Schedule Update',
                      style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: Color(0xFF9A3412)),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                delayReason.isNotEmpty ? delayReason : customerMsg,
                style: const TextStyle(fontSize: 13, color: Color(0xFF7C2D12), height: 1.4),
              ),
              if (revisedDate.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text(
                  'Revised Delivery Date: $revisedDate',
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12, color: Color(0xFFC2410C)),
                ),
              ],
            ],
          ),
        ),
      );
    }

    return const SizedBox.shrink();
  }

  Widget _buildFulfillmentCard() {
    final dynamic rawFulfilling = _order?['fulfilling_entity'];
    final Map<String, dynamic>? fulfilling = rawFulfilling is Map
        ? Map<String, dynamic>.from(rawFulfilling)
        : (rawFulfilling is String && rawFulfilling.trim().isNotEmpty
            ? {'type': 'CENTRAL_COMPANY', 'name': rawFulfilling.trim()}
            : null);
    final orderSource = _order?['order_source']?.toString() ?? _order?['raw']?['order_source']?.toString() ?? '';
    final isWaterWallet = orderSource == 'WATER_WALLET' ||
        orderSource == 'WATER_WALLET_REDEMPTION' ||
        _order?['payment_mode'] == 'WALLET';
    final isFranchise = !isWaterWallet &&
        (_order?['order_source'] != 'DIRECT_COMPANY') &&
        (fulfilling?['type'] == 'FRANCHISE' ||
            (_order?['serving_franchise_name'] ?? '').toString().isNotEmpty);

    final franchiseCode = _order?['serving_franchise_code']?.toString() ??
        _order?['raw']?['serving_franchise_code']?.toString() ??
        fulfilling?['code']?.toString() ?? '';
    final title = isWaterWallet
        ? 'Shivnath Central Admin (Water Wallet)'
        : (isFranchise
            ? (fulfilling?['name'] ?? _order?['serving_franchise_name'] ?? _order?['franchise'] ?? 'Wholesale Franchise')
            : 'Shivnath Agency (Central Plant)');
    final subtitle = isWaterWallet
        ? 'Central Admin Direct Fulfillment — Paid via Water Wallet'
        : (isFranchise
            ? 'Authorized Handling & Delivery Franchise for Shivnath Agency'
            : 'Direct Company Fulfilled (Raipur Central Plant)');
    final phone = fulfilling?['phone']?.toString() ??
        _order?['serving_franchise_phone']?.toString() ??
        _order?['raw']?['serving_franchise_phone']?.toString() ?? '';
    final territory = fulfilling?['territory']?.toString() ?? _order?['raw']?['territory']?.toString() ?? '';
    final address = fulfilling?['address']?.toString() ?? '';

    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  isFranchise ? Icons.storefront_rounded : Icons.factory_rounded,
                  color: isFranchise ? const Color(0xFF7C3AED) : const Color(0xFF0284C7),
                  size: 22,
                ),
                const SizedBox(width: 8),
                const Expanded(
                  child: Text(
                    'Fulfillment Details',
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 15,
                      color: Color(0xFF0F172A),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: isFranchise ? const Color(0xFFF5F3FF) : const Color(0xFFF0F9FF),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(
                  color: isFranchise ? const Color(0xFFDDD6FE) : const Color(0xFFBAE6FD),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title.toString(),
                    style: TextStyle(
                      fontWeight: FontWeight.w900,
                      fontSize: 14,
                      color: isFranchise ? const Color(0xFF5B21B6) : const Color(0xFF0369A1),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    subtitle,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: isFranchise ? const Color(0xFF7C3AED) : const Color(0xFF0284C7),
                    ),
                  ),
                  if (isFranchise && franchiseCode.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        const Icon(Icons.badge_outlined, size: 14, color: Color(0xFF7C3AED)),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Text(
                            'Franchise Code: $franchiseCode',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: Color(0xFF5B21B6),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                  if (territory.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        const Icon(Icons.location_on_outlined, size: 14, color: Color(0xFF64748B)),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Text(
                            'Territory / Zone: $territory',
                            style: const TextStyle(fontSize: 12, color: Color(0xFF475569)),
                          ),
                        ),
                      ],
                    ),
                  ],
                  if (phone.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        const Icon(Icons.phone_outlined, size: 14, color: Color(0xFF64748B)),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Text(
                            'Contact: $phone',
                            style: const TextStyle(fontSize: 12, color: Color(0xFF475569)),
                          ),
                        ),
                      ],
                    ),
                  ],
                  if (address.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(Icons.business_outlined, size: 14, color: Color(0xFF64748B)),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Text(
                            address,
                            style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                          ),
                        ),
                      ],
                    ),
                  ],
                  const SizedBox(height: 8),
                  const Text(
                    'Legal Seller: Shivnath Agency',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: Color(0xFF64748B),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildDeliveryAddressCard() {
    final customerName = _order?['customer_name']?.toString() ??
        _order?['raw']?['customer_name']?.toString() ??
        'Valued Customer';
    final customerPhone = _order?['customer_phone']?.toString() ??
        _order?['raw']?['customer_phone']?.toString() ??
        '';
    final address = _order?['delivery_address']?.toString() ??
        _order?['raw']?['delivery_address']?.toString() ??
        '';
    final city = _order?['city']?.toString() ?? _order?['raw']?['city']?.toString() ?? '';

    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Row(
              children: [
                Icon(Icons.local_shipping_outlined, color: Color(0xFF0284C7), size: 22),
                SizedBox(width: 8),
                Text(
                  'Delivery Address',
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 15,
                    color: Color(0xFF0F172A),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Text(
              customerName,
              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: Color(0xFF1E293B)),
            ),
            if (customerPhone.isNotEmpty) ...[
              const SizedBox(height: 4),
              Row(
                children: [
                  const Icon(Icons.phone_rounded, size: 14, color: Color(0xFF64748B)),
                  const SizedBox(width: 6),
                  Text(
                    customerPhone,
                    style: const TextStyle(fontSize: 13, color: Color(0xFF475569)),
                  ),
                ],
              ),
            ],
            const SizedBox(height: 6),
            Text(
              address.isNotEmpty ? '$address, $city' : (city.isNotEmpty ? city : 'Standard Delivery Destination'),
              style: const TextStyle(fontSize: 13, color: Color(0xFF64748B), height: 1.4),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildItemsCard() {
    final rawItems = _order?['items_list'] ?? _order?['raw']?['items'] ?? [];
    final List<Map<String, dynamic>> items = rawItems is List
        ? rawItems.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
        : [];

    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'Products Ordered',
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 15,
                    color: Color(0xFF0F172A),
                  ),
                ),
                Text(
                  '${items.length} ${items.length == 1 ? 'item' : 'items'}',
                  style: const TextStyle(fontSize: 12, color: Color(0xFF64748B), fontWeight: FontWeight.w600),
                ),
              ],
            ),
            const SizedBox(height: 14),
            if (items.isEmpty)
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: const Color(0xFFF8FAFC),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.water_drop_outlined, color: Color(0xFF0284C7)),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        '${_order?['items'] ?? 1} Items (${_order?['franchise'] ?? 'Packaged Water'})',
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                    Text(
                      '₹${_order?['amount'] ?? '0.00'}',
                      style: const TextStyle(fontWeight: FontWeight.w800, color: Color(0xFF0284C7)),
                    ),
                  ],
                ),
              )
            else
              ...items.map((item) {
                final name = item['product_name'] ?? item['name'] ?? 'Packaged Water';
                final sku = item['sku'] ?? item['product_sku'] ?? '';
                final size = item['size'] ?? '';
                final qty = item['quantity'] ?? 1;
                final unitPrice = item['unit_price'] ?? item['price'] ?? 0;
                final totalPrice = item['total_price'] ??
                    ((double.tryParse(unitPrice.toString()) ?? 0) * (int.tryParse(qty.toString()) ?? 1));

                return Container(
                  margin: const EdgeInsets.only(bottom: 12),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF8FAFC),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFE2E8F0)),
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      ProductThumbnail.fromMap(
                        data: item,
                        width: 50,
                        height: 50,
                        fit: BoxFit.contain,
                        borderRadius: BorderRadius.circular(8),
                        padding: const EdgeInsets.all(4),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              name.toString(),
                              style: const TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: 14,
                                color: Color(0xFF0F172A),
                              ),
                            ),
                            if (sku.toString().isNotEmpty || size.toString().isNotEmpty) ...[
                              const SizedBox(height: 3),
                              Text(
                                '${sku.toString().isNotEmpty ? 'SKU: $sku • ' : ''}${size.toString().isNotEmpty ? 'Size: $size' : ''}',
                                style: const TextStyle(
                                  fontSize: 11,
                                  color: Color(0xFF64748B),
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ],
                            const SizedBox(height: 4),
                            Text(
                              '₹$unitPrice × $qty',
                              style: const TextStyle(
                                fontSize: 12,
                                color: Color(0xFF475569),
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Text(
                        '₹$totalPrice',
                        style: const TextStyle(
                          fontWeight: FontWeight.w900,
                          fontSize: 15,
                          color: Color(0xFF0284C7),
                        ),
                      ),
                    ],
                  ),
                );
              }),
          ],
        ),
      ),
    );
  }

  Widget _buildInvoiceCard() {
    final invNumber = _order?['invoice_number']?.toString() ??
        _order?['raw']?['invoice_number']?.toString() ??
        '';
    final invStatus = _order?['invoice_status']?.toString() ??
        _order?['raw']?['invoice_status']?.toString() ??
        'UNPAID';
    final invIdRaw = _order?['invoice_id'] ?? _order?['raw']?['invoice_id'];
    final int? invId = invIdRaw is int
        ? invIdRaw
        : int.tryParse(invIdRaw?.toString() ?? '');

    final hasInvoice = invNumber.isNotEmpty || invId != null;

    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.receipt_long_rounded, color: Color(0xFF0284C7), size: 22),
                const SizedBox(width: 8),
                const Text(
                  'Tax Invoice',
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 15,
                    color: Color(0xFF0F172A),
                  ),
                ),
                const Spacer(),
                if (hasInvoice)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: invStatus == 'PAID'
                          ? const Color(0xFFDCFCE7)
                          : const Color(0xFFFEF3C7),
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Text(
                      invStatus,
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        color: invStatus == 'PAID'
                            ? const Color(0xFF166534)
                            : const Color(0xFF92400E),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 12),
            if (hasInvoice) ...[
              Text(
                invNumber.isNotEmpty ? 'Invoice No: $invNumber' : 'Official Invoice Generated',
                style: const TextStyle(
                  fontWeight: FontWeight.w700,
                  fontSize: 14,
                  color: Color(0xFF1E293B),
                ),
              ),
              const SizedBox(height: 4),
              const Text(
                'Official GST compliant invoice issued by Shivnath Agency / Serving Franchise.',
                style: TextStyle(fontSize: 11, color: Color(0xFF64748B)),
              ),
              const SizedBox(height: 14),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF0284C7),
                      foregroundColor: Colors.white,
                      elevation: 0,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                    ),
                    icon: const Icon(Icons.picture_as_pdf_rounded, size: 16),
                    label: const Text('Download Invoice (PDF)', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                    onPressed: () {
                      if (invId != null) {
                        _downloadInvoicePdf(invId);
                      } else if (_resolvedDbId != null) {
                        _downloadOrderInvoicePdf(_resolvedDbId!);
                      } else {
                        AppToast.warning(context, 'Order ID resolving, please retry');
                      }
                    },
                  ),
                  OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      side: const BorderSide(color: Color(0xFF0284C7)),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                    ),
                    icon: const Icon(Icons.print_rounded, size: 16, color: Color(0xFF0284C7)),
                    label: const Text('Thermal Bill / Print', style: TextStyle(color: Color(0xFF0284C7), fontWeight: FontWeight.w700, fontSize: 13)),
                    onPressed: () => _printThermalInvoice(invId ?? 0),
                  ),
                  TextButton.icon(
                    style: TextButton.styleFrom(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                    ),
                    icon: const Icon(Icons.visibility_outlined, size: 16, color: Color(0xFF64748B)),
                    label: const Text('Tax Breakdown', style: TextStyle(color: Color(0xFF64748B), fontWeight: FontWeight.w600, fontSize: 13)),
                    onPressed: _showInvoiceModal,
                  ),
                ],
              ),
            ] else ...[
              const Text(
                'Commercial invoice and bill summary ready for this order.',
                style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
              ),
              const SizedBox(height: 12),
              if (_resolvedDbId != null)
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF0284C7),
                    foregroundColor: Colors.white,
                    elevation: 0,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  ),
                  icon: const Icon(Icons.picture_as_pdf_rounded, size: 16),
                  label: const Text('Download Bill / Invoice (PDF)', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                  onPressed: () => _downloadOrderInvoicePdf(_resolvedDbId!),
                ),
            ],
          ],
        ),
      ),
    );
  }

  Future<void> _downloadInvoicePdf(int invId) async {
    try {
      if (mounted) {
        AppToast.info(context, 'Downloading official PDF invoice...', title: 'Invoice');
      }
      final token = await SessionService().getAccessToken();
      final url = Uri.parse('${AppConstants.apiBaseUrl}/api/billing/invoices/$invId/download/');
      final res = await http.get(
        url,
        headers: {
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
      ).timeout(
        const Duration(seconds: 10),
        onTimeout: () => throw Exception('Invoice download request timed out after 10s'),
      );
      if (res.statusCode == 200 && res.bodyBytes.isNotEmpty) {
        final dir = await getTemporaryDirectory();
        final file = File('${dir.path}/Invoice_$invId.pdf');
        await file.writeAsBytes(res.bodyBytes, flush: true);
        try {
          await FileSaver.instance.saveFile(
            name: 'Invoice_$invId',
            bytes: res.bodyBytes,
            ext: 'pdf',
            mimeType: MimeType.pdf,
          );
        } catch (_) {}
        if (mounted) {
          AppToast.success(context, 'Invoice saved to Downloads & ready.', title: 'PDF Ready');
        }
        await OpenFilex.open(file.path);
      } else {
        if (mounted) {
          AppToast.error(context, 'Could not download invoice (Server returned ${res.statusCode}).');
        }
      }
    } catch (e) {
      if (mounted) {
        AppToast.error(context, 'Error downloading invoice: $e');
      }
    }
  }

  Future<void> _downloadOrderInvoicePdf(int orderId) async {
    try {
      if (mounted) {
        AppToast.info(context, 'Downloading order invoice PDF...', title: 'Invoice');
      }
      final token = await SessionService().getAccessToken();
      final url = Uri.parse('${AppConstants.apiBaseUrl}/api/billing/orders/$orderId/invoice/download/');
      final res = await http.get(
        url,
        headers: {
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
      ).timeout(
        const Duration(seconds: 10),
        onTimeout: () => throw Exception('Order invoice download request timed out after 10s'),
      );
      if (res.statusCode == 200 && res.bodyBytes.isNotEmpty) {
        final dir = await getTemporaryDirectory();
        final file = File('${dir.path}/Order_${orderId}_Invoice.pdf');
        await file.writeAsBytes(res.bodyBytes, flush: true);
        try {
          await FileSaver.instance.saveFile(
            name: 'Order_${orderId}_Invoice',
            bytes: res.bodyBytes,
            ext: 'pdf',
            mimeType: MimeType.pdf,
          );
        } catch (_) {}
        if (mounted) {
          AppToast.success(context, 'Invoice saved to Downloads & ready.', title: 'PDF Ready');
        }
        await OpenFilex.open(file.path);
      } else {
        if (mounted) {
          AppToast.error(context, 'Could not download invoice (Server returned ${res.statusCode}).');
        }
      }
    } catch (e) {
      if (mounted) {
        AppToast.error(context, 'Error downloading order invoice: $e');
      }
    }
  }

  void _printThermalInvoice(int invId) {
    ThermalBillPreviewModal.show(
      context,
      orderData: _order,
      invoiceId: invId > 0 ? invId : null,
    );
  }

  void _showInvoiceModal() {
    final invNumber = _order?['invoice_number']?.toString() ?? '';
    final double subtotal = double.tryParse(_order?['invoice_subtotal']?.toString() ?? _order?['amount']?.toString() ?? '0') ?? 0.0;
    final double tax = double.tryParse(_order?['invoice_tax']?.toString() ?? '0') ?? 0.0;
    final double grandTotal = double.tryParse(_order?['invoice_grand_total']?.toString() ?? _order?['amount']?.toString() ?? '0') ?? 0.0;
    final double deliveryCharges = double.tryParse(_order?['delivery_charges']?.toString() ?? '0') ?? 0.0;
    final double? deliveryDistance = double.tryParse(_order?['delivery_distance_km']?.toString() ?? '');
    final double discountAmount = double.tryParse(_order?['discount_amount']?.toString() ?? '0') ?? 0.0;
    final double pointsDiscount = double.tryParse(_order?['points_discount_amount']?.toString() ?? '0') ?? 0.0;
    final double walletDebited = double.tryParse(_order?['wallet_amount_debited']?.toString() ?? '0') ?? 0.0;
    final double amountPaid = double.tryParse(_order?['amount_paid']?.toString() ?? '0') ?? 0.0;
    final double remainingPayable = double.tryParse(_order?['remaining_payable_amount']?.toString() ?? '0') ?? 0.0;
    final double previousOutstanding = double.tryParse(_order?['previous_outstanding']?.toString() ?? '0') ?? 0.0;
    final customer = _order?['customer_name'] ?? 'Customer';
    final orderSourceDisplay = _order?['order_source_display']?.toString() ??
        (_order?['serving_franchise_name'] != null ? 'Franchise-Assisted: ${_order?['serving_franchise_name']}' : 'Direct Shivnath');
    final distanceLabel = (deliveryDistance != null && deliveryDistance > 0)
        ? ' (${deliveryDistance.toStringAsFixed(1)} km)'
        : '';
    final deliveryStr = deliveryCharges > 0
        ? '₹${deliveryCharges.toStringAsFixed(2)}$distanceLabel'
        : 'FREE';

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(Icons.receipt_rounded, color: Color(0xFF0284C7)),
                    const SizedBox(width: 8),
                    Text(
                      invNumber.isNotEmpty ? 'Invoice $invNumber' : 'Official Bill Summary',
                      style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16),
                    ),
                  ],
                ),
                const Divider(height: 24),
                _infoRow('Legal Seller', 'Shivnath Agency (Water Wala)'),
                _infoRow('Billed To', customer.toString()),
                _infoRow('Order Source', orderSourceDisplay),
                _infoRow('Items Subtotal', '₹${subtotal.toStringAsFixed(2)}'),
                if (tax > 0) _infoRow('Taxes (GST)', '₹${tax.toStringAsFixed(2)}'),
                _infoRow('Delivery Fee', deliveryStr),
                if (discountAmount > 0) _infoRow('Discount Applied', '-₹${discountAmount.toStringAsFixed(2)}'),
                if (pointsDiscount > 0) _infoRow('Points Redeemed', '-₹${pointsDiscount.toStringAsFixed(2)}'),
                if (walletDebited > 0) _infoRow('Wallet Debited', '-₹${walletDebited.toStringAsFixed(2)}'),
                if (previousOutstanding > 0)
                  InkWell(
                    onTap: () {
                      Navigator.pop(ctx);
                      CustomerOutstandingBreakdownModal.show(context);
                    },
                    borderRadius: BorderRadius.circular(6),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Row(
                            children: [
                              const Text('Previous Outstanding', style: TextStyle(fontSize: 13, color: Color(0xFFDC2626), fontWeight: FontWeight.bold)),
                              const SizedBox(width: 6),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFFEE2E2),
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: const Text('View Breakdown', style: TextStyle(fontSize: 9, fontWeight: FontWeight.bold, color: Color(0xFFDC2626))),
                              ),
                            ],
                          ),
                          Text('₹${previousOutstanding.toStringAsFixed(2)}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: Color(0xFFDC2626))),
                        ],
                      ),
                    ),
                  ),
                const Divider(height: 20),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('Invoice Grand Total', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 16)),
                    Text('₹${grandTotal.toStringAsFixed(2)}', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 18, color: BrandColors.redDark)),
                  ],
                ),
                if (amountPaid > 0) ...[
                  const SizedBox(height: 6),
                  _infoRow('Amount Paid', '₹${amountPaid.toStringAsFixed(2)}'),
                ],
                if (remainingPayable > 0) ...[
                  const SizedBox(height: 6),
                  _infoRow('Balance Payable', '₹${remainingPayable.toStringAsFixed(2)}'),
                ],
                const SizedBox(height: 20),
                Row(
                  children: [
                    Expanded(
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF0284C7),
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                        icon: const Icon(Icons.picture_as_pdf_rounded, size: 16),
                        label: const Text('Download PDF', style: TextStyle(fontWeight: FontWeight.w700)),
                        onPressed: () {
                          Navigator.pop(ctx);
                          final parsedInvId = int.tryParse(_order?['invoice_id']?.toString() ?? '');
                          if (parsedInvId != null) {
                            _downloadInvoicePdf(parsedInvId);
                          } else if (_resolvedDbId != null) {
                            _downloadOrderInvoicePdf(_resolvedDbId!);
                          }
                        },
                      ),
                    ),
                    const SizedBox(width: 10),
                    OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      ),
                      onPressed: () => Navigator.pop(ctx),
                      child: const Text('Close'),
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

  Widget _buildPriceSummaryCard() {
    final double subtotal = double.tryParse(_order?['invoice_subtotal']?.toString() ?? _order?['amount']?.toString() ?? '0') ?? 0.0;
    final double tax = double.tryParse(_order?['invoice_tax']?.toString() ?? '0') ?? 0.0;
    final double grandTotal = double.tryParse(_order?['invoice_grand_total']?.toString() ?? _order?['amount']?.toString() ?? '0') ?? 0.0;
    final double deliveryCharges = double.tryParse(_order?['delivery_charges']?.toString() ?? '0') ?? 0.0;
    final double? deliveryDistance = double.tryParse(_order?['delivery_distance_km']?.toString() ?? '');
    final double discountAmount = double.tryParse(_order?['discount_amount']?.toString() ?? '0') ?? 0.0;
    final double pointsDiscount = double.tryParse(_order?['points_discount_amount']?.toString() ?? '0') ?? 0.0;
    final double walletDebited = double.tryParse(_order?['wallet_amount_debited']?.toString() ?? '0') ?? 0.0;
    final double remainingPayable = double.tryParse(_order?['remaining_payable_amount']?.toString() ?? '0') ?? 0.0;
    final double amountPaid = double.tryParse(_order?['amount_paid']?.toString() ?? '0') ?? 0.0;
    final double previousOutstanding = double.tryParse(_order?['previous_outstanding']?.toString() ?? '0') ?? 0.0;

    final rawPm = _order?['payment_mode']?.toString() ?? '';
    final paymentMode = (rawPm.isNotEmpty && !rawPm.contains('Cash on Delivery'))
        ? rawPm
        : 'Online Payment (Razorpay)';

    final distanceLabel = (deliveryDistance != null && deliveryDistance > 0)
        ? ' (${deliveryDistance.toStringAsFixed(1)} km)'
        : '';
    final deliveryChargesStr = deliveryCharges > 0
        ? '₹${deliveryCharges.toStringAsFixed(2)}$distanceLabel'
        : 'FREE';

    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Bill Summary',
              style: TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 15,
                color: Color(0xFF0F172A),
              ),
            ),
            const SizedBox(height: 14),
            _priceRow('Item Subtotal', '₹${subtotal.toStringAsFixed(2)}'),
            if (tax > 0) _priceRow('GST (CGST + SGST)', '₹${tax.toStringAsFixed(2)}'),
            _priceRow(
              'Delivery Charges',
              deliveryChargesStr,
              isHighlight: deliveryCharges == 0,
            ),
            if (discountAmount > 0)
              _priceRow('Discount Applied', '-₹${discountAmount.toStringAsFixed(2)}', isHighlight: true),
            if (pointsDiscount > 0)
              _priceRow('Points Discount', '-₹${pointsDiscount.toStringAsFixed(2)}', isHighlight: true),
            if (walletDebited > 0)
              _priceRow('Water Wallet Redeemed', '-₹${walletDebited.toStringAsFixed(2)}', isHighlight: true),
            if (previousOutstanding > 0)
              InkWell(
                onTap: () => CustomerOutstandingBreakdownModal.show(context),
                borderRadius: BorderRadius.circular(6),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Row(
                        children: [
                          const Text('Previous Outstanding', style: TextStyle(fontSize: 13, color: Color(0xFFDC2626), fontWeight: FontWeight.bold)),
                          const SizedBox(width: 6),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFEE2E2),
                              borderRadius: BorderRadius.circular(4),
                              border: Border.all(color: const Color(0xFFFECACA)),
                            ),
                            child: const Text('View Breakdown', style: TextStyle(fontSize: 9, fontWeight: FontWeight.bold, color: Color(0xFFDC2626))),
                          ),
                        ],
                      ),
                      Text('₹${previousOutstanding.toStringAsFixed(2)}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: Color(0xFFDC2626))),
                    ],
                  ),
                ),
              ),
            const Divider(height: 20),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'Grand Total',
                  style: TextStyle(
                    fontWeight: FontWeight.w900,
                    fontSize: 16,
                    color: Color(0xFF0F172A),
                  ),
                ),
                Text(
                  '₹${grandTotal.toStringAsFixed(2)}',
                  style: const TextStyle(
                    fontWeight: FontWeight.w900,
                    fontSize: 18,
                    color: BrandColors.redDark,
                  ),
                ),
              ],
            ),
            if (amountPaid > 0) ...[
              const SizedBox(height: 8),
              _priceRow('Amount Paid', '₹${amountPaid.toStringAsFixed(2)}'),
            ],
            if (remainingPayable > 0) ...[
              const SizedBox(height: 6),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'Balance Payable',
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 14,
                      color: Color(0xFFDC2626),
                    ),
                  ),
                  Text(
                    '₹${remainingPayable.toStringAsFixed(2)}',
                    style: const TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 15,
                      color: Color(0xFFDC2626),
                    ),
                  ),
                ],
              ),
            ],
            const SizedBox(height: 10),
            Row(
              children: [
                const Icon(Icons.payment_rounded, size: 14, color: Color(0xFF64748B)),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    'Payment Mode: $paymentMode',
                    style: const TextStyle(fontSize: 12, color: Color(0xFF64748B), fontWeight: FontWeight.w500),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPaymentHelpAndContactCard() {
    final servingFranchiseName = _order?['serving_franchise_name']?.toString() ??
        _order?['franchise']?.toString() ?? '';
    final rawFranchisePhone = _order?['serving_franchise_phone']?.toString() ??
        _order?['franchise_phone']?.toString() ?? '';
    final hasFranchise = servingFranchiseName.isNotEmpty && !servingFranchiseName.toLowerCase().contains('direct');
    final franchisePhone = rawFranchisePhone.isNotEmpty ? rawFranchisePhone : 'Contact number not configured';
    final isFranchisePhoneConfigured = rawFranchisePhone.isNotEmpty && rawFranchisePhone != 'Contact number not configured';

    const adminName = 'Shivnath Agency Support (Water Wala)';
    final rawAdminPhone = _order?['admin_support_phone']?.toString() ??
        _order?['company_billing_profile']?['phone']?.toString();
    final adminPhone = (rawAdminPhone != null &&
            rawAdminPhone.trim().isNotEmpty &&
            rawAdminPhone != 'Contact number not configured' &&
            !rawAdminPhone.contains('98062'))
        ? rawAdminPhone.trim()
        : AppConstants.adminSupportPhone;

    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Row(
                  children: [
                    Icon(Icons.support_agent_rounded, color: Color(0xFF0284C7), size: 20),
                    SizedBox(width: 8),
                    Text(
                      'Payment Help & Contact',
                      style: TextStyle(
                        fontWeight: FontWeight.w800,
                        fontSize: 15,
                        color: Color(0xFF0F172A),
                      ),
                    ),
                  ],
                ),
                TextButton.icon(
                  style: TextButton.styleFrom(
                    visualDensity: VisualDensity.compact,
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  ),
                  icon: const Icon(Icons.receipt_long_rounded, size: 14, color: Color(0xFF0284C7)),
                  label: const Text(
                    'All Dues',
                    style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF0284C7)),
                  ),
                  onPressed: () => CustomerOutstandingBreakdownModal.show(context),
                ),
              ],
            ),
            const SizedBox(height: 4),
            const Text(
              'Official authorized contacts for order billing, payments, and settlements.',
              style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
            ),
            const SizedBox(height: 14),

            // Assigned Franchise
            if (hasFranchise) ...[
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: const Color(0xFFF8FAFC),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                ),
                child: Row(
                  children: [
                    const CircleAvatar(
                      radius: 17,
                      backgroundColor: Color(0xFFE0F2FE),
                      child: Icon(Icons.storefront_outlined, size: 17, color: Color(0xFF0284C7)),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            servingFranchiseName,
                            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: Color(0xFF0F172A)),
                            overflow: TextOverflow.ellipsis,
                          ),
                          const SizedBox(height: 2),
                          Text(
                            isFranchisePhoneConfigured ? franchisePhone : 'Contact number not configured',
                            style: TextStyle(
                              fontSize: 11,
                              color: isFranchisePhoneConfigured ? const Color(0xFF0284C7) : const Color(0xFF94A3B8),
                              fontWeight: isFranchisePhoneConfigured ? FontWeight.w600 : FontWeight.normal,
                            ),
                          ),
                        ],
                      ),
                    ),
                    if (isFranchisePhoneConfigured)
                      ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF10B981),
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                          visualDensity: VisualDensity.compact,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                        ),
                        icon: const Icon(Icons.phone_in_talk_rounded, size: 13),
                        label: const Text('Call Franchise', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
                        onPressed: () => ContactActionHelper.makePhoneCall(context, franchisePhone),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 10),
            ],

            // Admin Support
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFFF8FAFC),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFE2E8F0)),
              ),
              child: Row(
                children: [
                  const CircleAvatar(
                    radius: 17,
                    backgroundColor: Color(0xFFFEF3C7),
                    child: Icon(Icons.shield_outlined, size: 17, color: Color(0xFFD97706)),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          adminName,
                          style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: Color(0xFF0F172A)),
                          overflow: TextOverflow.ellipsis,
                        ),
                        const SizedBox(height: 2),
                        Text(
                          adminPhone,
                          style: const TextStyle(
                            fontSize: 11,
                            color: Color(0xFFD97706),
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                  ),
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF0284C7),
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                      visualDensity: VisualDensity.compact,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                    ),
                    icon: const Icon(Icons.phone_in_talk_rounded, size: 13),
                    label: const Text('Call Admin Support', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
                    onPressed: () => ContactActionHelper.makePhoneCall(context, adminPhone),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildCustomerCancellationCard() {
    if (_isAdminOrStaff) return const SizedBox.shrink();
    final rawStatus = (_order?['raw_status'] ?? _order?['status'] ?? '').toString().toLowerCase();
    if (rawStatus.contains('cancel') || rawStatus.contains('reject')) {
      final cancelReason = (_order?['cancellation_reason'] ?? '').toString().trim();
      if (cancelReason.isEmpty) return const SizedBox.shrink();
      return Card(
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: Color(0xFFFECACA)),
        ),
        color: const Color(0xFFFEF2F2),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              const Icon(Icons.info_outline_rounded, color: Color(0xFFDC2626), size: 20),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  'Cancellation Reason: $cancelReason',
                  style: const TextStyle(fontSize: 13, color: Color(0xFF991B1B), fontWeight: FontWeight.w600),
                ),
              ),
            ],
          ),
        ),
      );
    }

    final bool canCancel = _order?['can_cancel'] == true ||
        (!rawStatus.contains('dispatch') &&
            !rawStatus.contains('out_for_delivery') &&
            !rawStatus.contains('deliver'));

    if (!canCancel) {
      final lockedMsg = (_order?['cancellation_locked_reason'] ?? '').toString().trim();
      return Card(
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: Color(0xFFFDE68A)),
        ),
        color: const Color(0xFFFFFBEB),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              const Icon(Icons.local_shipping_outlined, color: Color(0xFFD97706), size: 20),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  lockedMsg.isNotEmpty
                      ? lockedMsg
                      : 'Your order has already been dispatched and can no longer be cancelled.',
                  style: const TextStyle(fontSize: 13, color: Color(0xFF92400E), fontWeight: FontWeight.w600),
                ),
              ),
            ],
          ),
        ),
      );
    }

    final dbId = _resolvedDbId;
    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: Color(0xFFFECACA)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            const Expanded(
              child: Text(
                'Need to cancel? Available before dispatch.',
                style: TextStyle(fontSize: 13, color: Color(0xFF475569), fontWeight: FontWeight.w500),
              ),
            ),
            const SizedBox(width: 12),
            OutlinedButton.icon(
              onPressed: (_updatingStatus || dbId == null)
                  ? null
                  : () async {
                      final result = await CancelOrderDialog.show(
                        context,
                        orderCode: _order?['orderId']?.toString() ?? 'Order',
                      );
                      if (result == null || !mounted) return;
                      setState(() => _updatingStatus = true);
                      final res = await OrderService().cancelOrder(
                        orderId: dbId,
                        reason: result.toString(),
                      );
                      if (!mounted) return;
                      setState(() => _updatingStatus = false);
                      if (res['success'] == true) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(res['message']?.toString() ?? 'Order cancelled.'),
                            backgroundColor: const Color(0xFF059669),
                          ),
                        );
                        _fetchLatestOrder();
                      } else {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(res['message']?.toString() ?? 'Could not cancel order.'),
                            backgroundColor: const Color(0xFFDC2626),
                          ),
                        );
                      }
                    },
              icon: const Icon(Icons.cancel_outlined, size: 18, color: Color(0xFFDC2626)),
              label: const Text('Cancel Order', style: TextStyle(color: Color(0xFFDC2626), fontWeight: FontWeight.w700)),
              style: OutlinedButton.styleFrom(
                side: const BorderSide(color: Color(0xFFFCA5A5)),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPaymentHistoryCard() {
    final rawTxns = _order?['payment_transactions'] ?? _order?['raw']?['payment_transactions'] ?? [];
    final rawPh = _order?['payment_status_history'] ?? _order?['raw']?['payment_status_history'] ?? [];
    final List<Map<String, dynamic>> txns = rawTxns is List
        ? rawTxns.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
        : [];
    final List<Map<String, dynamic>> ph = rawPh is List
        ? rawPh.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
        : [];

    final paidAmt = double.tryParse(_order?['amount_paid']?.toString() ?? '0') ?? 0.0;
    final remBal = double.tryParse(_order?['outstanding_balance']?.toString() ?? '0') ?? 0.0;
    final refundedAmt = double.tryParse(_order?['total_refunded']?.toString() ?? '0') ?? 0.0;

    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Payment & Refund History',
              style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: Color(0xFF0F172A)),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 10,
              runSpacing: 8,
              children: [
                Chip(
                  label: Text('Paid: ₹${paidAmt.toStringAsFixed(2)}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                  backgroundColor: const Color(0xFFECFDF5),
                ),
                Chip(
                  label: Text('Balance: ₹${remBal.toStringAsFixed(2)}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                  backgroundColor: const Color(0xFFFFFBEB),
                ),
                if (refundedAmt > 0)
                  Chip(
                    label: Text('Refunded: ₹${refundedAmt.toStringAsFixed(2)}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                    backgroundColor: const Color(0xFFFEF2F2),
                  ),
              ],
            ),
            if (txns.isNotEmpty) ...[
              const SizedBox(height: 12),
              const Text('Transactions', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: Color(0xFF334155))),
              const SizedBox(height: 6),
              ...txns.map((t) {
                final isRefund = (t['transaction_type'] ?? '') == 'REFUND';
                final amt = isRefund ? (t['refund_amount'] ?? 0) : (t['amount_paid'] ?? 0);
                return Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF8FAFC),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: const Color(0xFFE2E8F0)),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${t['transaction_number'] ?? ''} • ${t['payment_method'] ?? ''}',
                                style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12),
                              ),
                              if ((t['reference_number'] ?? '').toString().isNotEmpty)
                                Text('Ref: ${t['reference_number']}', style: const TextStyle(fontSize: 11, color: Color(0xFF64748B))),
                              if ((t['notes'] ?? '').toString().isNotEmpty)
                                Text(t['notes'].toString(), style: const TextStyle(fontSize: 11, color: Color(0xFF475569))),
                            ],
                          ),
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(
                              '${isRefund ? '-' : ''}₹${double.tryParse(amt.toString())?.toStringAsFixed(2) ?? amt}',
                              style: TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: 13,
                                color: isRefund ? const Color(0xFFDC2626) : const Color(0xFF059669),
                              ),
                            ),
                            Text(
                              (t['payment_status'] ?? '').toString(),
                              style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w600, color: Color(0xFF64748B)),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                );
              }),
            ],
            if (ph.isNotEmpty) ...[
              const SizedBox(height: 12),
              const Text('Payment Status Timeline', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: Color(0xFF334155))),
              const SizedBox(height: 6),
              ...ph.map((h) => Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: Text(
                      '• ${h['new_status']} — ₹${double.tryParse((h['amount'] ?? 0).toString())?.toStringAsFixed(2) ?? '0.00'} (${h['notes'] ?? ''})',
                      style: const TextStyle(fontSize: 12, color: Color(0xFF475569)),
                    ),
                  )),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildTimelineCard() {
    final rawHistory = _order?['status_history'] ?? _order?['raw']?['status_history'] ?? [];
    final List<Map<String, dynamic>> history = rawHistory is List
        ? rawHistory.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
        : [];

    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'Order Lifecycle Timeline',
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 15,
                    color: Color(0xFF0F172A),
                  ),
                ),
                Text(
                  '${history.length} stages',
                  style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                ),
              ],
            ),
            const SizedBox(height: 16),
            if (history.isEmpty) ...[
              _buildStaticTimelineFallback(),
            ] else ...[
              ...List.generate(history.length, (idx) {
                final h = history[idx];
                final title = h['display_title'] ?? h['new_status'] ?? 'Status Update';
                final notes = h['display_notes'] ?? h['notes'] ?? '';
                final role = h['performer_role'] ?? '';
                final timestamp = _formatDateTime(h['created_at']);
                final isLast = idx == history.length - 1;
                final isCancelled = (h['new_status'] ?? '').toString().toLowerCase().contains('cancel');

                return _TimelineRow(
                  title: title.toString(),
                  subtitle: notes.toString(),
                  timestamp: timestamp,
                  roleBadge: role.toString(),
                  isCancelled: isCancelled,
                  isLast: isLast,
                  isCompleted: true,
                );
              }),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildStaticTimelineFallback() {
    final currentStatus = (_order?['status'] ?? widget.status ?? 'order_placement').toString().toLowerCase();

    final isDelivered = currentStatus.contains('deliver');
    final isDispatched = isDelivered || currentStatus.contains('dispatch');
    final isPreparing = isDispatched || currentStatus.contains('prepar') || currentStatus.contains('invoice');
    final isApproved = isPreparing || currentStatus.contains('plant') || currentStatus.contains('approv');
    final isCancelled = currentStatus.contains('cancel');

    if (isCancelled) {
      return const Column(
        children: [
          _TimelineRow(
            title: 'Order Placed',
            subtitle: 'Initial order placed by client',
            isCompleted: true,
            isLast: false,
          ),
          _TimelineRow(
            title: 'Order Cancelled',
            subtitle: 'This order has been cancelled',
            isCompleted: true,
            isCancelled: true,
            isLast: true,
          ),
        ],
      );
    }

    return Column(
      children: [
        const _TimelineRow(
          title: 'Order Placed',
          subtitle: 'Order received and logged in system',
          isCompleted: true,
          isLast: false,
        ),
        _TimelineRow(
          title: 'Plant / Admin Approval',
          subtitle: 'Production & distribution confirmed',
          isCompleted: isApproved,
          isLast: false,
        ),
        _TimelineRow(
          title: 'Bottling & Packaging',
          subtitle: 'Goods staged at fulfillment hub',
          isCompleted: isPreparing,
          isLast: false,
        ),
        _TimelineRow(
          title: 'Dispatched for Delivery',
          subtitle: 'Dispatched on delivery vehicle',
          isCompleted: isDispatched,
          isLast: false,
        ),
        _TimelineRow(
          title: 'Delivered',
          subtitle: 'Delivered successfully to customer',
          isCompleted: isDelivered,
          isLast: true,
        ),
      ],
    );
  }

  Widget _priceRow(String label, String value, {bool isHighlight = false}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: const TextStyle(fontSize: 13, color: Color(0xFF64748B))),
          Text(
            value,
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: isHighlight ? const Color(0xFF10B981) : const Color(0xFF1E293B),
            ),
          ),
        ],
      ),
    );
  }

  Widget _infoRow(String label, String value) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: const TextStyle(fontSize: 13, color: Color(0xFF64748B))),
          Text(value, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }
}

class _TimelineRow extends StatelessWidget {
  final String title;
  final String subtitle;
  final String timestamp;
  final String roleBadge;
  final bool isCompleted;
  final bool isCancelled;
  final bool isLast;

  const _TimelineRow({
    required this.title,
    required this.subtitle,
    this.timestamp = '',
    this.roleBadge = '',
    this.isCompleted = true,
    this.isCancelled = false,
    this.isLast = false,
  });

  @override
  Widget build(BuildContext context) {
    final dotColor = isCancelled
        ? const Color(0xFFEF4444)
        : (isCompleted ? const Color(0xFF0284C7) : const Color(0xFFCBD5E1));

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Column(
          children: [
            CircleAvatar(
              radius: 12,
              backgroundColor: dotColor,
              child: Icon(
                isCancelled
                    ? Icons.close_rounded
                    : (isCompleted ? Icons.check_rounded : Icons.circle),
                size: 13,
                color: Colors.white,
              ),
            ),
            if (!isLast)
              Container(
                width: 2,
                height: 52,
                color: isCompleted ? const Color(0xFFBAE6FD) : const Color(0xFFE2E8F0),
              ),
          ],
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.only(top: 2, bottom: 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        title,
                        style: TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 13,
                          color: isCancelled
                              ? const Color(0xFFDC2626)
                              : (isCompleted ? const Color(0xFF0F172A) : const Color(0xFF94A3B8)),
                        ),
                      ),
                    ),
                    if (roleBadge.isNotEmpty) ...[
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF1F5F9),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: Text(
                          roleBadge,
                          style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: Color(0xFF475569)),
                        ),
                      ),
                    ],
                  ],
                ),
                if (subtitle.isNotEmpty) ...[
                  const SizedBox(height: 3),
                  Text(
                    subtitle,
                    style: const TextStyle(fontSize: 11, color: Color(0xFF64748B), height: 1.3),
                  ),
                ],
                if (timestamp.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    timestamp,
                    style: const TextStyle(fontSize: 10, color: Color(0xFF94A3B8), fontWeight: FontWeight.w500),
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}