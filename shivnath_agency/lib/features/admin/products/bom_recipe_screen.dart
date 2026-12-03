import 'package:flutter/material.dart';

import '../../../core/repositories/inventory_repository.dart';
import '../../../core/repositories/product_repository.dart';
import '../../../models/product_model.dart';

/// Super Admin BOM (Bill of Materials) Recipe & Master Pricing Editor
/// Controls the exact formula for the 5 official variants,
/// assigns raw materials required per unit, and manages wholesale pricing.
class BomRecipeScreen extends StatefulWidget {
  const BomRecipeScreen({super.key});

  @override
  State<BomRecipeScreen> createState() => _BomRecipeScreenState();
}

class _BomRecipeScreenState extends State<BomRecipeScreen>
    with SingleTickerProviderStateMixin {
  late TabController _tabController;
  final InventoryRepository _invService = InventoryRepository();
  final ProductRepository _productRepository = ProductRepository();

  bool _loading = false;
  String? _error;

  List<ProductModel> _products = [];
  List<Map<String, dynamic>> _rawMaterials = [];
  ProductModel? _selectedProduct;

  Map<String, dynamic>? _currentBOM;
  List<Map<String, dynamic>> _bomItems = [];

  int get _selectedProductId => int.tryParse(_selectedProduct?.id ?? '0') ?? 0;

  // Controllers for Pricing & Thresholds
  final wholesalePriceCtrl = TextEditingController();
  final retailMrpCtrl = TextEditingController();
  final moqCtrl = TextEditingController();
  final thresholdCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
    _loadInitialData();
  }

  @override
  void dispose() {
    _tabController.dispose();
    wholesalePriceCtrl.dispose();
    retailMrpCtrl.dispose();
    moqCtrl.dispose();
    thresholdCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadInitialData() async {
    if (!mounted) return;
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      // 1. Load active products
      await _productRepository.getProducts(activeOnly: true, status: 'Active');
      final activeList = ProductRepository.cachedProducts.where((p) => p.status.toLowerCase() == 'active').toList();
      const officialSkus = {'SHV-200', 'SHV-250', 'SHV-500', 'SHV-1L', 'SHV-20L'};
      final Map<String, ProductModel> uniqueMap = {};
      for (final p in activeList) {
        final sku = p.sku.toUpperCase();
        if (officialSkus.contains(sku) && !uniqueMap.containsKey(sku)) {
          uniqueMap[sku] = p;
        }
      }
      final List<ProductModel> filteredList = uniqueMap.values.toList();
      const skuRank = {
        'SHV-200': 1,
        'SHV-250': 2,
        'SHV-500': 3,
        'SHV-1L': 4,
        'SHV-20L': 5,
      };
      filteredList.sort((a, b) {
        final rA = skuRank[a.sku.toUpperCase()] ?? 99;
        final rB = skuRank[b.sku.toUpperCase()] ?? 99;
        return rA.compareTo(rB);
      });
      _products = filteredList.isNotEmpty ? filteredList : activeList;

      // 2. Load raw materials
      final rmRes = await _invService.getRawMaterials();
      if (rmRes['success'] == true && rmRes['data'] is List) {
        _rawMaterials = List<Map<String, dynamic>>.from(rmRes['data']);
      } else if (rmRes['success'] == true &&
          rmRes['data'] is Map &&
          rmRes['data']['results'] is List) {
        _rawMaterials =
            List<Map<String, dynamic>>.from(rmRes['data']['results']);
      }
      if (_rawMaterials.isEmpty) {
        _rawMaterials = _getDefaultRawMaterials();
      }

      if (_products.isNotEmpty) {
        _selectedProduct = _products.first;
        await _loadBOMForProduct(_selectedProductId);
      }
    } catch (e) {
      _error = 'Failed to load BOM master data: $e';
    }

    if (mounted) setState(() => _loading = false);
  }

  Future<void> _loadBOMForProduct(int productId) async {
    try {
      final res = await _invService.getProductBOM(productId);
      if (res['success'] == true && res['data'] != null) {
        final decoded = res['data'];
        final bomMap = (decoded is Map && decoded['bom'] is Map)
            ? decoded['bom'] as Map<String, dynamic>
            : (decoded is Map && decoded['data'] is Map)
            ? decoded['data'] as Map<String, dynamic>
            : (decoded is Map)
            ? Map<String, dynamic>.from(decoded)
            : <String, dynamic>{};

        _currentBOM = bomMap;

        // If raw_materials_available is present, merge into _rawMaterials
        if (decoded is Map && decoded['raw_materials_available'] is List) {
          final list = List<Map<String, dynamic>>.from(
            decoded['raw_materials_available'],
          );
          if (list.isNotEmpty) {
            _rawMaterials = list;
          }
        }

        final rawItems =
            bomMap['items'] ?? (decoded is Map ? decoded['items'] : null);
        if (rawItems is List && rawItems.isNotEmpty) {
          final safeItems = <Map<String, dynamic>>[];
          for (final it in rawItems) {
            if (it is Map<String, dynamic>) {
              safeItems.add(it);
            } else if (it is Map) {
              safeItems.add(Map<String, dynamic>.from(it));
            }
          }
          _bomItems = safeItems.isNotEmpty
              ? safeItems
              : _getFallbackBOMItems(_selectedProduct?.name ?? '');
        } else {
          _bomItems = _getFallbackBOMItems(_selectedProduct?.name ?? '');
        }

        final pricing =
            bomMap['pricing'] as Map<String, dynamic>? ??
            (decoded is Map
                ? decoded['pricing'] as Map<String, dynamic>?
                : null);
        final defaultPrice = _selectedProduct?.price ?? 12.0;
        wholesalePriceCtrl.text =
            pricing?['dealer_wholesale_price']?.toString() ??
            defaultPrice.toStringAsFixed(2);
        retailMrpCtrl.text =
            pricing?['retail_mrp']?.toString() ??
            (defaultPrice * 1.5).toStringAsFixed(2);
        moqCtrl.text =
            pricing?['minimum_order_quantity_cases']?.toString() ?? '10';
        thresholdCtrl.text =
            bomMap['minimum_stock_threshold']?.toString() ?? '500';
      } else {
        _bomItems = _getFallbackBOMItems(_selectedProduct?.name ?? '');
      }
    } catch (e) {
      debugPrint('Error loading BOM: $e');
      _bomItems = _getFallbackBOMItems(_selectedProduct?.name ?? '');
    }
    if (mounted) setState(() {});
  }

  List<Map<String, dynamic>> _getFallbackBOMItems(String productName) {
    final is1L = productName.contains('1') || productName.contains('1000');
    final is20L = productName.contains('20');
    final is200 = productName.contains('200');

    if (is20L) {
      return [
        {
          'id': 101,
          'raw_material_name': 'Processed RO Drinking Water',
          'raw_material_sku': 'RM-WAT-RAW',
          'raw_material_category': 'Water',
          'quantity_required_per_unit': '20.00',
          'raw_material_unit': 'L',
          'unit_cost_snapshot': '0.08',
          'calculated_cost_per_unit': '1.60',
        },
        {
          'id': 102,
          'raw_material_name': 'Non-Spill Jar Cap 55mm',
          'raw_material_sku': 'RM-CAP-55MM',
          'raw_material_category': 'Cap',
          'quantity_required_per_unit': '1.00',
          'raw_material_unit': 'pcs',
          'unit_cost_snapshot': '2.40',
          'calculated_cost_per_unit': '2.40',
        },
        {
          'id': 103,
          'raw_material_name': 'Jar Neck & Hologram Seal Label',
          'raw_material_sku': 'RM-LBL-JAR',
          'raw_material_category': 'Label',
          'quantity_required_per_unit': '1.00',
          'raw_material_unit': 'pcs',
          'unit_cost_snapshot': '1.10',
          'calculated_cost_per_unit': '1.10',
        },
      ];
    }

    final waterL = is1L ? '1.00' : (is200 ? '0.20' : '0.50');
    final waterCost = is1L ? '0.08' : (is200 ? '0.02' : '0.04');
    final preformCost = is1L ? '1.80' : (is200 ? '0.90' : '1.35');
    final preformSku = is1L
        ? 'RM-PRF-1000'
        : (is200 ? 'RM-PRF-200' : 'RM-PRF-500');
    final preformName = is1L
        ? 'PET Preform 1000ml (28g)'
        : (is200 ? 'PET Preform 200ml (9.5g)' : 'PET Preform 500ml (14.5g)');

    return [
      {
        'id': 201,
        'raw_material_name': 'Processed RO Drinking Water',
        'raw_material_sku': 'RM-WAT-RAW',
        'raw_material_category': 'Water',
        'quantity_required_per_unit': waterL,
        'raw_material_unit': 'L',
        'unit_cost_snapshot': '0.08',
        'calculated_cost_per_unit': waterCost,
      },
      {
        'id': 202,
        'raw_material_name': preformName,
        'raw_material_sku': preformSku,
        'raw_material_category': 'Preform',
        'quantity_required_per_unit': '1.00',
        'raw_material_unit': 'pcs',
        'unit_cost_snapshot': preformCost,
        'calculated_cost_per_unit': preformCost,
      },
      {
        'id': 203,
        'raw_material_name': '28mm Tamper Evident Bottle Cap',
        'raw_material_sku': 'RM-CAP-28MM',
        'raw_material_category': 'Cap',
        'quantity_required_per_unit': '1.00',
        'raw_material_unit': 'pcs',
        'unit_cost_snapshot': '0.35',
        'calculated_cost_per_unit': '0.35',
      },
      {
        'id': 204,
        'raw_material_name': 'BOPP Metallized Glossy Label',
        'raw_material_sku': is1L
            ? 'RM-LBL-1000'
            : (is200 ? 'RM-LBL-200' : 'RM-LBL-500'),
        'raw_material_category': 'Label',
        'quantity_required_per_unit': '1.00',
        'raw_material_unit': 'pcs',
        'unit_cost_snapshot': is1L ? '0.38' : (is200 ? '0.22' : '0.30'),
        'calculated_cost_per_unit': is1L ? '0.38' : (is200 ? '0.22' : '0.30'),
      },
      {
        'id': 205,
        'raw_material_name': is1L
            ? 'Outer Master Box (12 Bottles)'
            : 'Outer Master Box (24 Bottles)',
        'raw_material_sku': is1L ? 'RM-BOX-12' : 'RM-BOX-24',
        'raw_material_category': 'Box',
        'quantity_required_per_unit': is1L ? '0.0833' : '0.0417',
        'raw_material_unit': 'box',
        'unit_cost_snapshot': is1L ? '11.00' : '14.50',
        'calculated_cost_per_unit': is1L ? '0.92' : '0.60',
      },
    ];
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text(
          'BOM Recipe Master & Pricing',
          style: TextStyle(
            fontSize: 18,
            fontWeight: FontWeight.w800,
            color: Color(0xFF0F172A),
          ),
        ),
        backgroundColor: Colors.white,
        elevation: 0.5,
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh_rounded, color: Color(0xFF0284C7)),
            onPressed: _loadInitialData,
            tooltip: 'Refresh',
          ),
        ],
        bottom: TabBar(
          controller: _tabController,
          isScrollable: true,
          tabAlignment: TabAlignment.start,
          labelColor: const Color(0xFF0284C7),
          unselectedLabelColor: const Color(0xFF64748B),
          indicatorColor: const Color(0xFF0284C7),
          labelStyle: const TextStyle(
            fontWeight: FontWeight.w700,
            fontSize: 13,
          ),
          tabs: const [
            Tab(text: 'BOM Formula (Raw Materials)'),
            Tab(text: 'Master Pricing & Stock Rules'),
          ],
        ),
      ),
      body: _loading
          ? const Center(
              child: CircularProgressIndicator(color: Color(0xFF0284C7)),
            )
          : _error != null
          ? Center(child: Text(_error!))
          : Column(
              children: [
                _buildProductSelectorHeader(),
                Expanded(
                  child: TabBarView(
                    controller: _tabController,
                    children: [_buildBOMFormulaTab(), _buildPricingTab()],
                  ),
                ),
              ],
            ),
    );
  }

  Widget _buildProductSelectorHeader() {
    return Container(
      color: Colors.white,
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
      child: Row(
        children: [
          const Text(
            'Finished Product:',
            style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: DropdownButtonFormField<ProductModel>(
              initialValue:
                  (_selectedProduct != null &&
                      _products.contains(_selectedProduct))
                  ? _selectedProduct
                  : (_products.isNotEmpty ? _products.first : null),
              isExpanded: true,
              decoration: const InputDecoration(
                isDense: true,
                contentPadding: EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 10,
                ),
                border: OutlineInputBorder(),
              ),
              items: _products.map((p) {
                final skuUpper = p.sku.trim().toUpperCase();
                const canonicalSizes = {
                  'SHV-200': '200 ML',
                  'SHV-250': '250 ML',
                  'SHV-500': '500 ML',
                  'SHV-1L': '1 Litre',
                  'SHV-20L': '20 Litre Jar',
                };
                final displayTitle = canonicalSizes.containsKey(skuUpper)
                    ? '${canonicalSizes[skuUpper]} — ${p.sku.trim()}'
                    : (p.size.isNotEmpty && p.sku.isNotEmpty
                        ? '${p.size} — ${p.sku}'
                        : (p.sku.isNotEmpty ? '${p.name} — ${p.sku}' : '${p.name} (${p.size})'));
                return DropdownMenuItem<ProductModel>(
                  value: p,
                  child: Text(
                    displayTitle,
                    overflow: TextOverflow.ellipsis,
                    maxLines: 1,
                    style: const TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 13,
                    ),
                  ),
                );
              }).toList(),
              onChanged: (val) {
                if (val != null) {
                  setState(() => _selectedProduct = val);
                  _loadBOMForProduct(int.tryParse(val.id) ?? 0);
                }
              },
            ),
          ),
        ],
      ),
    );
  }

  // =========================================================================
  // TAB 1: BOM FORMULA
  // =========================================================================

  Widget _buildBOMFormulaTab() {
    double totalUnitCost =
        double.tryParse(
          (_currentBOM?['total_production_cost_per_unit'] ??
                      _currentBOM?['estimated_unit_cost'])
                  ?.toString() ??
              '0',
        ) ??
        0.0;
    if (totalUnitCost <= 0 && _bomItems.isNotEmpty) {
      totalUnitCost = _bomItems.fold<double>(
        0.0,
        (sum, itm) =>
            sum +
            (double.tryParse(
                  (itm['calculated_cost_per_unit'] ?? itm['cost_basis'])
                          ?.toString() ??
                      '0',
                ) ??
                0.0),
      );
    }

    return ListView(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      children: [
        // Modern Clean Unit Cost Summary Card (No giant solid blue box)
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: const Color(0xFFE2E8F0)),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.03),
                blurRadius: 8,
                offset: const Offset(0, 2),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF0F9FF),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const Icon(
                      Icons.calculate_rounded,
                      color: Color(0xFF0284C7),
                      size: 22,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Estimated Production Cost',
                          style: TextStyle(
                            color: Color(0xFF64748B),
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '₹${totalUnitCost.toStringAsFixed(2)} / unit',
                          style: const TextStyle(
                            color: Color(0xFF0F172A),
                            fontSize: 20,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ],
                    ),
                  ),
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF0284C7),
                      foregroundColor: Colors.white,
                      elevation: 0,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(8),
                      ),
                    ),
                    icon: const Icon(Icons.add_rounded, size: 16),
                    label: const Text(
                      'Add Material',
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        fontSize: 12,
                      ),
                    ),
                    onPressed: _openAddBOMItemDialog,
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),

        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            const Text(
              'Recipe Ingredients (BOM):',
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w800,
                color: Color(0xFF0F172A),
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              decoration: BoxDecoration(
                color: const Color(0xFFE0F2FE),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                '${_bomItems.length} Materials',
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF0284C7),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),

        if (_bomItems.isEmpty)
          Container(
            padding: const EdgeInsets.all(28),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFFE2E8F0)),
            ),
            child: const Center(
              child: Text(
                'No raw materials mapped to this finished product.\nTap "+ Add Material" to define BOM.',
                textAlign: TextAlign.center,
                style: TextStyle(color: Color(0xFF64748B)),
              ),
            ),
          )
        else
          // Clean Vertical Cards (No horizontal scrolling)
          ..._bomItems.map((item) {
            final id = (item['id'] is int)
                ? (item['id'] as int)
                : (int.tryParse(item['id']?.toString() ?? '0') ?? 0);

            final rawMat = (item['raw_material'] is Map)
                ? item['raw_material'] as Map<String, dynamic>
                : null;
            final rawMatId = (item['raw_material'] is int)
                ? item['raw_material'] as int
                : int.tryParse(item['raw_material']?.toString() ?? '');
            final matchedRm = (rawMatId != null)
                ? _rawMaterials.firstWhere(
                    (rm) => rm['id'] == rawMatId,
                    orElse: () => <String, dynamic>{},
                  )
                : <String, dynamic>{};

            final rmName =
                item['raw_material_name']?.toString() ??
                rawMat?['name']?.toString() ??
                (matchedRm['name']?.toString()) ??
                'Material';
            final rmSku =
                item['raw_material_sku']?.toString() ??
                rawMat?['sku']?.toString() ??
                ((matchedRm['code'] ?? matchedRm['sku'])?.toString()) ??
                '';
            final rmCategory =
                (item['raw_material_category'] ??
                        rawMat?['category'] ??
                        (matchedRm['category']) ??
                        '')
                    .toString();
            final qtyReq =
                (item['quantity_required_per_unit'] ??
                        item['quantity_required'])
                    ?.toString() ??
                '1';
            final uom =
                item['raw_material_unit']?.toString() ??
                item['unit_of_measure']?.toString() ??
                rawMat?['unit_of_measure']?.toString() ??
                (matchedRm['unit_of_measure']?.toString()) ??
                'pcs';
            final unitCost =
                double.tryParse(
                  (item['unit_cost_snapshot'] ??
                              item['unit_cost'] ??
                              (matchedRm['unit_cost']))
                          ?.toString() ??
                      '0',
                ) ??
                0.0;
            final costBasis =
                double.tryParse(
                  (item['calculated_cost_per_unit'] ?? item['cost_basis'])
                          ?.toString() ??
                      '0',
                ) ??
                (unitCost * (double.tryParse(qtyReq) ?? 1.0));

            Color catColor = const Color(0xFF0284C7);
            Color catBg = const Color(0xFFF0F9FF);
            if (rmCategory.toLowerCase().contains('cap')) {
              catColor = const Color(0xFF7C3AED);
              catBg = const Color(0xFFF5F3FF);
            } else if (rmCategory.toLowerCase().contains('label')) {
              catColor = const Color(0xFFD97706);
              catBg = const Color(0xFFFFFBEB);
            } else if (rmCategory.toLowerCase().contains('box')) {
              catColor = const Color(0xFF059669);
              catBg = const Color(0xFFECFDF5);
            }

            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFFE2E8F0)),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.02),
                    blurRadius: 4,
                    offset: const Offset(0, 1),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              rmName,
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 13.5,
                                color: Color(0xFF0F172A),
                              ),
                            ),
                            if (rmSku.isNotEmpty)
                              Padding(
                                padding: const EdgeInsets.only(top: 2),
                                child: Text(
                                  rmSku,
                                  style: const TextStyle(
                                    fontSize: 11,
                                    color: Color(0xFF64748B),
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                      if (rmCategory.isNotEmpty)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: catBg,
                            borderRadius: BorderRadius.circular(6),
                            border: Border.all(
                              color: catColor.withValues(alpha: 0.2),
                            ),
                          ),
                          child: Text(
                            rmCategory.toUpperCase(),
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w700,
                              color: catColor,
                            ),
                          ),
                        ),
                      const SizedBox(width: 4),
                      IconButton(
                        constraints: const BoxConstraints(),
                        padding: const EdgeInsets.all(4),
                        icon: const Icon(
                          Icons.delete_outline_rounded,
                          color: Color(0xFFEF4444),
                          size: 18,
                        ),
                        onPressed: () => _deleteBOMItem(id),
                        tooltip: 'Remove',
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF8FAFC),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'QTY / UNIT',
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w600,
                                color: Color(0xFF64748B),
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '$qtyReq $uom',
                              style: const TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                                color: Color(0xFF1E293B),
                              ),
                            ),
                          ],
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.center,
                          children: [
                            const Text(
                              'UNIT COST',
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w600,
                                color: Color(0xFF64748B),
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '₹${unitCost.toStringAsFixed(2)}',
                              style: const TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                                color: Color(0xFF334155),
                              ),
                            ),
                          ],
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            const Text(
                              'COST BASIS',
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w600,
                                color: Color(0xFF64748B),
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '₹${costBasis.toStringAsFixed(2)}',
                              style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w800,
                                color: Color(0xFF0284C7),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            );
          }),
      ],
    );
  }

  void _openAddBOMItemDialog() {
    if (_selectedProduct == null) return;

    if (_rawMaterials.isEmpty) {
      _rawMaterials = _getDefaultRawMaterials();
    }

    int? selectedRawMaterialId = _rawMaterials.isNotEmpty
        ? int.tryParse(_rawMaterials.first['id']?.toString() ?? '')
        : null;
    final qtyCtrl = TextEditingController(text: '1.0');
    final costCtrl = TextEditingController(
      text: _rawMaterials.isNotEmpty
          ? (_rawMaterials.first['unit_cost']?.toString() ?? '0.00')
          : '0.00',
    );
    bool isSaving = false;

    showDialog(
      context: context,
      builder: (dlgCtx) => StatefulBuilder(
        builder: (context, setDlgState) {
          return AlertDialog(
            actionsOverflowDirection: VerticalDirection.down,
            actionsOverflowButtonSpacing: 8,
            title: const Text('Add Raw Material to Recipe'),
            content: ConstrainedBox(
              constraints: BoxConstraints(
                maxWidth: 450,
                maxHeight: MediaQuery.of(context).size.height * 0.75,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    DropdownButtonFormField<int>(
                      initialValue: selectedRawMaterialId,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Select Raw Material *',
                        border: OutlineInputBorder(),
                      ),
                      items: _rawMaterials.map((rm) {
                        final id = int.tryParse(rm['id']?.toString() ?? '') ?? 0;
                        final name = rm['name']?.toString() ?? 'Material';
                        final code = rm['sku']?.toString() ?? rm['code']?.toString() ?? '';
                        final uom = rm['unit_of_measure']?.toString() ?? rm['unit']?.toString() ?? 'unit';
                        final cost = rm['unit_cost']?.toString() ?? '0.00';
                        return DropdownMenuItem<int>(
                          value: id,
                          child: Text(
                            '$name ($code) - ₹$cost/$uom',
                            overflow: TextOverflow.ellipsis,
                            maxLines: 1,
                          ),
                        );
                      }).toList(),
                      onChanged: (val) {
                        if (val == null) return;
                        setDlgState(() {
                          selectedRawMaterialId = val;
                          final match = _rawMaterials.firstWhere(
                            (r) => (int.tryParse(r['id']?.toString() ?? '') ?? 0) == val,
                            orElse: () => {},
                          );
                          if (match.isNotEmpty) {
                            costCtrl.text = match['unit_cost']?.toString() ?? '0.00';
                          }
                        });
                      },
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: qtyCtrl,
                      keyboardType: const TextInputType.numberWithOptions(
                        decimal: true,
                      ),
                      decoration: const InputDecoration(
                        labelText: 'Quantity Required (per finished unit) *',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: costCtrl,
                      keyboardType: const TextInputType.numberWithOptions(
                        decimal: true,
                      ),
                      decoration: const InputDecoration(
                        labelText: 'Cost Basis per unit (INR)',
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(dlgCtx),
                child: const Text('Cancel'),
              ),
              ElevatedButton(
                onPressed: isSaving
                    ? null
                    : () async {
                        if (selectedRawMaterialId == null || selectedRawMaterialId == 0) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text('Please select a raw material.'),
                              backgroundColor: Colors.red,
                            ),
                          );
                          return;
                        }
                        final qty = double.tryParse(qtyCtrl.text.trim()) ?? 1.0;
                        final cost = double.tryParse(costCtrl.text.trim()) ?? 0.0;

                        setDlgState(() => isSaving = true);
                        final res = await _invService
                            .addProductBOMItem(_selectedProductId, {
                              'raw_material_id': selectedRawMaterialId,
                              'raw_material': selectedRawMaterialId,
                              'quantity_required': qty,
                              'quantity_required_per_unit': qty,
                              'cost_basis': cost,
                              'unit_cost_snapshot': cost,
                            });
                        setDlgState(() => isSaving = false);

                        if (res['success'] == true) {
                          if (mounted) {
                            Navigator.pop(dlgCtx);
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text('Raw material added to BOM recipe!'),
                                backgroundColor: Colors.green,
                              ),
                            );
                            _loadBOMForProduct(_selectedProductId);
                          }
                        } else {
                          if (mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: Text(
                                  res['message']?.toString() ??
                                      'Failed to add raw material. Please check values.',
                                ),
                                backgroundColor: Colors.red,
                              ),
                            );
                          }
                        }
                      },
                child: isSaving
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('Add to BOM'),
              ),
            ],
          );
        },
      ),
    );
  }

  Future<void> _deleteBOMItem(int itemId) async {
    if (_selectedProduct == null) return;
    final res = await _invService.deleteProductBOMItem(
      _selectedProductId,
      itemId,
    );
    if (res['success'] == true) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Raw material removed from BOM!'),
          backgroundColor: Colors.green,
        ),
      );
      _loadBOMForProduct(_selectedProductId);
    }
  }

  // =========================================================================
  // TAB 2: PRICING & SAFETY STOCK THRESHOLD
  // =========================================================================

  Widget _buildPricingTab() {
    return ListView(
      padding: const EdgeInsets.all(18),
      children: [
        Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(16),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.04),
                blurRadius: 8,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(
                    Icons.monetization_on_outlined,
                    color: Color(0xFF0284C7),
                  ),
                  SizedBox(width: 8),
                  Text(
                    'Master Pricing Rules',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              TextField(
                controller: wholesalePriceCtrl,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: const InputDecoration(
                  labelText:
                      'Wholesale Transfer Price to Franchises (INR per unit) *',
                  border: OutlineInputBorder(),
                  prefixIcon: Icon(Icons.storefront_outlined),
                ),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: retailMrpCtrl,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: const InputDecoration(
                  labelText: 'Retail MRP (INR per unit) *',
                  border: OutlineInputBorder(),
                  prefixIcon: Icon(Icons.local_offer_outlined),
                ),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: moqCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: 'Minimum Order Quantity (Cases) *',
                  border: OutlineInputBorder(),
                  prefixIcon: Icon(Icons.layers_outlined),
                ),
              ),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF0284C7),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 12),
                  ),
                  icon: const Icon(Icons.save_rounded),
                  label: const Text(
                    'Update Pricing Rules',
                    style: TextStyle(fontWeight: FontWeight.w700),
                  ),
                  onPressed: _savePricing,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 18),

        Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(16),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.04),
                blurRadius: 8,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(
                    Icons.notifications_active_outlined,
                    color: Colors.orange,
                  ),
                  SizedBox(width: 8),
                  Text(
                    'Safety Stock Thresholds',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              const Text(
                'When central plant stock falls below this threshold, automatic background alerts trigger to notify plant admins.',
                style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: thresholdCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: 'Minimum Safety Stock Alert (Units) *',
                  border: OutlineInputBorder(),
                  prefixIcon: Icon(Icons.warning_amber_rounded),
                ),
              ),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: Colors.orange.shade800,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 12),
                  ),
                  icon: const Icon(Icons.shield_outlined),
                  label: const Text(
                    'Save Stock Threshold',
                    style: TextStyle(fontWeight: FontWeight.w700),
                  ),
                  onPressed: _saveThreshold,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Future<void> _savePricing() async {
    if (_selectedProduct == null) return;
    final wp = double.tryParse(wholesalePriceCtrl.text.trim()) ?? 0.0;
    final mrp = double.tryParse(retailMrpCtrl.text.trim()) ?? 0.0;
    final moq = int.tryParse(moqCtrl.text.trim()) ?? 10;

    final res = await _invService.updateProductPricing(_selectedProductId, {
      'dealer_wholesale_price': wp,
      'retail_mrp': mrp,
      'minimum_order_quantity_cases': moq,
    });

    if (res['success'] == true) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Pricing rules updated!'),
          backgroundColor: Colors.green,
        ),
      );
    }
  }

  Future<void> _saveThreshold() async {
    if (_selectedProduct == null) return;
    final th = int.tryParse(thresholdCtrl.text.trim()) ?? 500;

    final res = await _invService.updateProductStockThreshold(
      _selectedProductId,
      {'minimum_stock_threshold': th},
    );

    if (res['success'] == true) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Stock threshold saved!'),
          backgroundColor: Colors.green,
        ),
      );
    }
  }

  List<Map<String, dynamic>> _getDefaultRawMaterials() {
    return [
      {'id': 1, 'name': '200ml Pet Bottle', 'code': 'RM-BOT-200ML', 'unit_cost': '1.20', 'unit_of_measure': 'pcs'},
      {'id': 2, 'name': '250ml Pet Bottle', 'code': 'RM-BOT-250ML', 'unit_cost': '1.35', 'unit_of_measure': 'pcs'},
      {'id': 3, 'name': '500ml Pet Bottle', 'code': 'RM-BOT-500ML', 'unit_cost': '1.80', 'unit_of_measure': 'pcs'},
      {'id': 4, 'name': '1 Litre Pet Bottle', 'code': 'RM-BOT-1000ML', 'unit_cost': '2.50', 'unit_of_measure': 'pcs'},
      {'id': 5, 'name': '20 Litre Water Jar', 'code': 'RM-JAR-20L', 'unit_cost': '85.00', 'unit_of_measure': 'pcs'},
      {'id': 6, 'name': '28mm Bottle Cap', 'code': 'RM-CAP-28MM', 'unit_cost': '0.45', 'unit_of_measure': 'pcs'},
      {'id': 7, 'name': 'Pet Preform 20g', 'code': 'RM-PRF-20G', 'unit_cost': '0.95', 'unit_of_measure': 'pcs'},
      {'id': 8, 'name': 'Product Brand Label', 'code': 'RM-LBL-ROLL', 'unit_cost': '0.30', 'unit_of_measure': 'pcs'},
      {'id': 9, 'name': 'Corrugated Packaging Box', 'code': 'RM-BOX-STD', 'unit_cost': '12.00', 'unit_of_measure': 'pcs'},
      {'id': 10, 'name': 'Water Minerals', 'code': 'RM-CHM-MIN', 'unit_cost': '0.15', 'unit_of_measure': 'kg'},
      {'id': 11, 'name': 'Raw Water Feed', 'code': 'RM-WAT-RAW', 'unit_cost': '0.05', 'unit_of_measure': 'liters'},
    ];
  }
}
