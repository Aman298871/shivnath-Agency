import 'dart:convert';
import 'dart:math';
import 'package:flutter/material.dart';

import '../../../core/constants/app_constants.dart';
import '../../../core/services/api_client.dart';
import '../../../core/services/session_service.dart';
import '../../../core/utils/safe_parse.dart';
import '../../../core/theme/brand_colors.dart';

class AdminStockMovementScreen extends StatefulWidget {
  final String initialMovement; // 'STOCK_IN' or 'STOCK_OUT'
  const AdminStockMovementScreen({super.key, this.initialMovement = 'STOCK_IN'});

  @override
  State<AdminStockMovementScreen> createState() => _AdminStockMovementScreenState();
}

class _AdminStockMovementScreenState extends State<AdminStockMovementScreen> {
  bool _loading = true;
  bool _submitting = false;
  String? _error;
  String? _successMsg;

  late String _movementType; // STOCK_IN | STOCK_OUT
  String _entityType = 'PRODUCT'; // PRODUCT | RAW_MATERIAL
  String _unitMode = 'PETI'; // PETI | UNIT
  String _reason = 'Customer order';

  List<dynamic> _products = [];
  List<dynamic> _rawMaterials = [];
  List<dynamic> _recentLedger = [];
  int? _selectedEntityId;

  final _qtyCtrl = TextEditingController(text: '1');
  final _supplierCtrl = TextEditingController();
  final _refCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();

  final List<String> _reasons = const [
    'Customer order',
    'Franchise order',
    'Production consumption',
    'Damaged product',
    'Expired product',
    'Internal use',
    'Stock transfer',
    'Other',
  ];

  @override
  void initState() {
    super.initState();
    _movementType = widget.initialMovement;
    _fetchItems();
  }

