import 'dart:convert';
import 'package:http/http.dart' as http;
import '../constants/app_constants.dart';
import 'session_service.dart';

class GstConfigSnapshot {
  final bool gstEnabled;
  final double defaultGstRate;
  final double effectiveGstRate;
  final double cgstRate;
  final double sgstRate;
  final double igstRate;
  final bool isPriceInclusiveGst;
  final bool isDeliveryTaxable;
  final bool roundOffEnabled;
  final String stateName;
  final String stateCode;

  const GstConfigSnapshot({
    required this.gstEnabled,
    required this.defaultGstRate,
    required this.effectiveGstRate,
    required this.cgstRate,
    required this.sgstRate,
    required this.igstRate,
    required this.isPriceInclusiveGst,
    required this.isDeliveryTaxable,
    required this.roundOffEnabled,
    required this.stateName,
    required this.stateCode,
  });

  factory GstConfigSnapshot.fromJson(Map<String, dynamic> data) {
    final enabled = data['gst_enabled'] != false;
    final rawRate = double.tryParse((data['default_gst_rate'] ?? '').toString()) ??
        ((double.tryParse((data['cgst_rate'] ?? '0').toString()) ?? 0) +
            (double.tryParse((data['sgst_rate'] ?? '0').toString()) ?? 0));
    final effRate = enabled ? rawRate : 0.0;
    return GstConfigSnapshot(
      gstEnabled: enabled,
      defaultGstRate: rawRate,
      effectiveGstRate: effRate,
      cgstRate: double.tryParse((data['cgst_rate'] ?? (effRate / 2)).toString()) ?? (effRate / 2),
      sgstRate: double.tryParse((data['sgst_rate'] ?? (effRate / 2)).toString()) ?? (effRate / 2),
      igstRate: double.tryParse((data['igst_rate'] ?? effRate).toString()) ?? effRate,
      isPriceInclusiveGst: data['is_price_inclusive_gst'] == true,
      isDeliveryTaxable: data['is_delivery_taxable'] == true,
      roundOffEnabled: data['round_off_enabled'] == true,
      stateName: (data['state_name'] ?? 'Chhattisgarh').toString(),
      stateCode: (data['state_code'] ?? '22').toString(),
    );
  }
}

class GstConfigService {
  static final GstConfigService _instance = GstConfigService._internal();
  factory GstConfigService() => _instance;
  GstConfigService._internal();

  GstConfigSnapshot? _cached;

  void invalidate() {
    _cached = null;
  }

  Future<GstConfigSnapshot> getActiveConfig({bool forceRefresh = false}) async {
    if (!forceRefresh && _cached != null) {
      return _cached!;
    }
    try {
      final token = await SessionService().getAccessToken();
      final uri = Uri.parse('${AppConstants.apiBaseUrl}/api/billing/company-profile/');
      final res = await http.get(
        uri,
        headers: {
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
      ).timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        if (decoded is Map<String, dynamic>) {
          _cached = GstConfigSnapshot.fromJson(decoded);
          return _cached!;
        }
      }
    } catch (_) {}
    return const GstConfigSnapshot(
      gstEnabled: true,
      defaultGstRate: 18.0,
      effectiveGstRate: 18.0,
      cgstRate: 9.0,
      sgstRate: 9.0,
      igstRate: 18.0,
      isPriceInclusiveGst: true,
      isDeliveryTaxable: false,
      roundOffEnabled: false,
      stateName: 'Chhattisgarh',
      stateCode: '22',
    );
  }
}
