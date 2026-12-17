import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../core/providers/auth_provider.dart';
import '../../../core/widgets/app_toast.dart';
import '../../../core/repositories/app_repositories.dart';
import '../../../core/widgets/app_components.dart';
import '../../../core/widgets/cancel_order_dialog.dart';
import '../../../core/widgets/thermal_bill_preview_modal.dart';

class AdminOrdersScreen extends StatefulWidget {
  final String? initialOrderCode;
  final String? initialFilter;

  const AdminOrdersScreen({
    super.key,
    this.initialOrderCode,
    this.initialFilter,
  });

  @override
  State<AdminOrdersScreen> createState() => _AdminOrdersScreenState();
}

class _AdminOrdersScreenState extends State<AdminOrdersScreen> {
  final OrderRepository _orderRepository = OrderRepository();
  late final TextEditingController _searchController;

  bool get _canEditOrders {
    try {
      final user = context.read<AuthProvider>().currentUser;
      if (user == null) return false;
      return user.hasPermission('orders', 'edit');
    } catch (_) {
      return true;
    }
  }

  List<Map<String, dynamic>> orders = [];

  Map<String, dynamic> stats = {
    'total_orders': 0,
    'approval_pending': 0,
    'in_dispatch': 0,
    'order_value': 0,
  };

  bool isLoading = true;
  bool hasError = false;
  String errorMessage = '';
  String search = '';
  String filter = 'All';

