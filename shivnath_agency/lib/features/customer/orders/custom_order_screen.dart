import 'dart:convert';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import '../../../core/constants/app_constants.dart';
import '../../../core/services/api_client.dart';
import '../../../core/services/session_service.dart';
import '../../../core/theme/brand_colors.dart';
import 'customer_custom_requests_screen.dart';

class CustomOrderScreen extends StatefulWidget {
  const CustomOrderScreen({super.key});

  @override
  State<CustomOrderScreen> createState() => _CustomOrderScreenState();
}

class _CustomOrderScreenState extends State<CustomOrderScreen> {
  bool _loading = true;
  bool _submitting = false;
  String? _error;

  List<dynamic> _packages = [];
  List<String> _bottleSizes = ['200ml', '250ml', '500ml', '1000ml (1L)', '20L Jar'];
  List<String> _bottleTypes = ['Standard PET', 'Premium Clear PET', 'Embossed Custom PET'];
  List<String> _labelOptions = ['Waterproof Glossy Sticker', 'Matte Transparent Label', 'Shrink Sleeve Full Wrap'];
  List<String> _packagingOptions = ['Corrugated Master Carton (Peti)', 'Shrink Wrap Pack', 'Heavy Duty Export Box'];

  Map<String, dynamic>? _selectedPackage;
  String _selectedSize = '500ml';
  String _selectedType = 'Standard PET';
  String _selectedLabel = 'Waterproof Glossy Sticker';
  String _selectedPackaging = 'Corrugated Master Carton (Peti)';
  int _petiQty = 5;

  final _pkgNameCtrl = TextEditingController(text: 'Custom Branded Water Pack');
  final _printingCtrl = TextEditingController();
  final _instructionsCtrl = TextEditingController();
  final _addressCtrl = TextEditingController();
  final _cityCtrl = TextEditingController(text: 'Raipur');
  PlatformFile? _artworkFile;
  final String _idempotencyKey =
      'cust_req_${DateTime.now().millisecondsSinceEpoch}';

  @override
  void initState() {
    super.initState();
    _loadOptions();
  }