  @override
  void dispose() {
    _qtyCtrl.dispose();
    _supplierCtrl.dispose();
    _refCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _fetchItems() async {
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
        ApiClient.get(Uri.parse('${AppConstants.apiBaseUrl}/api/products/?all=true'), headers: headers),
        ApiClient.get(Uri.parse('${AppConstants.apiBaseUrl}/api/inventory/raw-materials/'), headers: headers),
        ApiClient.get(Uri.parse('${AppConstants.apiBaseUrl}/api/inventory/ledger/?limit=20'), headers: headers),
      ]);
      if (responses[0].statusCode == 200) {
        final d0 = jsonDecode(responses[0].body);
        final rawProds = d0 is List ? d0 : (d0['products'] ?? d0['results'] ?? []);
        _products = (rawProds as List)
            .where((p) => (p['status'] ?? 'Active').toString().toLowerCase() == 'active')
            .toList();
      }
      if (responses[1].statusCode == 200) {
        final d1 = jsonDecode(responses[1].body);
        _rawMaterials = d1 is List ? d1 : (d1['raw_materials'] ?? d1['results'] ?? []);
      }
      if (responses[2].statusCode == 200) {
        final d2 = jsonDecode(responses[2].body);
        _recentLedger = d2 is List ? d2 : (d2['transactions'] ?? d2['ledger'] ?? d2['results'] ?? []);
      }
      _syncDefaultSelection();
    } catch (_) {
      _error = 'Failed to load products and raw materials.';
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _syncDefaultSelection() {
    final list = _entityType == 'PRODUCT' ? _products : _rawMaterials;
    if (list.isNotEmpty) {
      _selectedEntityId = SafeParse.tryInt(list.first['id']);
    } else {
      _selectedEntityId = null;
    }
  }

  Future<void> _submit() async {
    if (_submitting || _selectedEntityId == null) return;
    final qty = double.tryParse(_qtyCtrl.text.trim()) ?? 0;
    if (qty <= 0) {
      setState(() => _error = 'Please enter a valid quantity greater than 0.');
      return;
    }
    setState(() {
      _submitting = true;
      _error = null;
      _successMsg = null;
    });
    try {
      final token = await SessionService().getAccessToken();
      final res = await ApiClient.post(
        Uri.parse('${AppConstants.apiBaseUrl}/api/inventory/stock-movement/'),
        headers: {'Authorization': 'Bearer $token', 'Content-Type': 'application/json'},
        body: jsonEncode({
          'movement_type': _movementType,
          'entity_type': _entityType,
          'entity_id': _selectedEntityId,
          'unit_mode': _unitMode,
          'quantity': qty,
          'reason': _movementType == 'STOCK_OUT' ? _reason : 'Stock Received',
          'supplier_name': _supplierCtrl.text.trim(),
          'reference': _refCtrl.text.trim(),
          'notes': _notesCtrl.text.trim(),
        }),
      );
      final data = jsonDecode(res.body);
      if (res.statusCode == 200 && data['success'] == true) {
        setState(() {
          _successMsg = data['message']?.toString() ?? 'Stock updated successfully.';
          _qtyCtrl.text = '1';
          _notesCtrl.clear();
        });
        _fetchItems();
      } else {
        setState(() => _error = data['error']?.toString() ?? data['message']?.toString() ?? 'Stock movement failed.');
      }
    } catch (_) {
      setState(() => _error = 'Network error while updating stock.');
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final items = _entityType == 'PRODUCT' ? _products : _rawMaterials;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Stock In / Out (Aaya / Gaya)'),
        backgroundColor: BrandColors.primaryBlue,
        foregroundColor: Colors.white,
        actions: [
          IconButton(onPressed: _fetchItems, icon: const Icon(Icons.refresh)),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: ChoiceChip(
                          label: const Center(child: Text('Product Aaya (In)', overflow: TextOverflow.ellipsis)),
                          selected: _movementType == 'STOCK_IN',
                          selectedColor: const Color(0xFFDCFCE7),
                          onSelected: (_) => setState(() => _movementType = 'STOCK_IN'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: ChoiceChip(
                          label: const Center(child: Text('Product Gaya (Out)', overflow: TextOverflow.ellipsis)),
                          selected: _movementType == 'STOCK_OUT',
                          selectedColor: const Color(0xFFFEE2E2),
                          onSelected: (_) => setState(() => _movementType = 'STOCK_OUT'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  if (_error != null)
                    Container(
                      padding: const EdgeInsets.all(12),
                      margin: const EdgeInsets.only(bottom: 12),
                      decoration: BoxDecoration(color: const Color(0xFFFEF2F2), borderRadius: BorderRadius.circular(12)),
                      child: Text(_error!, style: const TextStyle(color: Color(0xFFB91C1C), fontWeight: FontWeight.w600)),
                    ),
                  if (_successMsg != null)
                    Container(
                      padding: const EdgeInsets.all(12),
                      margin: const EdgeInsets.only(bottom: 12),
                      decoration: BoxDecoration(color: const Color(0xFFF0FDF4), borderRadius: BorderRadius.circular(12)),
                      child: Text(_successMsg!, style: const TextStyle(color: Color(0xFF15803D), fontWeight: FontWeight.w700)),
                    ),
                  DropdownButtonFormField<String>(
                    value: _entityType,
                    isExpanded: true,
                    decoration: const InputDecoration(labelText: 'Item Category', border: OutlineInputBorder()),
                    items: const [
                      DropdownMenuItem(value: 'PRODUCT', child: Text('Finished Product (Peti / Bottle)')),
                      DropdownMenuItem(value: 'RAW_MATERIAL', child: Text('Raw Material (Bottles / Caps / Labels)')),
                    ],
                    onChanged: (v) {
                      setState(() {
                        _entityType = v ?? 'PRODUCT';
                        _syncDefaultSelection();
                      });
                    },
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<int>(
                    value: _selectedEntityId,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: _entityType == 'PRODUCT' ? 'Select Product *' : 'Select Raw Material *',
                      border: const OutlineInputBorder(),
                    ),
                    items: items.map((it) {
                      final id = SafeParse.toInt(it['id']);
                      final name = it['name']?.toString() ?? '#$id';
                      final sku = it['sku']?.toString() ?? '';
                      final label = sku.isNotEmpty ? '$name ($sku)' : name;
                      return DropdownMenuItem<int>(
                        value: id,
                        child: Text(label, overflow: TextOverflow.ellipsis),
                      );
                    }).toList(),
                    onChanged: (v) => setState(() => _selectedEntityId = v),
                  ),
                  const SizedBox(height: 6),

                  if (_entityType == 'PRODUCT' && _selectedEntityId != null) (() {
                    final sel = _products.firstWhere((p) => SafeParse.tryInt(p['id']) == _selectedEntityId, orElse: () => <String, dynamic>{});
                    if (sel.isEmpty) return const SizedBox.shrink();
                    final upb = max(1, SafeParse.toInt(sel['units_per_case'] ?? sel['units_per_box'], 24));
                    final prevStock = SafeParse.toInt(sel['stock']);
                    final prevPeti = prevStock ~/ upb;
                    final prevLoose = prevStock % upb;

                    final qVal = double.tryParse(_qtyCtrl.text.trim()) ?? 0.0;
                    final movBottles = _unitMode == 'PETI' ? (qVal * upb).round() : qVal.round();
                    final newStock = _movementType == 'STOCK_IN' ? prevStock + movBottles : max(0, prevStock - movBottles);
                    final newPeti = newStock ~/ upb;
                    final newLoose = newStock % upb;

                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Current Stock: $prevPeti Peti ${prevLoose > 0 ? "+ $prevLoose Loose" : ""} ($prevStock Bottles @ $upb/Peti)',
                          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(0xFF475569)),
                        ),
                        const SizedBox(height: 12),
                        if (qVal > 0)
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: const Color(0xFFEEF2FF),
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: const Color(0xFFC7D2FE)),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    const Text('Movement Action:', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: Color(0xFF475569))),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        '${_movementType == 'STOCK_IN' ? '+' : '−'} $qVal ${_unitMode == 'PETI' ? 'Peti' : 'Bottles'} ($movBottles Bottles)',
                                        textAlign: TextAlign.right,
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w800,
                                          color: _movementType == 'STOCK_IN' ? const Color(0xFF15803D) : const Color(0xFFB91C1C),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 4),
                                Row(
                                  children: [
                                    const Text('Updated New Stock:', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: Color(0xFF1E1B4B))),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        '$newPeti Peti ${newLoose > 0 ? "+ $newLoose Loose" : ""} ($newStock Total Bottles)',
                                        textAlign: TextAlign.right,
                                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: Color(0xFF312E81)),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                      ],
                    );
                  })(),

                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _qtyCtrl,
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          decoration: const InputDecoration(labelText: 'Quantity *', border: OutlineInputBorder()),
                        ),
                      ),
                      if (_entityType == 'PRODUCT') ...[
                        const SizedBox(width: 10),
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            value: _unitMode,
                            isExpanded: true,
                            decoration: const InputDecoration(labelText: 'Unit', border: OutlineInputBorder()),
                            items: const [
                              DropdownMenuItem(value: 'PETI', child: Text('Peti / Box')),
                              DropdownMenuItem(value: 'UNIT', child: Text('Bottle / Unit')),
                            ],
                            onChanged: (v) => setState(() => _unitMode = v ?? 'PETI'),
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 12),
                  if (_movementType == 'STOCK_OUT') ...[
                    DropdownButtonFormField<String>(
                      value: _reason,
                      isExpanded: true,
                      decoration: const InputDecoration(labelText: 'Reason *', border: OutlineInputBorder()),
                      items: _reasons.map((r) => DropdownMenuItem(value: r, child: Text(r, overflow: TextOverflow.ellipsis))).toList(),
                      onChanged: (v) => setState(() => _reason = v ?? _reason),
                    ),
                    const SizedBox(height: 12),
                  ] else ...[
                    TextField(
                      controller: _supplierCtrl,
                      decoration: const InputDecoration(labelText: 'Supplier / Source (optional)', border: OutlineInputBorder()),
                    ),
                    const SizedBox(height: 12),
                  ],
                  TextField(
                    controller: _refCtrl,
                    decoration: const InputDecoration(labelText: 'Invoice / Reference # (optional)', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _notesCtrl,
                    maxLines: 2,
                    decoration: const InputDecoration(labelText: 'Notes', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 18),
                  SizedBox(
                    height: 50,
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: _movementType == 'STOCK_IN' ? const Color(0xFF15803D) : const Color(0xFFDC2626),
                        foregroundColor: Colors.white,
                      ),
                      onPressed: _submitting ? null : _submit,
                      icon: Icon(_movementType == 'STOCK_IN' ? Icons.add_circle_outline : Icons.remove_circle_outline),
                      label: Text(_submitting
                          ? 'Saving...'
                          : (_movementType == 'STOCK_IN' ? 'Confirm Stock In (Product Aaya)' : 'Confirm Stock Out (Product Gaya)')),
                    ),
                  ),
                  const SizedBox(height: 20),
                  const Text('Recent Stock Ledger (Today & History)', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                  const SizedBox(height: 8),
                  if (_recentLedger.isEmpty)
                    const Text('No stock ledger transactions recorded yet.', style: TextStyle(color: Colors.grey, fontSize: 12))
                  else
                    ..._recentLedger.take(15).map((tx) {
                      final m = tx is Map ? tx : {};
                      final qty = SafeParse.toDouble(m['quantity']);
                      final pos = qty >= 0;
                      return Card(
                        margin: const EdgeInsets.only(bottom: 8),
                        child: ListTile(
                          dense: true,
                          title: Text('${m['item_name'] ?? m['product_name'] ?? m['raw_material_name'] ?? 'Item'} (${m['transaction_type'] ?? ''})', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12.5)),
                          subtitle: Text('${m['notes'] ?? ''}\nBy ${m['actor_name'] ?? 'Admin'} • ${m['timestamp'] ?? ''}', style: const TextStyle(fontSize: 11)),
                          trailing: Text('${pos ? '+' : ''}${qty.toStringAsFixed(0)}', style: TextStyle(fontWeight: FontWeight.w800, color: pos ? const Color(0xFF15803D) : const Color(0xFFDC2626))),
                        ),
                      );
                    }),
                ],
              ),
            ),
    );
  }
}