  @override
  void initState() {
    super.initState();
    if (widget.initialOrderCode != null && widget.initialOrderCode!.isNotEmpty) {
      search = widget.initialOrderCode!.trim();
    }
    _searchController = TextEditingController(text: search);
    if (widget.initialFilter != null && widget.initialFilter!.isNotEmpty) {
      filter = widget.initialFilter!;
    }
    _loadData();
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _loadData() async {
    if (mounted) {
      setState(() {
        isLoading = true;
      });
    }

    final ordersResult = await _orderRepository.getOrders();
    final statsResult = await _orderRepository.getStats();

    if (!mounted) return;

    if (ordersResult['success'] == true) {
      hasError = false;
      errorMessage = '';
      final dynamic rawData = ordersResult['data'];
      final List<dynamic> items = rawData is Map
          ? (rawData['orders'] as List? ?? rawData['results'] as List? ?? rawData['data'] as List? ?? [])
          : (rawData is List ? rawData : []);

      orders = items
          .map(
            (item) => _orderRepository.mapOrder(Map<String, dynamic>.from(item)),
          )
          .toList();
    } else {
      hasError = true;
      errorMessage = ordersResult['message'] ?? 'Unable to connect to backend server. Please verify network or start backend.';
      AppToast.error(
        context,
        errorMessage,
        title: 'Unable to Load Orders',
      );
    }

    if (statsResult['success'] == true) {
      stats = Map<String, dynamic>.from(statsResult['data']['stats']);
    }

    setState(() {
      isLoading = false;
    });

    // If an initial order code was requested, automatically pop up its detail view!
    if (widget.initialOrderCode != null && widget.initialOrderCode!.trim().isNotEmpty) {
      final rawTarget = widget.initialOrderCode!.trim();
      final cleanTarget = rawTarget.replaceAll('#', '').toLowerCase().trim();
      final targetDigits = cleanTarget.replaceAll(RegExp(r'[^0-9]'), '');

      final match = orders.firstWhere(
        (o) {
          final ordIdStr = (o['orderId'] ?? '').toString().replaceAll('#', '').toLowerCase().trim();
          final dbIdStr = (o['id'] ?? '').toString().trim();
          if (ordIdStr.isNotEmpty && ordIdStr == cleanTarget) return true;
          if (dbIdStr.isNotEmpty && (cleanTarget == dbIdStr || (targetDigits.isNotEmpty && targetDigits == dbIdStr))) return true;
          if (ordIdStr.isNotEmpty && (ordIdStr.contains(cleanTarget) || (cleanTarget.length > 3 && cleanTarget.contains(ordIdStr)))) return true;
          return false;
        },
        orElse: () => {},
      );
      if (match.isNotEmpty && mounted) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) {
            _viewOrderDetails(match);
          }
        });
      } else if (mounted) {
        // Order not in current local list: fetch directly from backend and show Retry on failure!
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) {
            _fetchAndOpenSpecificOrder(cleanTarget, targetDigits);
          }
        });
      }
    }
  }

  Future<void> _fetchAndOpenSpecificOrder(String cleanTarget, String targetDigits) async {
    final parsedId = int.tryParse(targetDigits) ?? 0;
    Map<String, dynamic>? foundOrder;

    if (parsedId > 0) {
      try {
        final res = await _orderRepository.getOrder(parsedId);
        if (res['success'] == true && res['data'] is Map) {
          final raw = res['data']['order'] ?? res['data'];
          if (raw is Map) {
            foundOrder = _orderRepository.mapOrder(Map<String, dynamic>.from(raw));
          }
        }
      } catch (_) {}
    }

    if (foundOrder == null) {
      try {
        final searchRes = await _orderRepository.getOrders(search: cleanTarget);
        if (searchRes['success'] == true && searchRes['data'] != null) {
          final List list = searchRes['data']['orders'] ?? (searchRes['data'] is List ? searchRes['data'] : []);
          for (final item in list) {
            if (item is Map) {
              final mapped = _orderRepository.mapOrder(Map<String, dynamic>.from(item));
              final ordIdStr = (mapped['orderId'] ?? '').toString().replaceAll('#', '').toLowerCase().trim();
              final dbIdStr = (mapped['id'] ?? '').toString().trim();
              if (ordIdStr == cleanTarget || dbIdStr == cleanTarget || dbIdStr == targetDigits) {
                foundOrder = mapped;
                break;
              }
            }
          }
        }
      } catch (_) {}
    }

    if (!mounted) return;

    if (foundOrder != null) {
      setState(() {
        if (!orders.any((o) => o['id'] == foundOrder!['id'])) {
          orders.insert(0, foundOrder!);
        }
      });
      _viewOrderDetails(foundOrder);
    } else {
      showDialog(
        context: context,
        builder: (ctx) => AlertDialog(
          actionsOverflowDirection: VerticalDirection.down,
          actionsOverflowButtonSpacing: 8,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          title: const Row(
            children: [
              Icon(Icons.error_outline_rounded, color: Color(0xFFDC2626)),
              SizedBox(width: 10),
              Text('Order Not Found', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
            ],
          ),
          content: Text(
            'Unable to load order #$cleanTarget from the backend. The order may have been completed, cancelled, or the server returned an error.',
            style: const TextStyle(fontSize: 13, color: Color(0xFF475569)),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('View All Orders'),
            ),
            ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFF0284C7),
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
              ),
              icon: const Icon(Icons.refresh_rounded, size: 16),
              label: const Text('Retry'),
              onPressed: () {
                Navigator.pop(ctx);
                _fetchAndOpenSpecificOrder(cleanTarget, targetDigits);
              },
            ),
          ],
        ),
      );
    }
  }

  List<Map<String, dynamic>> get filtered {
    final q = search.replaceAll('#', '').toLowerCase().trim();

    return orders.where((order) {
      final ordId = order['orderId'].toString().replaceAll('#', '').toLowerCase();
      final dbId = (order['id'] ?? '').toString().toLowerCase();
      final cust = (order['customer_name'] ?? '').toString().toLowerCase();
      final fran = (order['franchise'] ?? '').toString().toLowerCase();
      final city = (order['city'] ?? '').toString().toLowerCase();

      final matches =
          q.isEmpty ||
          ordId.contains(q) ||
          dbId == q ||
          cust.contains(q) ||
          fran.contains(q) ||
          city.contains(q);

      final bool statusMatch;
      final ordStatus = (order['status'] ?? '').toString().toLowerCase().trim();
      final rawStatus = (order['raw_status'] ?? '').toString().toLowerCase().trim();
      final filt = filter.toLowerCase().trim();

      if (filt == 'all') {
        statusMatch = true;
      } else if (filt == 'water wallet orders') {
        statusMatch = order['order_source'] == 'WATER_WALLET' ||
            order['order_source'] == 'WATER_WALLET_REDEMPTION' ||
            order['payment_mode'] == 'WALLET';
      } else if (filt == 'pending' || filt.contains('pending')) {
        statusMatch = (rawStatus == 'order_placement' ||
                rawStatus == 'plant_approval' ||
                rawStatus == 'pending' ||
                rawStatus == 'created' ||
                ordStatus.contains('placement') ||
                ordStatus.contains('approval')) &&
            rawStatus != 'delivered' &&
            rawStatus != 'cancelled' &&
            !ordStatus.contains('delivered') &&
            !ordStatus.contains('cancelled');
      } else if (filt.contains('dispatch')) {
        statusMatch = rawStatus == 'dispatch' || ordStatus.contains('dispatch');
      } else if (filt.contains('deliver')) {
        statusMatch = rawStatus == 'delivered' || ordStatus.contains('deliver');
      } else if (filt.contains('cancel')) {
        statusMatch = rawStatus == 'cancelled' || ordStatus.contains('cancel');
      } else if (filt.contains('hold')) {
        statusMatch = rawStatus == 'on_hold' || ordStatus.contains('hold');
      } else if (filt.contains('reject')) {
        statusMatch = rawStatus == 'rejected' || ordStatus.contains('reject');
      } else if (filt.contains('prepar')) {
        statusMatch = rawStatus == 'preparing' || ordStatus.contains('prepar');
      } else if (filt.contains('invoice')) {
        statusMatch = rawStatus == 'invoice_generated' || ordStatus.contains('invoice');
      } else if (filt.contains('payment')) {
        statusMatch = rawStatus == 'payment_collection' || ordStatus.contains('payment');
      } else {
        statusMatch = ordStatus == filt || rawStatus == filt;
      }

      return matches && statusMatch;
    }).toList();
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (_, constraints) {
        final desktop = constraints.maxWidth >= 900;

        return Container(
          color: const Color(0xFFF5F7FB),
          width: double.infinity,
          height: double.infinity,
          child: SingleChildScrollView(
            padding: EdgeInsets.all(desktop ? 28 : 16),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 1350),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Orders',
                      style: TextStyle(
                        fontSize: 28,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 5),
                    const Text(
                      'Manage franchise orders, approval and dispatch',
                      style: TextStyle(color: Color(0xFF64748B)),
                    ),
                    const SizedBox(height: 22),
                    _stats(desktop),
                    const SizedBox(height: 20),
                    _toolbar(desktop),
                    const SizedBox(height: 14),
                    if (isLoading)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 60),
                        child: Center(child: CircularProgressIndicator()),
                      )
                    else
                      desktop ? _desktop() : _mobile(),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _stats(bool desktop) {
    final orderValue = (stats['order_value'] as num?) ?? 0;

    final data = [
      [
        'Total Orders',
        '${stats['total_orders'] ?? orders.length}',
        Icons.shopping_bag_outlined,
      ],
      [
        'Approval Pending',
        '${stats['approval_pending'] ?? 0}',
        Icons.schedule_outlined,
      ],
      [
        'In Dispatch',
        '${stats['in_dispatch'] ?? 0}',
        Icons.local_shipping_outlined,
      ],
      [
        'Order Value',
        '₹${orderValue.toStringAsFixed(0)}',
        Icons.currency_rupee,
      ],
    ];

    if (!desktop) {
      return GridView.builder(
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        itemCount: 4,
        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
          crossAxisCount: 2,
          crossAxisSpacing: 10,
          mainAxisSpacing: 10,
          childAspectRatio: 1.25,
        ),
        itemBuilder: (_, i) => _OrderStat(
          title: data[i][0] as String,
          value: data[i][1] as String,
          icon: data[i][2] as IconData,
        ),
      );
    }

    return Row(
      children: List.generate(4, (i) {
        return Expanded(
          child: Padding(
            padding: EdgeInsets.only(right: i == 3 ? 0 : 14),
            child: _OrderStat(
              title: data[i][0] as String,
              value: data[i][1] as String,
              icon: data[i][2] as IconData,
            ),
          ),
        );
      }),
    );
  }

  Widget _toolbar(bool desktop) {
    return Container(
      padding: const EdgeInsets.all(15),
      decoration: _orderCard(),
      child: desktop
          ? Row(
              children: [
                Expanded(child: _search()),
                const SizedBox(width: 14),
                SizedBox(width: 220, child: _filter()),
              ],
            )
          : Column(
              children: [_search(), const SizedBox(height: 10), _filter()],
            ),
    );
  }

  Widget _search() {
    return TextField(
      controller: _searchController,
      onChanged: (v) => setState(() => search = v),
      decoration: InputDecoration(
        hintText: 'Search order, franchise or city...',
        prefixIcon: const Icon(Icons.search),
        suffixIcon: search.isNotEmpty
            ? IconButton(
                icon: const Icon(Icons.clear, size: 18),
                onPressed: () {
                  _searchController.clear();
                  setState(() => search = '');
                },
              )
            : null,
      ),
    );
  }

  Widget _filter() {
    const filterOptions = [
      'All',
      'Pending',
      'Water Wallet Orders',
      'Order Placement',
      'Plant Approval',
      'Preparing',
      'Invoice Generated',
      'Dispatch / In Transit',
      'On Hold',
      'Delivered',
      'Payment Collection',
      'Rejected',
      'Cancelled',
    ];
    final activeFilter = filterOptions.contains(filter) ? filter : 'All';

    return DropdownButtonFormField<String>(
      initialValue: activeFilter,
      isExpanded: true,
      decoration: const InputDecoration(labelText: 'Order Status'),
      items: filterOptions
          .map((e) => DropdownMenuItem(
                value: e,
                child: Text(e, overflow: TextOverflow.ellipsis, maxLines: 1),
              ))
          .toList(),
      onChanged: (value) {
        if (value != null) setState(() => filter = value);
      },
    );
  }

  Widget _errorView() {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 36),
      margin: const EdgeInsets.symmetric(vertical: 12),
      decoration: BoxDecoration(
        color: const Color(0xFFFEF2F2),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFFECACA)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.cloud_off_rounded, color: Color(0xFFDC2626), size: 48),
          const SizedBox(height: 12),
          const Text(
            'Unable to Load Orders',
            style: TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w800,
              color: Color(0xFF991B1B),
            ),
          ),
          const SizedBox(height: 6),
          Text(
            errorMessage.isNotEmpty ? errorMessage : 'The server connection timed out or is unavailable.',
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 13, color: Color(0xFF7F1D1D)),
          ),
          const SizedBox(height: 18),
          ElevatedButton.icon(
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFFDC2626),
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 12),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
            ),
            icon: const Icon(Icons.refresh_rounded, size: 18),
            label: const Text('Retry Connection', style: TextStyle(fontWeight: FontWeight.w700)),
            onPressed: _loadData,
          ),
        ],
      ),
    );
  }

  Widget _desktop() {
    if (hasError) {
      return _errorView();
    }

    return Container(
      decoration: _orderCard(),
      child: Column(
        children: [
          _tableRow(null, true),
          if (filtered.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 50),
              child: Text(
                'No orders found matching the selected filter.',
                style: TextStyle(color: Color(0xFF64748B)),
              ),
            )
          else
            ...filtered.map((order) => _tableRow(order, false)),
        ],
      ),
    );
  }

  Widget _tableRow(Map<String, dynamic>? order, bool header) {
    if (!header && order == null) return const SizedBox.shrink();
    final Map<String, dynamic> o = order ?? const <String, dynamic>{};

    final isWalletOrder = !header && (o['order_source'] == 'WATER_WALLET' ||
        o['order_source'] == 'WATER_WALLET_REDEMPTION' ||
        o['payment_mode'] == 'WALLET');

    final custName = (o['customer_name'] ?? '').toString().trim();
    final cells = header
        ? ['ORDER', 'CUSTOMER', 'FULFILLED BY', 'DATE', 'ITEMS', 'AMOUNT', 'STATUS', 'PAYMENT']
        : [
            isWalletOrder ? "${o['orderId']}\n[WALLET]" : o['orderId'],
            custName.isNotEmpty ? custName : 'Customer',
            '${o['franchise']}\n${o['city']}',
            o['date'],
            '${o['items']} Items',
            '₹${o['amount']}',
            o['status'],
            o['payment'],
          ];

    final row = Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
      decoration: BoxDecoration(
        color: header ? const Color(0xFFF8FAFC) : Colors.white,
        border: const Border(bottom: BorderSide(color: Color(0xFFE5E7EB))),
      ),
      child: Row(
        children: List.generate(cells.length, (i) {
          if (!header && i == 6) {
            return Expanded(
              flex: 2,
              child: InkWell(
                onTap: _canEditOrders ? () => _changeStatus(order!) : null,
                child: _statusBadge(cells[i].toString()),
              ),
            );
          }

          return Expanded(
            flex: i == 1 || i == 2 || i == 6 ? 2 : 1,
            child: Text(
              cells[i].toString(),
              style: TextStyle(
                fontSize: header ? 9 : 11,
                fontWeight: header ? FontWeight.w700 : FontWeight.w500,
                color: header
                    ? const Color(0xFF64748B)
                    : const Color(0xFF1E293B),
              ),
            ),
          );
        }),
      ),
    );

    if (!header && order != null) {
      return Material(
        color: Colors.transparent,
        child: InkWell(onTap: () => _viewOrderDetails(order), child: row),
      );
    }
    return row;
  }

  Widget _mobile() {
    if (hasError) {
      return _errorView();
    }

    if (filtered.isEmpty) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.all(35),
        alignment: Alignment.center,
        child: const Text(
          'No orders found matching the selected filter.',
          style: TextStyle(color: Color(0xFF64748B)),
        ),
      );
    }

    return Column(
      children: filtered.map((order) {
        final isPaid = order['payment_collected'] == true ||
            order['payment_status']?.toString().toLowerCase() == 'paid';
        final isPending = order['is_pending_verification'] == true;
        final canCollect = !isPaid;

        return Container(
          width: double.infinity,
          margin: const EdgeInsets.only(bottom: 12),
          decoration: _orderCard(),
          child: Material(
            color: Colors.transparent,
            child: InkWell(
              borderRadius: BorderRadius.circular(14),
              onTap: () => _viewOrderDetails(order),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Wrap(
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Text(
                                order['orderId'],
                                style: const TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                              if (order['order_source'] == 'WATER_WALLET' ||
                                  order['order_source'] == 'WATER_WALLET_REDEMPTION' ||
                                  order['payment_mode'] == 'WALLET') ...[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFFE0F2FE),
                                    borderRadius: BorderRadius.circular(4),
                                    border: Border.all(color: const Color(0xFFBAE6FD)),
                                  ),
                                  child: const Text(
                                    'WATER WALLET',
                                    style: TextStyle(
                                      fontSize: 9,
                                      fontWeight: FontWeight.w800,
                                      color: Color(0xFF0369A1),
                                    ),
                                  ),
                                ),
                              ],
                              if (order['is_custom_order'] == true) ...[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFFEEF2FF),
                                    borderRadius: BorderRadius.circular(4),
                                    border: Border.all(color: const Color(0xFFC7D2FE)),
                                  ),
                                  child: Text(
                                    order['custom_peti_quantity'] != null && (order['custom_peti_quantity'] as num) > 0
                                        ? 'CUSTOM • ${order['custom_peti_quantity']} Peti'
                                        : 'CUSTOM',
                                    style: const TextStyle(
                                      fontSize: 9,
                                      fontWeight: FontWeight.w800,
                                      color: Color(0xFF4338CA),
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                        _statusBadge(order['status']),
                      ],
                    ),
                    const SizedBox(height: 12),
                    if ((order['customer_name'] ?? '').toString().isNotEmpty)
                      _info('Customer', order['customer_name']),
                    _info('Franchise', order['franchise']),
                    _info('City', order['city']),
                    _info('Date', order['date']),
                    _info('Items', '${order['items']}'),
                    _info('Amount', '₹${order['amount']}'),
                    if ((order['previous_outstanding'] ?? 0) > 0) ...[
                      _info('Prev. Outstanding', '₹${order['previous_outstanding']}'),
                      _info('Total Exposure', '₹${order['total_exposure']}'),
                    ],
                    _info(
                      'Payment',
                      isPaid
                          ? 'Paid (Verified)'
                          : (isPending ? 'Pending Verification' : order['payment']),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton(
                            onPressed: () => _viewOrderDetails(order),
                            child: const Text('View Items', maxLines: 1, overflow: TextOverflow.ellipsis),
                          ),
                        ),
                        const SizedBox(width: 8),
                        IconButton(
                          style: IconButton.styleFrom(
                            backgroundColor: const Color(0xFFF0F9FF),
                            foregroundColor: const Color(0xFF0284C7),
                            side: const BorderSide(color: Color(0xFFBAE6FD)),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                          ),
                          tooltip: 'Invoice PDF',
                          onPressed: () => ThermalBillPreviewModal.show(context, orderData: order),
                          icon: const Icon(Icons.receipt_rounded, size: 18),
                        ),
                        if (canCollect) ...[
                          const SizedBox(width: 8),
                          Expanded(
                            child: OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(
                                foregroundColor: isPending ? Colors.orange.shade800 : const Color(0xFF0D9488),
                                side: BorderSide(
                                  color: isPending ? Colors.orange.shade400 : const Color(0xFF0D9488),
                                ),
                                padding: const EdgeInsets.symmetric(horizontal: 4),
                              ),
                              onPressed: () => _collectPaymentAdmin(order),
                              icon: Icon(
                                isPending ? Icons.pending_actions_rounded : Icons.payments_outlined,
                                size: 16,
                              ),
                              label: Text(
                                isPending ? 'Verify' : 'Payment',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ),
                        ],
                        if (_canEditOrders) ...[
                          const SizedBox(width: 8),
                          Expanded(
                            child: ElevatedButton(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF0284C7),
                                foregroundColor: Colors.white,
                              ),
                              onPressed: () => _changeStatus(order),
                              child: const Text('Status', maxLines: 1, overflow: TextOverflow.ellipsis),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      }).toList(),
    );
  }

  Widget _statusBadge(String status) {
    return AppStatusBadge.order(status, fontSize: 10);
  }

  Widget _info(String label, dynamic value) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 7),
      child: Row(
        children: [
          SizedBox(
            width: 100,
            child: Text(
              label,
              style: const TextStyle(color: Color(0xFF64748B)),
            ),
          ),
          Expanded(
            child: Text(
              value.toString(),
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _viewOrderDetails(Map<String, dynamic> order) async {
    final bool isPaid = order['payment_collected'] == true ||
        order['payment_status']?.toString().toLowerCase() == 'paid';
    final bool isPending = order['is_pending_verification'] == true;
    final rawItems = order['items_list'];
    final List<Map<String, dynamic>> itemsList = rawItems is List
        ? List<Map<String, dynamic>>.from(rawItems)
        : [];

    await showDialog(
      context: context,
      builder: (dialogContext) => Dialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 580, maxHeight: 720),
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(
                      Icons.receipt_long_rounded,
                      color: Color(0xFF0284C7),
                      size: 24,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Order ${order['orderId']}',
                        style: const TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 18,
                        ),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    if (order['is_custom_order'] == true) ...[
                      Container(
                        margin: const EdgeInsets.only(right: 6),
                        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                        decoration: BoxDecoration(
                          color: const Color(0xFFEEF2FF),
                          borderRadius: BorderRadius.circular(6),
                          border: Border.all(color: const Color(0xFFC7D2FE)),
                        ),
                        child: Text(
                          order['custom_peti_quantity'] != null && (order['custom_peti_quantity'] as num) > 0
                              ? 'CUSTOM • ${order['custom_peti_quantity']} Peti'
                              : 'CUSTOM',
                          style: const TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            color: Color(0xFF4338CA),
                          ),
                        ),
                      ),
                    ],
                    _statusBadge(order['status'].toString()),
                  ],
                ),
                const SizedBox(height: 14),
                const Divider(),
                Expanded(
                  child: SingleChildScrollView(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        // On Hold Banner
                        if ((order['status'] ?? '').toString().toLowerCase() == 'on_hold') ...[
                          Container(
                            margin: const EdgeInsets.only(bottom: 12),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFFFBEB),
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(color: const Color(0xFFFCD34D), width: 1.5),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    const Icon(Icons.pause_circle_filled_rounded, color: Color(0xFFB45309), size: 20),
                                    const SizedBox(width: 8),
                                    const Expanded(
                                      child: Text(
                                        'Order is ON HOLD',
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(color: Color(0xFF92400E), fontWeight: FontWeight.bold, fontSize: 13),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    OutlinedButton.icon(
                                      style: OutlinedButton.styleFrom(
                                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                        visualDensity: VisualDensity.compact,
                                        foregroundColor: const Color(0xFF15803D),
                                        side: const BorderSide(color: Color(0xFF22C55E)),
                                      ),
                                      onPressed: () {
                                        Navigator.pop(dialogContext);
                                        _resumeOrder(order);
                                      },
                                      icon: const Icon(Icons.play_circle_fill_rounded, size: 16),
                                      label: const Text('Resume', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Text('Reason Category: ${order['hold_reason_category'] ?? 'N/A'}', style: const TextStyle(fontSize: 12, color: Color(0xFF78350F), fontWeight: FontWeight.w600)),
                                if ((order['hold_reason'] ?? '').toString().isNotEmpty)
                                  Text('Details: ${order['hold_reason']}', style: const TextStyle(fontSize: 11.5, color: Color(0xFF92400E))),
                              ],
                            ),
                          ),
                        ],
                        // Rejected Banner
                        if ((order['status'] ?? '').toString().toLowerCase() == 'rejected') ...[
                          Container(
                            margin: const EdgeInsets.only(bottom: 12),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFEF2F2),
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(color: const Color(0xFFFCA5A5), width: 1.5),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Row(
                                  children: [
                                    Icon(Icons.cancel_rounded, color: Color(0xFFDC2626), size: 20),
                                    SizedBox(width: 8),
                                    Text('Order is REJECTED', style: TextStyle(color: Color(0xFF991B1B), fontWeight: FontWeight.bold, fontSize: 13)),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Text('Reason Category: ${order['rejection_reason_category'] ?? 'N/A'}', style: const TextStyle(fontSize: 12, color: Color(0xFF991B1B), fontWeight: FontWeight.w600)),
                                if ((order['rejection_reason'] ?? '').toString().isNotEmpty)
                                  Text('Details: ${order['rejection_reason']}', style: const TextStyle(fontSize: 11.5, color: Color(0xFF7F1D1D))),
                              ],
                            ),
                          ),
                        ],
                        // Manufacturing Needed Banner
                        if (order['needs_manufacturing'] == true &&
                            (order['status'] ?? '').toString().toLowerCase() != 'rejected' &&
                            (order['status'] ?? '').toString().toLowerCase() != 'cancelled' &&
                            (order['status'] ?? '').toString().toLowerCase() != 'delivered') ...[
                          Container(
                            margin: const EdgeInsets.only(bottom: 12),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: const Color(0xFFEEF2FF),
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(color: const Color(0xFFC7D2FE), width: 1.5),
                            ),
                            child: Row(
                              children: [
                                const Icon(Icons.factory_rounded, color: Color(0xFF4F46E5), size: 20),
                                const SizedBox(width: 8),
                                const Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text('Insufficient Stock — Manufacturing Required', style: TextStyle(color: Color(0xFF312E81), fontWeight: FontWeight.bold, fontSize: 12)),
                                      Text('Initiate a plant batch to produce and allocate required stock.', style: TextStyle(color: Color(0xFF4338CA), fontSize: 11)),
                                    ],
                                  ),
                                ),
                                ElevatedButton(
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: const Color(0xFF4F46E5),
                                    foregroundColor: Colors.white,
                                    visualDensity: VisualDensity.compact,
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                  ),
                                  onPressed: () {
                                    Navigator.pop(dialogContext);
                                    _showManufactureDialog(order);
                                  },
                                  child: const Text('Manufacture', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold)),
                                ),
                              ],
                            ),
                          ),
                        ],
                        _info('Date', order['date']),
                        if ((order['customer_name'] ?? '')
                            .toString()
                            .isNotEmpty)
                          _info('Customer', order['customer_name']),
                        _info('Franchise', order['franchise']),
                        if ((order['delivery_address'] ?? '')
                            .toString()
                            .isNotEmpty)
                          _info('Delivery Address', order['delivery_address']),
                        _info('City', order['city']),
                        if ((order['duration_choice'] ?? '')
                            .toString()
                            .isNotEmpty)
                          _info('Plan Duration', order['duration_choice']),
                        _info('Payment', order['payment']),
                        if ((order['order_source'] ?? '').toString().isNotEmpty)
                          _info(
                            'Order Source',
                            order['order_source'] == 'WEBSITE'
                                ? 'Website (${(order['source_domain'] ?? '').toString().isNotEmpty ? order['source_domain'] : 'waterwala.com'})'
                                : order['order_source'] == 'DIRECT_COMPANY'
                                    ? 'Direct Company (Plant Fulfilled)'
                                    : 'Franchise Fulfilled',
                          ),
                        const SizedBox(height: 14),
                        const Text(
                          'Ordered Products',
                          style: TextStyle(
                            fontWeight: FontWeight.w800,
                            fontSize: 15,
                            color: Color(0xFF1E293B),
                          ),
                        ),
                        const SizedBox(height: 8),
                        if (itemsList.isEmpty)
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: const Color(0xFFF8FAFC),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Row(
                              children: [
                                const Icon(
                                  Icons.water_drop_outlined,
                                  color: Color(0xFF0284C7),
                                  size: 20,
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    '${order['items']} Items (${order['franchise']})',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ),
                                Text(
                                  '₹${order['amount']}',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                    color: Color(0xFF0284C7),
                                  ),
                                ),
                              ],
                            ),
                          )
                        else
                          ...itemsList.map((item) {
                            final name =
                                item['product_name'] ??
                                item['name'] ??
                                'Packaged Water';
                            final size = item['size'] ?? '';
                            final qty = item['quantity'] ?? 1;
                            final unitPrice =
                                item['unit_price'] ?? item['price'] ?? 0;
                            final totalPrice =
                                item['total_price'] ??
                                (double.tryParse(unitPrice.toString()) ?? 0) *
                                    (int.tryParse(qty.toString()) ?? 1);

                            return Container(
                              margin: const EdgeInsets.only(bottom: 8),
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: const Color(0xFFF8FAFC),
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(
                                  color: const Color(0xFFE2E8F0),
                                ),
                              ),
                              child: Row(
                                children: [
                                  Container(
                                    width: 32,
                                    height: 32,
                                    decoration: BoxDecoration(
                                      color: const Color(0xFFE0F2FE),
                                      borderRadius: BorderRadius.circular(6),
                                    ),
                                    child: const Icon(
                                      Icons.water_drop_rounded,
                                      size: 18,
                                      color: Color(0xFF0284C7),
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          name.toString(),
                                          style: const TextStyle(
                                            fontWeight: FontWeight.w700,
                                            fontSize: 13,
                                          ),
                                        ),
                                        if (size.toString().isNotEmpty)
                                          Text(
                                            'Size: $size | Qty: $qty',
                                            style: const TextStyle(
                                              fontSize: 11,
                                              color: Color(0xFF64748B),
                                            ),
                                          ),
                                      ],
                                    ),
                                  ),
                                  Column(
                                    crossAxisAlignment: CrossAxisAlignment.end,
                                    children: [
                                      Text(
                                        '₹$totalPrice',
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w800,
                                          fontSize: 13,
                                          color: Color(0xFF0284C7),
                                        ),
                                      ),
                                      Text(
                                        '₹$unitPrice each',
                                        style: const TextStyle(
                                          fontSize: 10,
                                          color: Color(0xFF94A3B8),
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            );
                          }),
                        const SizedBox(height: 12),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 10,
                          ),
                          decoration: BoxDecoration(
                            color: const Color(0xFFF0FDF4),
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: const Color(0xFFBBF7D0)),
                          ),
                          child: Column(
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  const Text(
                                    'Current Order Amount',
                                    style: TextStyle(
                                      fontWeight: FontWeight.w700,
                                      fontSize: 14,
                                    ),
                                  ),
                                  Text(
                                    '₹${order['amount']}',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w900,
                                      fontSize: 16,
                                      color: Color(0xFF16A34A),
                                    ),
                                  ),
                                ],
                              ),
                              if ((order['previous_outstanding'] ?? 0) > 0) ...[
                                const SizedBox(height: 6),
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    const Text('Previous Outstanding', style: TextStyle(fontSize: 12, color: Color(0xFFDC2626), fontWeight: FontWeight.w600)),
                                    Text('₹${order['previous_outstanding']}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13, color: Color(0xFFDC2626))),
                                  ],
                                ),
                                const Divider(height: 14),
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    const Text('Total Exposure / Due', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13, color: Color(0xFF991B1B))),
                                    Text('₹${order['total_exposure']}', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16, color: Color(0xFF991B1B))),
                                  ],
                                ),
                              ],
                            ],
                          ),
                        ),
                        const SizedBox(height: 14),

                        // Shivnath Central Manufacturing & Production Allocation
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: const Color(0xFFF8FAFC),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: const Color(0xFFE2E8F0)),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Row(
                                children: [
                                  Icon(
                                    Icons.precision_manufacturing_rounded,
                                    size: 18,
                                    color: Color(0xFF0284C7),
                                  ),
                                  SizedBox(width: 8),
                                  Text(
                                    'Shivnath Factory Production\n & Pending Stock',
                                    style: TextStyle(
                                      fontWeight: FontWeight.w800,
                                      fontSize: 13,
                                      color: Color(0xFF0F172A),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 10),
                              if ((order['client_name'] ?? '')
                                  .toString()
                                  .isNotEmpty)
                                _info('Client Name', order['client_name']),
                              if ((order['label_requirement'] ?? '')
                                  .toString()
                                  .isNotEmpty)
                                _info('Label Spec', order['label_requirement']),
                              if ((order['printing_requirement'] ?? '')
                                  .toString()
                                  .isNotEmpty)
                                _info(
                                  'Printing Spec',
                                  order['printing_requirement'],
                                ),
                              if ((order['branding_requirement'] ?? '')
                                  .toString()
                                  .isNotEmpty)
                                _info(
                                  'Branding Spec',
                                  order['branding_requirement'],
                                ),
                              if (order['custom_shelf_life_days'] != null)
                                _info(
                                  'Shelf Life',
                                  '${order['custom_shelf_life_days']} Days (Configured)',
                                ),
                              const Divider(height: 16),
                              Row(
                                mainAxisAlignment:
                                    MainAxisAlignment.spaceBetween,
                                children: [
                                  Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      const Text(
                                        'PRODUCED',
                                        style: TextStyle(
                                          fontSize: 10,
                                          fontWeight: FontWeight.w700,
                                          color: Color(0xFF64748B),
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        '${order['total_produced_units'] ?? 0} units',
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w800,
                                          fontSize: 13,
                                        ),
                                      ),
                                    ],
                                  ),
                                  Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      const Text(
                                        'DELIVERED',
                                        style: TextStyle(
                                          fontSize: 10,
                                          fontWeight: FontWeight.w700,
                                          color: Color(0xFF0284C7),
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        '${order['total_delivered_units'] ?? 0} units',
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w800,
                                          fontSize: 13,
                                          color: Color(0xFF0284C7),
                                        ),
                                      ),
                                    ],
                                  ),
                                  Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      const Text(
                                        'PENDING IN STOCK',
                                        style: TextStyle(
                                          fontSize: 10,
                                          fontWeight: FontWeight.w700,
                                          color: Color(0xFF16A34A),
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        '${order['total_pending_stock_units'] ?? 0} units',
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w800,
                                          fontSize: 13,
                                          color: Color(0xFF16A34A),
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 16),
                        const Text(
                          'Lifecycle & Status History',
                          style: TextStyle(
                            fontWeight: FontWeight.w800,
                            fontSize: 15,
                            color: Color(0xFF1E293B),
                          ),
                        ),
                        const SizedBox(height: 8),
                        Builder(
                          builder: (context) {
                            final rawHistory = order['status_history'];
                            final List history = rawHistory is List
                                ? rawHistory
                                : [];
                            if (history.isEmpty) {
                              return const Padding(
                                padding: EdgeInsets.symmetric(vertical: 8),
                                child: Text(
                                  'No status transitions recorded yet.',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: Color(0xFF94A3B8),
                                  ),
                                ),
                              );
                            }
                            return Column(
                              children: history.map<Widget>((h) {
                                final oldS = h['old_status'] ?? '-';
                                final newS = h['new_status'] ?? '-';
                                final byUser = h['changed_by_name'] ?? 'System';
                                final role = (h['performer_role'] ?? '').toString();
                                final changedAt =
                                    h['created_at']?.toString() ?? '';
                                final notes = (h['display_notes'] != null && h['display_notes'].toString().isNotEmpty)
                                    ? h['display_notes'].toString()
                                    : (h['notes']?.toString() ?? '');
                                final title = (h['display_title'] != null && h['display_title'].toString().isNotEmpty)
                                    ? h['display_title'].toString()
                                    : '$oldS → $newS';

                                Color roleColor = const Color(0xFF0284C7);
                                Color roleBg = const Color(0xFFE0F2FE);
                                IconData stepIcon = Icons.history_rounded;

                                final stLower = (h['new_status'] ?? '').toString().toLowerCase();
                                if (stLower.contains('placement') || stLower.contains('create') || role == 'Client') {
                                  roleColor = const Color(0xFF7C3AED);
                                  roleBg = const Color(0xFFF3E8FF);
                                  stepIcon = Icons.shopping_bag_outlined;
                                } else if (stLower.contains('approval')) {
                                  roleColor = const Color(0xFF0284C7);
                                  roleBg = const Color(0xFFE0F2FE);
                                  stepIcon = Icons.fact_check_outlined;
                                } else if (stLower.contains('invoice')) {
                                  roleColor = const Color(0xFF0D9488);
                                  roleBg = const Color(0xFFCCFBF1);
                                  stepIcon = Icons.receipt_long_outlined;
                                } else if (stLower.contains('preparing')) {
                                  roleColor = const Color(0xFFD97706);
                                  roleBg = const Color(0xFFFEF3C7);
                                  stepIcon = Icons.inventory_2_outlined;
                                } else if (stLower.contains('dispatch')) {
                                  roleColor = const Color(0xFF2563EB);
                                  roleBg = const Color(0xFFDBEAFE);
                                  stepIcon = Icons.local_shipping_outlined;
                                } else if (stLower.contains('deliver')) {
                                  roleColor = const Color(0xFF16A34A);
                                  roleBg = const Color(0xFFDCFCE7);
                                  stepIcon = Icons.task_alt_rounded;
                                } else if (stLower.contains('cancel')) {
                                  roleColor = const Color(0xFFDC2626);
                                  roleBg = const Color(0xFFFEE2E2);
                                  stepIcon = Icons.cancel_outlined;
                                }

                                return Container(
                                  margin: const EdgeInsets.only(bottom: 8),
                                  padding: const EdgeInsets.all(12),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFFF8FAFC),
                                    borderRadius: BorderRadius.circular(10),
                                    border: Border.all(
                                      color: const Color(0xFFE2E8F0),
                                    ),
                                  ),
                                  child: Row(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Container(
                                        padding: const EdgeInsets.all(7),
                                        decoration: BoxDecoration(
                                          color: roleBg,
                                          borderRadius: BorderRadius.circular(8),
                                        ),
                                        child: Icon(
                                          stepIcon,
                                          size: 18,
                                          color: roleColor,
                                        ),
                                      ),
                                      const SizedBox(width: 10),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Row(
                                              children: [
                                                Expanded(
                                                  child: Text(
                                                    title,
                                                    style: const TextStyle(
                                                      fontWeight: FontWeight.w700,
                                                      fontSize: 13,
                                                      color: Color(0xFF0F172A),
                                                    ),
                                                  ),
                                                ),
                                                if (role.isNotEmpty)
                                                  Container(
                                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                                    decoration: BoxDecoration(
                                                      color: roleBg,
                                                      borderRadius: BorderRadius.circular(4),
                                                    ),
                                                    child: Text(
                                                      role.toUpperCase(),
                                                      style: TextStyle(
                                                        fontSize: 9,
                                                        fontWeight: FontWeight.w800,
                                                        color: roleColor,
                                                      ),
                                                    ),
                                                  ),
                                              ],
                                            ),
                                            const SizedBox(height: 3),
                                            Text(
                                              'Performed by: $byUser ${changedAt.isNotEmpty ? '• ${changedAt.substring(0, changedAt.length > 19 ? 19 : changedAt.length).replaceAll('T', ' ')}' : ''}',
                                              style: const TextStyle(
                                                fontSize: 11,
                                                fontWeight: FontWeight.w500,
                                                color: Color(0xFF64748B),
                                              ),
                                            ),
                                            if (notes.isNotEmpty) ...[
                                              const SizedBox(height: 4),
                                              Container(
                                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                                decoration: BoxDecoration(
                                                  color: Colors.white,
                                                  borderRadius: BorderRadius.circular(6),
                                                  border: Border.all(
                                                    color: const Color(0xFFCBD5E1),
                                                    width: 0.8,
                                                  ),
                                                ),
                                                child: Text(
                                                  notes,
                                                  style: const TextStyle(
                                                    fontSize: 11.5,
                                                    fontWeight: FontWeight.w500,
                                                    color: Color(0xFF334155),
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ],
                                        ),
                                      ),
                                    ],
                                  ),
                                );
                              }).toList(),
                            );
                          },
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 14),
                const Divider(),
                Wrap(
                  alignment: WrapAlignment.end,
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: const Color(0xFF0284C7),
                        side: const BorderSide(color: Color(0xFF0284C7)),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(8),
                        ),
                      ),
                      onPressed: () {
                        ThermalBillPreviewModal.show(context, orderData: order);
                      },
                      icon: const Icon(Icons.receipt_rounded, size: 18),
                      label: const Text('Invoice'),
                    ),
                    if (!isPaid) ...[
                      ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: isPending ? Colors.orange.shade800 : const Color(0xFF0D9488),
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                        onPressed: () {
                          Navigator.pop(dialogContext);
                          _collectPaymentAdmin(order);
                        },
                        icon: Icon(
                          isPending ? Icons.pending_actions_rounded : Icons.payments_outlined,
                          size: 18,
                        ),
                        label: Text(isPending ? 'Verify Payment' : 'Collect Payment'),
                      ),
                    ],
                    if ((order['status'] ?? '').toString().toLowerCase() != 'on_hold' &&
                        (order['status'] ?? '').toString().toLowerCase() != 'delivered' &&
                        (order['status'] ?? '').toString().toLowerCase() != 'cancelled' &&
                        (order['status'] ?? '').toString().toLowerCase() != 'rejected') ...[
                      OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFFB45309),
                          side: const BorderSide(color: Color(0xFFF59E0B)),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                        ),
                        onPressed: () {
                          Navigator.pop(dialogContext);
                          _showHoldDialog(order);
                        },
                        icon: const Icon(Icons.pause_circle_outline_rounded, size: 16),
                        label: const Text('Hold'),
                      ),
                    ],
                    if ((order['status'] ?? '').toString().toLowerCase() != 'delivered' &&
                        (order['status'] ?? '').toString().toLowerCase() != 'cancelled' &&
                        (order['status'] ?? '').toString().toLowerCase() != 'rejected') ...[
                      OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFFDC2626),
                          side: const BorderSide(color: Color(0xFFEF4444)),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                        ),
                        onPressed: () {
                          Navigator.pop(dialogContext);
                          _showRejectDialog(order);
                        },
                        icon: const Icon(Icons.close_rounded, size: 16),
                        label: const Text('Reject'),
                      ),
                    ],
                    ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF0284C7),
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(8),
                        ),
                      ),
                      onPressed: () {
                        Navigator.pop(dialogContext);
                        _changeStatus(order);
                      },
                      icon: const Icon(
                        Icons.published_with_changes_rounded,
                        size: 18,
                      ),
                      label: const Text('Update Status'),
                    ),
                    TextButton(
                      onPressed: () => Navigator.pop(dialogContext),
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

  Future<void> _changeStatus(Map<String, dynamic> order) async {
    if (!_canEditOrders) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Access restricted: You do not have permission to update order status.'),
          backgroundColor: Color(0xFFDC2626),
        ),
      );
      return;
    }
    const statuses = [
      'Order Placement',
      'Plant Approval',
      'Preparing',
      'Invoice Generated',
      'Dispatch',
      'Delivered',
      'Cancelled',
    ];

    String rawStatus = order['status']?.toString() ?? 'Order Placement';
    final lowerStatus = rawStatus.toLowerCase();
    String selected = 'Order Placement';
    if (lowerStatus.contains('plant') && lowerStatus.contains('approval')) {
      selected = 'Plant Approval';
    } else if (lowerStatus.contains('prep')) {
      selected = 'Preparing';
    } else if (lowerStatus.contains('invoice')) {
      selected = 'Invoice Generated';
    } else if (lowerStatus.contains('dispatch')) {
      selected = 'Dispatch';
    } else if (lowerStatus.contains('deliver')) {
      selected = 'Delivered';
    } else if (lowerStatus.contains('cancel')) {
      selected = 'Cancelled';
    } else if (statuses.contains(rawStatus)) {
      selected = rawStatus;
    }

    final cleanLower = (order['raw_status']?.toString().toLowerCase().trim().isNotEmpty == true)
        ? order['raw_status'].toString().toLowerCase().trim()
        : lowerStatus.replaceAll(' ', '_');
    final allowedTransitionsMap = {
      'order_placement': ['plant_approval', 'invoice_generated', 'preparing', 'manufacturing', 'on_hold', 'cancelled', 'rejected'],
      'pending': ['plant_approval', 'invoice_generated', 'preparing', 'manufacturing', 'on_hold', 'cancelled', 'rejected'],
      'created': ['plant_approval', 'invoice_generated', 'preparing', 'manufacturing', 'on_hold', 'cancelled', 'rejected'],
      'plant_approval': ['invoice_generated', 'preparing', 'manufacturing', 'dispatch', 'on_hold', 'cancelled', 'rejected'],
      'invoice_generated': ['preparing', 'manufacturing', 'dispatch', 'on_hold', 'cancelled', 'rejected'],
      'preparing': ['invoice_generated', 'manufacturing', 'dispatch', 'on_hold', 'cancelled', 'rejected'],
      'manufacturing': ['preparing', 'invoice_generated', 'dispatch', 'on_hold', 'cancelled', 'rejected'],
      'dispatch': ['out_for_delivery', 'delivered', 'on_hold'],
      'in_transit': ['out_for_delivery', 'delivered', 'on_hold'],
      'out_for_delivery': ['delivered', 'on_hold'],
      'on_hold': ['order_placement', 'plant_approval', 'invoice_generated', 'preparing', 'manufacturing', 'dispatch', 'out_for_delivery', 'cancelled', 'rejected'],
      'delivered': <String>[],
      'cancelled': <String>[],
      'rejected': <String>[],
    };

    final allowedTargets = allowedTransitionsMap[cleanLower] ?? <String>[];
    final displayStatuses = <String>{selected, ...allowedTargets.map((t) => t.replaceAll('_', ' ').split(' ').map((w) => w.isNotEmpty ? '${w[0].toUpperCase()}${w.substring(1)}' : '').join(' '))}.toList();

    bool isUpdating = false;
    String? dialogErrorMessage;

    await showDialog(
      context: context,
      barrierDismissible: !isUpdating,
      builder: (dialogContext) {
        return StatefulBuilder(
          builder: (_, update) => AlertDialog(
            actionsOverflowDirection: VerticalDirection.down,
            actionsOverflowButtonSpacing: 8,
            title: Text('Update ${order['orderId']}'),
            content: ConstrainedBox(
              constraints: BoxConstraints(
                maxWidth: MediaQuery.of(context).size.width * 0.9,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    DropdownButtonFormField<String>(
                      initialValue: displayStatuses.contains(selected)
                          ? selected
                          : displayStatuses.first,
                      isExpanded: true,
                      decoration: const InputDecoration(labelText: 'Next Target Status *'),
                      items: displayStatuses
                          .map(
                            (status) => DropdownMenuItem(
                              value: status,
                              child: Text(status, overflow: TextOverflow.ellipsis, maxLines: 1),
                            ),
                          )
                          .toList(),
                      onChanged: isUpdating
                          ? null
                          : (value) {
                              if (value != null) {
                                update(() {
                                  selected = value;
                                  dialogErrorMessage = null;
                                });
                              }
                            },
                    ),
                    if (dialogErrorMessage != null) ...[
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEE2E2),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: const Color(0xFFFCA5A5)),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Icon(Icons.error_outline_rounded, color: Color(0xFFDC2626), size: 18),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                dialogErrorMessage!,
                                style: const TextStyle(fontSize: 12, color: Color(0xFF991B1B), fontWeight: FontWeight.w600, height: 1.4),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: isUpdating ? null : () => Navigator.pop(dialogContext),
                child: const Text('Cancel'),
              ),
              SizedBox(
                width: 100,
                height: 44,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    minimumSize: const Size(0, 44),
                    maximumSize: const Size(100, 44),
                  ),
                  onPressed: isUpdating
                      ? null
                      : () async {
                          if (selected.toLowerCase() == 'cancelled') {
                            final confirmed = await CancelOrderDialog.show(
                              context,
                              orderCode: order['orderId'].toString(),
                            );
                            if (confirmed != true) {
                              return;
                            }
                          }

                          update(() {
                            isUpdating = true;
                            dialogErrorMessage = null;
                          });
                          final result = await _orderRepository.updateOrderStatus(
                            order['id'] as int,
                            selected,
                          );

                          if (result['success'] == true) {
                            if (dialogContext.mounted) {
                              Navigator.pop(dialogContext);
                            }

                            await _loadData();

                            if (!mounted) return;

                            AppToast.success(
                              context,
                              '${order['orderId']} status changed to $selected.',
                              title: 'Order Status Updated',
                            );
                          } else {
                            update(() {
                              isUpdating = false;
                              dialogErrorMessage = result['message']?.toString() ?? 'Unable to update order status. Please verify allowed transitions.';
                            });
                          }
                        },
                  child: isUpdating
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                        )
                      : const Text('Update'),
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Future<void> _showHoldDialog(Map<String, dynamic> order) async {
    final int? dbId = order['id'] is int ? order['id'] as int : int.tryParse(order['id']?.toString() ?? '');
    if (dbId == null) return;

    String category = 'INSUFFICIENT_STOCK';
    final notesController = TextEditingController();
    bool isSubmitting = false;
    String? errorMessage;

    await showDialog(
      context: context,
      builder: (dialogCtx) => StatefulBuilder(
        builder: (_, setDlgState) => AlertDialog(
          title: Text('Put ${order['orderId']} on Hold'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (errorMessage != null) ...[
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEE2E2),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFFCA5A5)),
                    ),
                    child: Text(
                      errorMessage!,
                      style: const TextStyle(color: Color(0xFF991B1B), fontSize: 12),
                    ),
                  ),
                  const SizedBox(height: 10),
                ],
                const Text(
                  'Reason Category *',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12),
                ),
                const SizedBox(height: 4),
                DropdownButtonFormField<String>(
                  value: category,
                  isExpanded: true,
                  decoration: const InputDecoration(border: OutlineInputBorder()),
                  items: const [
                    DropdownMenuItem(value: 'INSUFFICIENT_STOCK', child: Text('Insufficient finished stock')),
                    DropdownMenuItem(value: 'MANUFACTURING_REQUIRED', child: Text('Manufacturing required')),
                    DropdownMenuItem(value: 'RAW_MATERIAL_UNAVAILABLE', child: Text('Raw material unavailable')),
                    DropdownMenuItem(value: 'PRODUCTION_DELAY', child: Text('Production delay')),
                    DropdownMenuItem(value: 'QUALITY_INSPECTION', child: Text('Quality inspection pending')),
                    DropdownMenuItem(value: 'LOGISTICS_ISSUE', child: Text('Delivery / logistics issue')),
                    DropdownMenuItem(value: 'OTHER', child: Text('Other')),
                  ],
                  onChanged: (val) {
                    if (val != null) setDlgState(() => category = val);
                  },
                ),
                const SizedBox(height: 12),
                const Text(
                  'Detailed Explanation *',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12),
                ),
                const SizedBox(height: 4),
                TextField(
                  controller: notesController,
                  maxLines: 3,
                  decoration: const InputDecoration(
                    border: OutlineInputBorder(),
                    hintText: 'Enter mandatory explanation for placing order on hold...',
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: isSubmitting ? null : () => Navigator.pop(dialogCtx),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: Colors.amber.shade800, foregroundColor: Colors.white),
              onPressed: isSubmitting
                  ? null
                  : () async {
                      final notes = notesController.text.trim();
                      if (notes.isEmpty) {
                        setDlgState(() => errorMessage = 'Please provide a mandatory written explanation.');
                        return;
                      }
                      setDlgState(() {
                        isSubmitting = true;
                        errorMessage = null;
                      });
                      final res = await _orderRepository.holdOrder(
                        dbId,
                        reasonCategory: category,
                        notes: notes,
                      );
                      if (res['success'] == true) {
                        if (dialogCtx.mounted) Navigator.pop(dialogCtx);
                        await _loadData();
                        if (!mounted) return;
                        AppToast.success(context, '${order['orderId']} placed on hold.');
                      } else {
                        setDlgState(() {
                          isSubmitting = false;
                          errorMessage = res['message']?.toString() ?? 'Failed to put order on hold.';
                        });
                      }
                    },
              child: isSubmitting
                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
                  : const Text('Confirm Hold'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _showRejectDialog(Map<String, dynamic> order) async {
    final int? dbId = order['id'] is int ? order['id'] as int : int.tryParse(order['id']?.toString() ?? '');
    if (dbId == null) return;

    String category = 'PRODUCT_DISCONTINUED';
    final notesController = TextEditingController();
    bool isSubmitting = false;
    String? errorMessage;

    await showDialog(
      context: context,
      builder: (dialogCtx) => StatefulBuilder(
        builder: (_, setDlgState) => AlertDialog(
          title: Text('Reject ${order['orderId']}'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFEF3C7),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: const Color(0xFFFCD34D)),
                  ),
                  child: const Text(
                    'Payment Safety Notice: Rejecting does not issue automatic refunds. Refunds must be processed through verified accounting workflows.',
                    style: TextStyle(color: Color(0xFF92400E), fontSize: 11),
                  ),
                ),
                const SizedBox(height: 10),
                if (errorMessage != null) ...[
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEE2E2),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFFCA5A5)),
                    ),
                    child: Text(
                      errorMessage!,
                      style: const TextStyle(color: Color(0xFF991B1B), fontSize: 12),
                    ),
                  ),
                  const SizedBox(height: 10),
                ],
                const Text(
                  'Rejection Category *',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12),
                ),
                const SizedBox(height: 4),
                DropdownButtonFormField<String>(
                  value: category,
                  isExpanded: true,
                  decoration: const InputDecoration(border: OutlineInputBorder()),
                  items: const [
                    DropdownMenuItem(value: 'PRODUCT_DISCONTINUED', child: Text('Product discontinued / unavailable')),
                    DropdownMenuItem(value: 'MANUFACTURING_NOT_POSSIBLE', child: Text('Manufacturing not possible')),
                    DropdownMenuItem(value: 'OUT_OF_SERVICE_AREA', child: Text('Out of service area')),
                    DropdownMenuItem(value: 'INVALID_ORDER_DETAILS', child: Text('Invalid order details')),
                    DropdownMenuItem(value: 'OTHER', child: Text('Other')),
                  ],
                  onChanged: (val) {
                    if (val != null) setDlgState(() => category = val);
                  },
                ),
                const SizedBox(height: 12),
                const Text(
                  'Detailed Explanation *',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12),
                ),
                const SizedBox(height: 4),
                TextField(
                  controller: notesController,
                  maxLines: 3,
                  decoration: const InputDecoration(
                    border: OutlineInputBorder(),
                    hintText: 'Enter mandatory explanation for rejecting order...',
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: isSubmitting ? null : () => Navigator.pop(dialogCtx),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFDC2626), foregroundColor: Colors.white),
              onPressed: isSubmitting
                  ? null
                  : () async {
                      final notes = notesController.text.trim();
                      if (notes.isEmpty) {
                        setDlgState(() => errorMessage = 'Please provide a mandatory written explanation.');
                        return;
                      }
                      setDlgState(() {
                        isSubmitting = true;
                        errorMessage = null;
                      });
                      final res = await _orderRepository.rejectOrder(
                        dbId,
                        reasonCategory: category,
                        notes: notes,
                      );
                      if (res['success'] == true) {
                        if (dialogCtx.mounted) Navigator.pop(dialogCtx);
                        await _loadData();
                        if (!mounted) return;
                        AppToast.success(context, '${order['orderId']} has been rejected.');
                      } else {
                        setDlgState(() {
                          isSubmitting = false;
                          errorMessage = res['message']?.toString() ?? 'Failed to reject order.';
                        });
                      }
                    },
              child: isSubmitting
                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
                  : const Text('Confirm Rejection'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _showManufactureDialog(Map<String, dynamic> order) async {
    final int? dbId = order['id'] is int ? order['id'] as int : int.tryParse(order['id']?.toString() ?? '');
    if (dbId == null) return;

    final notesController = TextEditingController();
    bool isSubmitting = false;
    String? errorMessage;

    await showDialog(
      context: context,
      builder: (dialogCtx) => StatefulBuilder(
        builder: (_, setDlgState) => AlertDialog(
          title: Text('Initiate Manufacturing for ${order['orderId']}'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: const Color(0xFFEEF2FF),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: const Color(0xFFC7D2FE)),
                  ),
                  child: const Text(
                    'This creates an active plant production batch linked directly to this order. When production is completed, the manufactured stock will be allocated to this order.',
                    style: TextStyle(color: Color(0xFF3730A3), fontSize: 11.5),
                  ),
                ),
                const SizedBox(height: 12),
                if (errorMessage != null) ...[
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEE2E2),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFFCA5A5)),
                    ),
                    child: Text(
                      errorMessage!,
                      style: const TextStyle(color: Color(0xFF991B1B), fontSize: 12),
                    ),
                  ),
                  const SizedBox(height: 10),
                ],
                const Text(
                  'Production Batch Remarks (Optional)',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12),
                ),
                const SizedBox(height: 4),
                TextField(
                  controller: notesController,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    border: OutlineInputBorder(),
                    hintText: 'Enter batch notes or instructions...',
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: isSubmitting ? null : () => Navigator.pop(dialogCtx),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF4F46E5), foregroundColor: Colors.white),
              onPressed: isSubmitting
                  ? null
                  : () async {
                      setDlgState(() {
                        isSubmitting = true;
                        errorMessage = null;
                      });
                      final res = await _orderRepository.initiateManufacturing(
                        dbId,
                        notes: notesController.text.trim(),
                      );
                      if (res['success'] == true) {
                        if (dialogCtx.mounted) Navigator.pop(dialogCtx);
                        await _loadData();
                        if (!mounted) return;
                        AppToast.success(context, 'Production batch created and linked to ${order['orderId']}.');
                      } else {
                        setDlgState(() {
                          isSubmitting = false;
                          errorMessage = res['message']?.toString() ?? 'Failed to initiate manufacturing.';
                        });
                      }
                    },
              child: isSubmitting
                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
                  : const Text('Start Production'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _resumeOrder(Map<String, dynamic> order) async {
    final int? dbId = order['id'] is int ? order['id'] as int : int.tryParse(order['id']?.toString() ?? '');
    if (dbId == null) return;

    final res = await _orderRepository.resumeOrder(dbId);
    if (res['success'] == true) {
      await _loadData();
      if (!mounted) return;
      AppToast.success(context, '${order['orderId']} resumed from on hold.');
    } else {
      if (!mounted) return;
      AppToast.error(context, res['message']?.toString() ?? 'Failed to resume order.');
    }
  }

  Future<void> _collectPaymentAdmin(Map<String, dynamic> order) async {
    final int? dbId = order['id'] is int ? order['id'] as int : int.tryParse(order['id']?.toString() ?? '');
    if (dbId == null) {
      AppToast.error(context, 'Invalid order ID.');
      return;
    }

    showDialog(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => const Center(child: CircularProgressIndicator()),
    );

    final paymentDataRes = await _orderRepository.getOrderPayments(dbId);
    if (mounted) {
      Navigator.pop(context);
    }

    final paymentData = (paymentDataRes['success'] == true && paymentDataRes['data'] != null)
        ? Map<String, dynamic>.from(paymentDataRes['data'] as Map)
        : (paymentDataRes['data'] is Map ? Map<String, dynamic>.from(paymentDataRes['data'] as Map) : paymentDataRes);

    final double totalAmount = double.tryParse(paymentData['total_amount']?.toString() ?? '') ??
        double.tryParse(order['amount']?.toString() ?? '0') ?? 0.0;
    final double amountPaid = double.tryParse(paymentData['amount_paid']?.toString() ?? '0') ?? 0.0;
    final double outstandingBalance = double.tryParse(paymentData['outstanding_balance']?.toString() ?? '') ??
        (totalAmount - amountPaid).clamp(0.0, totalAmount);

    final List<dynamic> paymentsList = paymentData['payments'] is List ? (paymentData['payments'] as List) : [];
    Map<String, dynamic>? pendingTxn;
    for (var p in paymentsList) {
      if (p is Map) {
        final pStatus = p['payment_status']?.toString().toUpperCase();
        if (pStatus == 'PENDING' || pStatus == 'PENDING_VERIFICATION') {
          pendingTxn = Map<String, dynamic>.from(p);
          break;
        }
      }
    }

    String selectedMethod = 'CASH';
    final amountController = TextEditingController(
      text: outstandingBalance > 0 ? outstandingBalance.toStringAsFixed(2) : totalAmount.toStringAsFixed(2),
    );
    final refController = TextEditingController();
    final notesController = TextEditingController();
    bool isSubmitting = false;

    if (!mounted) return;

    await showDialog(
      context: context,
      builder: (dialogCtx) {
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            return AlertDialog(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              title: Row(
                children: [
                  const Icon(Icons.payments_outlined, color: Color(0xFF0D9488)),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Payment: ${order['orderId']}',
                      style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                    ),
                  ),
                ],
              ),
              content: SingleChildScrollView(
                child: SizedBox(
                  width: MediaQuery.of(context).size.width * 0.9,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF8FAFC),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: const Color(0xFFE2E8F0)),
                        ),
                        child: Column(
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                const Text('Total Amount:', style: TextStyle(color: Color(0xFF64748B), fontSize: 13)),
                                Text('₹${totalAmount.toStringAsFixed(2)}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                const Text('Amount Paid:', style: TextStyle(color: Color(0xFF64748B), fontSize: 13)),
                                Text('₹${amountPaid.toStringAsFixed(2)}', style: const TextStyle(color: Colors.green, fontWeight: FontWeight.w600, fontSize: 13)),
                              ],
                            ),
                            const Divider(height: 12),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                const Text('Outstanding:', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                                Text(
                                  '₹${outstandingBalance.toStringAsFixed(2)}',
                                  style: TextStyle(
                                    fontWeight: FontWeight.bold,
                                    fontSize: 15,
                                    color: outstandingBalance <= 0 ? Colors.green : const Color(0xFFE11D48),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),

                      if (pendingTxn != null) ...[
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: Colors.amber.shade50,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: Colors.amber.shade300),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Icon(Icons.pending_actions_rounded, color: Colors.orange.shade800, size: 20),
                                  const SizedBox(width: 6),
                                  Text(
                                    'Franchise Reported Payment',
                                    style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                      color: Colors.orange.shade900,
                                      fontSize: 13,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 6),
                              Text(
                                'Amount: ₹${pendingTxn['amount_paid'] ?? ''} • Method: ${pendingTxn['payment_method'] ?? ''}',
                                style: const TextStyle(fontSize: 13),
                              ),
                              if ((pendingTxn['reference_number'] ?? '').toString().isNotEmpty)
                                Text(
                                  'Ref: ${pendingTxn['reference_number']}',
                                  style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                                ),
                              const SizedBox(height: 8),
                              SizedBox(
                                width: double.infinity,
                                child: ElevatedButton.icon(
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: const Color(0xFF16A34A),
                                    foregroundColor: Colors.white,
                                  ),
                                  onPressed: isSubmitting
                                      ? null
                                      : () async {
                                          setDialogState(() => isSubmitting = true);
                                          final txnId = pendingTxn!['id'] as int;
                                          final vRes = await InventoryRepository().verifyPaymentByTxnId(txnId: txnId);
                                          if (!mounted) return;
                                          if (vRes['success'] == true) {
                                            if (dialogCtx.mounted) {
                                              Navigator.pop(dialogCtx);
                                            }
                                            await _loadData();
                                            if (mounted) {
                                              AppToast.success(context, 'Payment verified and marked PAID.', title: 'Payment Verified');
                                            }
                                          } else {
                                            setDialogState(() => isSubmitting = false);
                                            AppToast.error(context, vRes['message'] ?? 'Failed to verify payment.');
                                          }
                                        },
                                  icon: isSubmitting
                                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                                      : const Icon(Icons.check_circle_outline, size: 18),
                                  label: const Text('Approve & Verify Receipt'),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 14),
                      ],

                      if (outstandingBalance > 0) ...[
                        const Text('Collect / Record Payment', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
                        const SizedBox(height: 8),
                        DropdownButtonFormField<String>(
                          initialValue: selectedMethod,
                          isExpanded: true,
                          decoration: const InputDecoration(
                            labelText: 'Payment Method',
                            contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            border: OutlineInputBorder(),
                          ),
                          items: const [
                            DropdownMenuItem(value: 'CASH', child: Text('Cash', overflow: TextOverflow.ellipsis)),
                            DropdownMenuItem(value: 'UPI', child: Text('UPI / QR', overflow: TextOverflow.ellipsis)),
                            DropdownMenuItem(value: 'BANK_TRANSFER', child: Text('Bank Transfer (NEFT/RTGS)', overflow: TextOverflow.ellipsis)),
                            DropdownMenuItem(value: 'CHEQUE', child: Text('Cheque', overflow: TextOverflow.ellipsis)),
                          ],
                          onChanged: (val) {
                            if (val != null) setDialogState(() => selectedMethod = val);
                          },
                        ),
                        const SizedBox(height: 10),
                        TextField(
                          controller: amountController,
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          decoration: const InputDecoration(
                            labelText: 'Amount (₹)',
                            contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: 10),
                        TextField(
                          controller: refController,
                          decoration: const InputDecoration(
                            labelText: 'Reference / UTR / Cheque # (Optional)',
                            contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: 10),
                        TextField(
                          controller: notesController,
                          decoration: const InputDecoration(
                            labelText: 'Notes (Optional)',
                            contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ] else ...[
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: Colors.green.shade50,
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: Colors.green.shade200),
                          ),
                          child: const Row(
                            children: [
                              Icon(Icons.check_circle, color: Colors.green, size: 20),
                              SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  'This order has no outstanding balance.',
                                  style: TextStyle(color: Colors.green, fontWeight: FontWeight.bold),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(dialogCtx),
                  child: const Text('Close'),
                ),
                if (outstandingBalance > 0)
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF0D9488),
                      foregroundColor: Colors.white,
                    ),
                    onPressed: isSubmitting
                        ? null
                        : () async {
                            final parsedAmount = double.tryParse(amountController.text.trim());
                            if (parsedAmount == null || parsedAmount <= 0) {
                              AppToast.error(context, 'Please enter a valid amount.');
                              return;
                            }
                            setDialogState(() => isSubmitting = true);
                            final payload = {
                              'payment_type': parsedAmount >= outstandingBalance ? 'FULL' : 'PARTIAL',
                              'amount': parsedAmount,
                              'payment_method': selectedMethod,
                              'reference_number': refController.text.trim(),
                              'notes': notesController.text.trim(),
                            };
                            final res = await _orderRepository.recordOrderPayment(dbId, payload);
                            if (!mounted) return;
                            if (res['success'] == true) {
                              if (dialogCtx.mounted) {
                                Navigator.pop(dialogCtx);
                              }
                              await _loadData();
                              if (mounted) {
                                AppToast.success(context, 'Payment recorded successfully.', title: 'Payment Recorded');
                              }
                            } else {
                              setDialogState(() => isSubmitting = false);
                              AppToast.error(context, res['message'] ?? 'Failed to record payment.');
                            }
                          },
                    child: isSubmitting
                        ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                        : const Text('Record Payment'),
                  ),
              ],
            );
          },
        );
      },
    );
  }
}

class _OrderStat extends StatelessWidget {
  final String title;
  final String value;
  final IconData icon;

  const _OrderStat({
    required this.title,
    required this.value,
    required this.icon,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: _orderCard(),
      child: Row(
        children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: const Color(0xFFE0F2FE),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Icon(icon, color: const Color(0xFF0284C7), size: 20),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerLeft,
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: Color(0xFF64748B),
                      fontSize: 11,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    value,
                    style: const TextStyle(
                      fontSize: 19,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

BoxDecoration _orderCard() => BoxDecoration(
  color: Colors.white,
  borderRadius: BorderRadius.circular(14),
  border: Border.all(color: const Color(0xFFE5E7EB)),
);