  @override
  void dispose() {
    _pkgNameCtrl.dispose();
    _printingCtrl.dispose();
    _instructionsCtrl.dispose();
    _addressCtrl.dispose();
    _cityCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadOptions() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final token = await SessionService().getAccessToken();
      if (token == null || token.isEmpty) {
        setState(() {
          _loading = false;
          _error = 'Please log in to place a Custom Package order.';
        });
        return;
      }
      final res = await ApiClient.get(
        Uri.parse('${AppConstants.apiBaseUrl}/api/orders/custom-package-options/'),
        headers: {'Authorization': 'Bearer $token'},
      );
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        setState(() {
          _packages = (data['packages'] as List?) ?? [];
          if (data['bottle_sizes'] is List && (data['bottle_sizes'] as List).isNotEmpty) {
            _bottleSizes = List<String>.from(data['bottle_sizes'].map((e) => e.toString()));
            _selectedSize = _bottleSizes.first;
          }
          if (data['bottle_types'] is List && (data['bottle_types'] as List).isNotEmpty) {
            _bottleTypes = List<String>.from(data['bottle_types'].map((e) => e.toString()));
            _selectedType = _bottleTypes.first;
          }
          if (data['label_options'] is List && (data['label_options'] as List).isNotEmpty) {
            _labelOptions = List<String>.from(data['label_options'].map((e) => e.toString()));
            _selectedLabel = _labelOptions.first;
          }
          if (data['packaging_options'] is List && (data['packaging_options'] as List).isNotEmpty) {
            _packagingOptions = List<String>.from(data['packaging_options'].map((e) => e.toString()));
            _selectedPackaging = _packagingOptions.first;
          }
          if (_packages.isNotEmpty) {
            _selectedPackage = Map<String, dynamic>.from(_packages.first);
          }
        });
      }
    } catch (e) {
      setState(() => _error = 'Failed to load custom package options.');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _pickArtwork() async {
    try {
      final result = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['png', 'jpg', 'jpeg', 'pdf'],
      );
      if (result != null && result.files.isNotEmpty) {
        setState(() => _artworkFile = result.files.first);
      }
    } catch (_) {}
  }

  Future<void> _submitCustomOrder() async {
    if (_submitting) return;
    if (_pkgNameCtrl.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please enter a Custom Package / Brand Name.')),
      );
      return;
    }
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      final token = await SessionService().getAccessToken();
      if (token == null || token.isEmpty) {
        setState(() => _error = 'Please log in first.');
        return;
      }
      final upb = (_selectedPackage?['units_per_peti'] as num?)?.toInt() ?? 24;
      final uri = Uri.parse('${AppConstants.apiBaseUrl}/api/orders/custom-order/');
      late http.Response res;

      if (_artworkFile != null && _artworkFile!.path != null) {
        final req = http.MultipartRequest('POST', uri);
        req.headers['Authorization'] = 'Bearer $token';
        if (_selectedPackage?['product_id'] != null) {
          req.fields['product_id'] = _selectedPackage!['product_id'].toString();
        }
        req.fields['idempotency_key'] = _idempotencyKey;
        req.fields['package_name'] = _pkgNameCtrl.text.trim();
        req.fields['bottle_size'] = _selectedSize;
        req.fields['bottle_type'] = _selectedType;
        req.fields['label_requirement'] = _selectedLabel;
        req.fields['packaging_type'] = _selectedPackaging;
        req.fields['units_per_peti'] = upb.toString();
        req.fields['peti_quantity'] = _petiQty.toString();
        req.fields['printing_requirement'] = _printingCtrl.text.trim();
        req.fields['special_instructions'] = _instructionsCtrl.text.trim();
        req.fields['delivery_address'] = _addressCtrl.text.trim();
        req.fields['city'] = _cityCtrl.text.trim();
        req.files.add(await http.MultipartFile.fromPath('reference_image', _artworkFile!.path!));
        final streamed = await req.send();
        res = await http.Response.fromStream(streamed);
      } else {
        res = await ApiClient.post(
          uri,
          headers: {
            'Authorization': 'Bearer $token',
            'Content-Type': 'application/json',
          },
          body: jsonEncode({
            if (_selectedPackage?['product_id'] != null) 'product_id': _selectedPackage!['product_id'],
            'idempotency_key': _idempotencyKey,
            'package_name': _pkgNameCtrl.text.trim(),
            'bottle_size': _selectedSize,
            'bottle_type': _selectedType,
            'label_requirement': _selectedLabel,
            'packaging_type': _selectedPackaging,
            'units_per_peti': upb,
            'peti_quantity': _petiQty,
            'printing_requirement': _printingCtrl.text.trim(),
            'special_instructions': _instructionsCtrl.text.trim(),
            'delivery_address': _addressCtrl.text.trim(),
            'city': _cityCtrl.text.trim(),
          }),
        );
      }

      final data = jsonDecode(res.body);
      if ((res.statusCode == 201 || res.statusCode == 200) && data['success'] == true) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: const Color(0xFF15803D),
            content: Text(data['message']?.toString() ?? 'Custom pack request submitted!'),
          ),
        );
        if (data['is_quotation_request'] == true) {
          final reqId = data['request_id'] as int?;
          Navigator.pushReplacement(
            context,
            MaterialPageRoute(
              builder: (_) => CustomerCustomRequestsScreen(initialRequestId: reqId),
            ),
          );
        } else {
          Navigator.pop(context, true);
        }
      } else {
        setState(() => _error = data['error']?.toString() ?? data['message']?.toString() ?? 'Submission failed.');
      }
    } catch (e) {
      setState(() => _error = 'Network error while submitting custom pack request.');
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final upb = (_selectedPackage?['units_per_peti'] as num?)?.toInt() ?? 24;
    final petiPrice = (_selectedPackage?['peti_price'] as num?)?.toDouble();
    final gstRate = (_selectedPackage?['gst_rate'] as num?)?.toDouble() ?? 0.0;
    final subtotal = petiPrice != null ? petiPrice * _petiQty : null;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Custom Package Request'),
        actions: [
          TextButton.icon(
            onPressed: () {
              Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const CustomerCustomRequestsScreen()),
              );
            },
            icon: const Icon(Icons.request_quote_outlined, size: 18, color: Colors.white),
            label: const Text('My Requests', style: TextStyle(color: Colors.white)),
          ),
        ],
        backgroundColor: BrandColors.primaryBlue,
        foregroundColor: Colors.white,
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: const Color(0xFFEEF2FF),
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: const Color(0xFFC7D2FE)),
                    ),
                    child: const Row(
                      children: [
                        Icon(Icons.workspace_premium_rounded, color: Color(0xFF4F46E5)),
                        SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            'Order custom branded water bottles in Peti / Box units. Tagged as CUSTOM across quotation, production & delivery.',
                            style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: Color(0xFF312E81)),
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(color: const Color(0xFFFEF2F2), borderRadius: BorderRadius.circular(12)),
                      child: Text(_error!, style: const TextStyle(color: Color(0xFFB91C1C), fontWeight: FontWeight.w600)),
                    ),
                  ],
                  const SizedBox(height: 16),
                  TextField(
                    controller: _pkgNameCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Custom Brand / Package Name *',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (_packages.isNotEmpty) ...[
                    DropdownButtonFormField<int>(
                      value: _selectedPackage?['product_id'] as int?,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Base Approved Package',
                        border: OutlineInputBorder(),
                      ),
                      items: _packages.map((p) {
                        final id = p['product_id'] as int;
                        final u = p['units_per_peti'] ?? 24;
                        return DropdownMenuItem<int>(
                          value: id,
                          child: Text('${p['name']} ($u bottles/Peti)'),
                        );
                      }).toList(),
                      onChanged: (val) {
                        final found = _packages.firstWhere((p) => p['product_id'] == val, orElse: () => null);
                        if (found != null) {
                          setState(() => _selectedPackage = Map<String, dynamic>.from(found));
                        }
                      },
                    ),
                    const SizedBox(height: 12),
                  ],
                  Row(
                    children: [
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          value: _selectedSize,
                          isExpanded: true,
                          decoration: const InputDecoration(labelText: 'Bottle Size', border: OutlineInputBorder()),
                          items: _bottleSizes.map((s) => DropdownMenuItem(value: s, child: Text(s))).toList(),
                          onChanged: (v) => setState(() => _selectedSize = v ?? _selectedSize),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          value: _selectedType,
                          isExpanded: true,
                          decoration: const InputDecoration(labelText: 'Bottle Type', border: OutlineInputBorder()),
                          items: _bottleTypes.map((s) => DropdownMenuItem(value: s, child: Text(s))).toList(),
                          onChanged: (v) => setState(() => _selectedType = v ?? _selectedType),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    value: _selectedLabel,
                    isExpanded: true,
                    decoration: const InputDecoration(labelText: 'Sticker / Label Option', border: OutlineInputBorder()),
                    items: _labelOptions.map((s) => DropdownMenuItem(value: s, child: Text(s))).toList(),
                    onChanged: (v) => setState(() => _selectedLabel = v ?? _selectedLabel),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    value: _selectedPackaging,
                    isExpanded: true,
                    decoration: const InputDecoration(labelText: 'Packaging Preference', border: OutlineInputBorder()),
                    items: _packagingOptions.map((s) => DropdownMenuItem(value: s, child: Text(s))).toList(),
                    onChanged: (v) => setState(() => _selectedPackaging = v ?? _selectedPackaging),
                  ),
                  const SizedBox(height: 14),
                  Container(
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
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            const Text('Quantity (Peti / Box)', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                            Text('${_petiQty * upb} bottles total', style: const TextStyle(fontSize: 12, color: Color(0xFF0284C7), fontWeight: FontWeight.w600)),
                          ],
                        ),
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            IconButton.outlined(
                              onPressed: _petiQty > 1 ? () => setState(() => _petiQty -= 1) : null,
                              icon: const Icon(Icons.remove),
                            ),
                            Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 16),
                              child: Text('$_petiQty Peti', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                            ),
                            IconButton.outlined(
                              onPressed: () => setState(() => _petiQty += 1),
                              icon: const Icon(Icons.add),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 8,
                          children: [1, 2, 3, 5, 10].map((q) {
                            final selected = _petiQty == q;
                            return ChoiceChip(
                              label: Text('$q Peti'),
                              selected: selected,
                              onSelected: (_) => setState(() => _petiQty = q),
                            );
                          }).toList(),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _printingCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Printing / Logo / Design Reference',
                      hintText: 'e.g. Gold foil logo on front + event date',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  OutlinedButton.icon(
                    onPressed: _pickArtwork,
                    icon: const Icon(Icons.upload_file_rounded),
                    label: Text(
                      _artworkFile != null
                          ? 'Artwork: ${_artworkFile!.name}'
                          : 'Attach Brand Logo / Artwork (Optional)',
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _instructionsCtrl,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      labelText: 'Special Instructions',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _cityCtrl,
                          decoration: const InputDecoration(labelText: 'City', border: OutlineInputBorder()),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        flex: 2,
                        child: TextField(
                          controller: _addressCtrl,
                          decoration: const InputDecoration(labelText: 'Delivery Address', border: OutlineInputBorder()),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF8FAFC),
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: const Color(0xFFE2E8F0)),
                    ),
                    child: subtotal != null
                        ? Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('Configured Rate: ₹${petiPrice!.toStringAsFixed(2)} / Peti ($upb bottles)', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600)),
                              const SizedBox(height: 4),
                              Text('Estimated Subtotal ($_petiQty Peti): ₹${subtotal.toStringAsFixed(2)} (+ ${gstRate.toStringAsFixed(0)}% GST if applicable)', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: Color(0xFF0F172A))),
                            ],
                          )
                        : const Text(
                            'Quotation Request: Pricing will be finalized and approved by Admin based on your custom specs.',
                            style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: Color(0xFFB45309)),
                          ),
                  ),
                  const SizedBox(height: 18),
                  SizedBox(
                    height: 52,
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF4F46E5),
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      onPressed: _submitting ? null : _submitCustomOrder,
                      icon: const Icon(Icons.send_rounded),
                      label: Text(
                        _submitting
                            ? 'Submitting...'
                            : subtotal == null
                                ? 'Submit Custom Pack Request ($_petiQty Peti)'
                                : 'Submit Custom Order ($_petiQty Peti)',
                      ),
                    ),
                  ),
                ],
              ),
            ),
    );
  }
}
