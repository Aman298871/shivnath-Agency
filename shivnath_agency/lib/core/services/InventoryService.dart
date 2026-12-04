import 'dart:convert';

import 'package:http/http.dart' as http;
import '../constants/app_constants.dart';
import 'api_client.dart';
import 'session_service.dart';


class InventoryService {
  static String get baseUrl => AppConstants.apiBaseUrl;

  final SessionService _sessionService =
      SessionService();


  Future<Map<String, String>> _headers() async {
    final token =
        await _sessionService.getAccessToken();

    return {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      if (token != null && token.isNotEmpty)
        'Authorization': 'Bearer $token',
    };
  }

  // =====================================================
  // GET ALL ITEMS
  // =====================================================

  Future<Map<String, dynamic>> getItems({
    String? search,
    String? type,
  }) async {
    try {
      final queryParameters = <String, String>{};

      if (search != null && search.trim().isNotEmpty) {
        queryParameters['search'] = search.trim();
      }

      if (type != null &&
          type.trim().isNotEmpty &&
          type != 'All') {
        queryParameters['type'] = _typeToApi(type);
      }

      final uri = Uri.parse(
        '$baseUrl/api/inventory/items/',
      ).replace(
        queryParameters:
            queryParameters.isEmpty ? null : queryParameters,
      );

      final response = await ApiClient.get(
        uri,
        headers: await _headers(),
      );

      return _decodeResponse(response);
    } catch (e) {
      return {
        'success': false,
        'message': 'Server unavailable. Please start the backend and try again.',
      };
    }
  }

  // =====================================================
  // CREATE ITEM
  // =====================================================

  Future<Map<String, dynamic>> createItem(
    Map<String, dynamic> data,
  ) async {
    try {
      final response = await ApiClient.post(
        Uri.parse('$baseUrl/api/inventory/items/'),
        headers: await _headers(),
        body: jsonEncode(_prepareItemData(data)),
      );

      return _decodeResponse(response);
    } catch (e) {
      return {
        'success': false,
        'message': 'Server unavailable. Please start the backend and try again.',
      };
    }
  }

  // =====================================================
  // UPDATE ITEM
  // =====================================================

  Future<Map<String, dynamic>> updateItem(
    int id,
    Map<String, dynamic> data,
  ) async {
    try {
      final response = await ApiClient.patch(
        Uri.parse('$baseUrl/api/inventory/items/$id/'),
        headers: await _headers(),
        body: jsonEncode(_prepareItemData(data)),
      );

      return _decodeResponse(response);
    } catch (e) {
      return {
        'success': false,
        'message': 'Server unavailable. Please start the backend and try again.',
      };
    }
  }

  // =====================================================
  // DELETE ITEM
  // =====================================================

  Future<Map<String, dynamic>> deleteItem(int id) async {
    try {
      final response = await ApiClient.delete(
        Uri.parse('$baseUrl/api/inventory/items/$id/'),
        headers: await _headers(),
      );

      return _decodeResponse(response);
    } catch (e) {
      return {
        'success': false,
        'message': 'Server unavailable. Please start the backend and try again.',
      };
    }
  }

  // =====================================================
  // GET STATS
  // =====================================================

  Future<Map<String, dynamic>> getStats() async {
    try {
      final response = await ApiClient.get(
        Uri.parse('$baseUrl/api/inventory/stats/'),
        headers: await _headers(),
      );

      return _decodeResponse(response);
    } catch (e) {
      return {
        'success': false,
        'message': 'Server unavailable. Please start the backend and try again.',
      };
    }
  }

  // =====================================================
  // STOCK REQUESTS: LIST
  // =====================================================

  Future<Map<String, dynamic>> getStockRequests({
    String? status,
  }) async {
    try {
      final queryParameters = <String, String>{};

      if (status != null &&
          status.trim().isNotEmpty &&
          status != 'All') {
        queryParameters['status'] = status.toLowerCase();
      }

      final uri = Uri.parse(
        '$baseUrl/api/inventory/requests/',
      ).replace(
        queryParameters:
            queryParameters.isEmpty ? null : queryParameters,
      );

      final response = await ApiClient.get(
        uri,
        headers: await _headers(),
      );

      return _decodeResponse(response);
    } catch (e) {
      return {
        'success': false,
        'message': 'Server unavailable. Please start the backend and try again.',
      };
    }
  }

  // =====================================================
  // STOCK REQUESTS: CREATE (Stock Entry dialog)
  // =====================================================

  Future<Map<String, dynamic>> createStockRequest({
    required int itemId,
    required String type, // 'Stock In' or 'Stock Out'
    required int quantity,
    String reason = '',
  }) async {
    try {
      final response = await ApiClient.post(
        Uri.parse('$baseUrl/api/inventory/requests/'),
        headers: await _headers(),
        body: jsonEncode({
          'item_id': itemId,
          'request_type': _requestTypeToApi(type),
          'quantity': quantity,
          'reason': reason,
        }),
      );

      return _decodeResponse(response);
    } catch (e) {
      return {
        'success': false,
        'message': 'Server unavailable. Please start the backend and try again.',
      };
    }
  }

  // =====================================================
  // STOCK REQUESTS: APPROVE
  // =====================================================

  Future<Map<String, dynamic>> approveStockRequest(
    int id,
  ) async {
    try {
      final response = await ApiClient.patch(
        Uri.parse(
          '$baseUrl/api/inventory/requests/$id/approve/',
        ),
        headers: await _headers(),
      );

      return _decodeResponse(response);
    } catch (e) {
      return {
        'success': false,
        'message': 'Server unavailable. Please start the backend and try again.',
      };
    }
  }

  // =====================================================
  // STOCK REQUESTS: REJECT
  // =====================================================

  Future<Map<String, dynamic>> rejectStockRequest(
    int id, {
    required String reason,
  }) async {
    try {
      final response = await ApiClient.patch(
        Uri.parse(
          '$baseUrl/api/inventory/requests/$id/reject/',
        ),
        headers: await _headers(),
        body: jsonEncode({
          'rejection_reason': reason,
        }),
      );

      return _decodeResponse(response);
    } catch (e) {
      return {
        'success': false,
        'message': 'Server unavailable. Please start the backend and try again.',
      };
    }
  }

  // =====================================================
  // PREPARE ITEM DATA FOR API
  // =====================================================

  Map<String, dynamic> _prepareItemData(
    Map<String, dynamic> data,
  ) {
    return {
      'name': data['name']?.toString().trim() ?? '',
      'item_type': _typeToApi(
        data['type']?.toString() ?? 'Raw Material',
      ),
      'sku': data['sku']?.toString().trim() ?? '',
      'unit': _unitToApi(
        data['unit']?.toString() ?? 'Pcs',
      ),
      'stock': int.tryParse(
            data['stock']?.toString() ?? '0',
          ) ??
          0,
      'min_stock': int.tryParse(
            data['minStock']?.toString() ?? '0',
          ) ??
          0,
      'purchase_rate': double.tryParse(
            data['purchaseRate']?.toString() ?? '0',
          ) ??
          0,
      'batch': data['batch']?.toString().trim() ?? '',
      'supplier': data['supplier']?.toString().trim() ?? '',
    };
  }

  // =====================================================
  // MAP BACKEND ITEM -> SCREEN FORMAT
  // =====================================================

  Map<String, dynamic> mapItem(
    Map<String, dynamic> item,
  ) {
    return {
      'id': item['id'],
      'name': item['name']?.toString() ?? '',
      'type': item['type_display']?.toString() ??
          _typeDisplay(item['item_type']?.toString() ?? ''),
      'sku': item['sku']?.toString() ?? '',
      'unit': item['unit_display']?.toString() ??
          _unitDisplay(item['unit']?.toString() ?? ''),
      'stock': item['stock'] ?? 0,
      'minStock': item['min_stock'] ?? 0,
      'purchaseRate': double.tryParse(
            item['purchase_rate']?.toString() ?? '0',
          ) ??
          0,
      'batch': item['batch']?.toString() ?? '',
      'supplier': item['supplier']?.toString() ?? '',
    };
  }

  // =====================================================
  // MAP BACKEND STOCK REQUEST -> SCREEN FORMAT
  // =====================================================

  Map<String, dynamic> mapStockRequest(
    Map<String, dynamic> item,
  ) {
    return {
      'id': item['id'],
      'itemId': item['item_id'],
      'itemName': item['item_name']?.toString() ?? '',
      'type': item['type_display']?.toString() ??
          _requestTypeDisplay(
            item['request_type']?.toString() ?? '',
          ),
      'quantity': item['quantity'] ?? 0,
      'requestedBy': item['requested_by_name']?.toString() ?? '',
      'date': _formatDate(item['created_at']),
      'status': item['status_display']?.toString() ??
          _statusDisplay(item['status']?.toString() ?? ''),
      'reason': item['reason']?.toString() ?? '',
      'rejectionReason': item['rejection_reason']?.toString() ?? '',
    };
  }

  // =====================================================
  // FRANCHISE INVENTORY METHODS
  // =====================================================

  Future<Map<String, dynamic>> getFranchiseRawMaterials() async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/franchise/raw-materials/');
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> getFranchiseTransactions() async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/franchise/transactions/');
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> getFranchiseProductionLogs() async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/franchise/production-logs/');
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> createFranchiseProductionLog(Map<String, dynamic> data) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/franchise/production-logs/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode(data),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  // =====================================================
  // AUTHORITATIVE ENTERPRISE ERP METHODS
  // =====================================================

  /// Dealer finished goods stock batches (FEFO)
  Future<Map<String, dynamic>> getDealerBatches({int? dealerId}) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/dealer-batches/').replace(
        queryParameters: dealerId != null ? {'dealer_id': dealerId.toString()} : null,
      );
      final response = await ApiClient.get(uri, headers: await _headers())
          .timeout(const Duration(seconds: 20));
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Dealer stock requests
  Future<Map<String, dynamic>> getDealerStockRequests({int? dealerId, String? status}) async {
    try {
      final qp = <String, String>{};
      if (dealerId != null) qp['dealer_id'] = dealerId.toString();
      if (status != null && status.isNotEmpty) qp['status'] = status;
      final uri = Uri.parse('$baseUrl/api/inventory/dealer-stock-requests/').replace(
        queryParameters: qp.isEmpty ? null : qp,
      );
      final response = await ApiClient.get(uri, headers: await _headers())
          .timeout(const Duration(seconds: 20));
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Create dealer stock request
  Future<Map<String, dynamic>> createDealerStockRequest(Map<String, dynamic> data) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/dealer-stock-requests/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode(data),
      ).timeout(const Duration(seconds: 25));
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Central Plant Admin multi-batch dispatch
  Future<Map<String, dynamic>> dispatchDealerStockRequest(int id, Map<String, dynamic> data) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/dealer-stock-requests/$id/dispatch/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode(data),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Dealer receive stock with damaged count logging
  Future<Map<String, dynamic>> receiveDealerStockRequest(int id, Map<String, dynamic> data) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/dealer-stock-requests/$id/receive/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode(data),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Live Dealer Stock Request Fulfillment Tracker details
  Future<Map<String, dynamic>> getStockRequestFulfillment(int id) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/dealer-stock-requests/$id/fulfillment/');
      final response = await ApiClient.get(uri, headers: await _headers());
      final decoded = _decodeResponse(response);
      if (decoded['success'] == true) {
        final raw = decoded['data'];
        if (raw is Map<String, dynamic>) {
          return {
            'success': true,
            'fulfillment': raw['fulfillment'] ?? raw,
            'message': raw['message'],
            'data': raw,
          };
        }
      }
      return decoded;
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Fulfill single dealer stock request atomically
  Future<Map<String, dynamic>> fulfillSingleStockRequest(int id, {bool autoReceive = false}) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/dealer-stock-requests/$id/fulfill/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode({'auto_receive': autoReceive}),
      );
      final decoded = _decodeResponse(response);
      if (decoded['success'] == true && decoded['data'] is Map<String, dynamic>) {
        final data = decoded['data'] as Map<String, dynamic>;
        return {
          'success': true,
          'message': data['message'] ?? 'Request fulfilled successfully.',
          'data': data,
        };
      }
      return decoded;
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Fulfill all pending dealer stock requests atomically
  Future<Map<String, dynamic>> fulfillAllStockRequests({bool autoReceive = false}) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/dealer-stock-requests/fulfill-all/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode({'auto_receive': autoReceive}),
      );
      final decoded = _decodeResponse(response);
      if (decoded['success'] == true && decoded['data'] is Map<String, dynamic>) {
        final data = decoded['data'] as Map<String, dynamic>;
        return {
          'success': true,
          'message': data['message'] ?? 'Completed fulfillment of stock requests.',
          'data': data,
        };
      }
      return decoded;
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Central Plant Raw Materials
  Future<Map<String, dynamic>> getRawMaterials() async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/raw-materials/');
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> createRawMaterial(Map<String, dynamic> data) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/raw-materials/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode(data),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Central Plant Production Batches
  Future<Map<String, dynamic>> getProductionBatches() async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/production-batches/');
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> createProductionBatch(Map<String, dynamic> data) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/production-batches/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode(data),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Record Customer / Dealer Partial Collection or Dispatch from a Production Batch with Payment details & Delivery Status
  Future<Map<String, dynamic>> recordBatchCollection({
    required int batchId,
    required int quantityCollected,
    String? clientName,
    String? notes,
    String? paymentStatus,
    String? paymentMethod,
    String? referenceNumber,
    double? amountDue,
    double? amountPaid,
    String? deliveryStatus,
  }) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/production-batches/$batchId/collection/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode({
          'quantity_collected': quantityCollected,
          if (clientName != null && clientName.isNotEmpty) 'client_name': clientName,
          if (notes != null && notes.isNotEmpty) 'notes': notes,
          'payment_status': ?paymentStatus,
          'payment_method': ?paymentMethod,
          if (referenceNumber != null && referenceNumber.isNotEmpty) 'reference_number': referenceNumber,
          'amount_due': ?amountDue,
          'amount_paid': ?amountPaid,
          if (deliveryStatus != null && deliveryStatus.isNotEmpty) 'delivery_status': deliveryStatus,
        }),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Adjust a Production Batch stock (DAMAGE, RETURN, EXPIRY, AUDIT_ADJUSTMENT) with recorded reason
  Future<Map<String, dynamic>> adjustBatch({
    required int batchId,
    required String adjustmentType,
    required int quantity,
    required String reason,
  }) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/production-batches/$batchId/adjustment/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode({
          'adjustment_type': adjustmentType,
          'quantity': quantity,
          'reason': reason,
        }),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Get immutable transaction history for a specific Production Batch
  Future<Map<String, dynamic>> getBatchHistory(int batchId) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/production-batches/$batchId/history/');
      final response = await ApiClient.get(
        uri,
        headers: await _headers(),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Universal Inventory Transaction Ledger
  Future<Map<String, dynamic>> getInventoryLedger({Map<String, String>? filters}) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/ledger/').replace(
        queryParameters: (filters != null && filters.isNotEmpty) ? filters : null,
      );
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Daily Business Reports
  Future<Map<String, dynamic>> getDailyBusinessReports({
    String? startDate,
    String? endDate,
    String? period,
    String? productSku,
    dynamic orderId,
    dynamic franchiseId,
    dynamic customerId,
  }) async {
    try {
      final queryParams = <String, String>{};
      if (period != null && period.isNotEmpty) {
        queryParams['period'] = period;
      }
      if (startDate != null && startDate.isNotEmpty) {
        queryParams['start_date'] = startDate;
      }
      if (endDate != null && endDate.isNotEmpty) {
        queryParams['end_date'] = endDate;
      }
      if (productSku != null && productSku.isNotEmpty) {
        queryParams['product_sku'] = productSku;
      }
      if (orderId != null && orderId.toString().isNotEmpty) {
        queryParams['order_id'] = orderId.toString();
      }
      if (franchiseId != null && franchiseId.toString().isNotEmpty) {
        queryParams['franchise_id'] = franchiseId.toString();
      }
      if (customerId != null && customerId.toString().isNotEmpty) {
        queryParams['customer_id'] = customerId.toString();
      }
      final uri = Uri.parse('$baseUrl/api/inventory/daily-reports/').replace(
        queryParameters: queryParams.isNotEmpty ? queryParams : null,
      );
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Expiry Alerts
  Future<Map<String, dynamic>> getExpiryAlerts() async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/expiry-alerts/');
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Pending / Uncollected Stock Approaching Expiry Alerts
  Future<Map<String, dynamic>> getPendingStockExpiryAlerts() async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/pending-stock-expiry-alerts/');
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  /// Action on a pending stock expiry alert: ACKNOWLEDGE, SNOOZE, RESOLVE
  Future<Map<String, dynamic>> actionPendingStockExpiryAlert({
    required int alertId,
    required String action,
    int? snoozeDays,
    String? notes,
  }) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/pending-stock-expiry-alerts/action/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode({
          'alert_id': alertId,
          'action': action,
          'snooze_days': ?snoozeDays,
          if (notes != null && notes.isNotEmpty) 'notes': notes,
        }),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  // =====================================================
  // BILLING & CREDIT METHODS
  // =====================================================

  Future<Map<String, dynamic>> getInvoices({String? invoiceType, String? status}) async {
    try {
      final qp = <String, String>{};
      if (invoiceType != null && invoiceType.isNotEmpty) {
        qp['invoice_type'] = invoiceType;
        qp['type'] = invoiceType;
      }
      if (status != null && status.isNotEmpty) qp['status'] = status;
      final uri = Uri.parse('$baseUrl/api/billing/invoices/').replace(
        queryParameters: qp.isEmpty ? null : qp,
      );
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> recordPayment(int invoiceId, Map<String, dynamic> data) async {
    try {
      final uri = Uri.parse('$baseUrl/api/billing/invoices/$invoiceId/payments/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode(data),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> getDealerCreditProfile(int dealerId) async {
    try {
      final uri = Uri.parse('$baseUrl/api/billing/dealers/$dealerId/credit-profile/');
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> updateDealerCreditProfile({
    required int dealerId,
    required double creditLimit,
    int? paymentTermsDays,
    String? creditStatus,
    String? notes,
  }) async {
    try {
      final uri = Uri.parse('$baseUrl/api/billing/dealers/$dealerId/credit-profile/');
      final body = <String, dynamic>{
        'credit_limit': creditLimit,
      };
      if (paymentTermsDays != null) {
        body['payment_terms_days'] = paymentTermsDays;
      }
      if (creditStatus != null) {
        body['credit_status'] = creditStatus;
      }
      if (notes != null) {
        body['notes'] = notes;
      }
      final response = await ApiClient.put(
        uri,
        headers: await _headers(),
        body: jsonEncode(body),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> getDealerAgingReport(int dealerId) async {
    try {
      final uri = Uri.parse('$baseUrl/api/billing/dealers/$dealerId/aging/');
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> recordInvoicePayment({
    required int invoiceId,
    required double amount,
    String paymentMethod = 'UPI',
    String referenceNumber = '',
    String notes = '',
  }) async {
    try {
      final uri = Uri.parse('$baseUrl/api/billing/invoices/$invoiceId/payments/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode({
          'amount': amount,
          'payment_method': paymentMethod,
          'reference_number': referenceNumber,
          'notes': notes,
        }),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> verifyInvoicePayment({
    required int invoiceId,
    String notes = '',
  }) async {
    try {
      final uri = Uri.parse('$baseUrl/api/billing/invoices/$invoiceId/verify-payment/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode({'notes': notes}),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> rejectInvoicePayment({
    required int invoiceId,
    String reason = '',
  }) async {
    try {
      final uri = Uri.parse('$baseUrl/api/billing/invoices/$invoiceId/reject-payment/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode({'reason': reason}),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> getPendingPayments() async {
    try {
      final uri = Uri.parse('$baseUrl/api/billing/pending-payments/');
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> verifyPaymentByTxnId({
    required int txnId,
    String notes = '',
  }) async {
    try {
      final uri = Uri.parse('$baseUrl/api/billing/payments/$txnId/verify/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode({'notes': notes}),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> rejectPaymentByTxnId({
    required int txnId,
    String reason = '',
  }) async {
    try {
      final uri = Uri.parse('$baseUrl/api/billing/payments/$txnId/reject/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode({'reason': reason}),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  // =====================================================
  // BOM RECIPE & MASTER PRICING METHODS
  // =====================================================

  Future<Map<String, dynamic>> getProductBOM(int productId) async {
    try {
      final uri = Uri.parse('$baseUrl/api/products/$productId/bom/');
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> addProductBOMItem(int productId, Map<String, dynamic> data) async {
    try {
      final uri = Uri.parse('$baseUrl/api/products/$productId/bom-items/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode(data),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> deleteProductBOMItem(int productId, int itemId) async {
    try {
      final uri = Uri.parse('$baseUrl/api/products/$productId/bom-items/$itemId/');
      final response = await ApiClient.delete(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> updateProductPricing(int productId, Map<String, dynamic> data) async {
    try {
      final uri = Uri.parse('$baseUrl/api/products/$productId/pricing/');
      final response = await ApiClient.patch(
        uri,
        headers: await _headers(),
        body: jsonEncode(data),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> updateProductStockThreshold(int productId, Map<String, dynamic> data) async {
    try {
      final uri = Uri.parse('$baseUrl/api/products/$productId/threshold/');
      final response = await ApiClient.patch(
        uri,
        headers: await _headers(),
        body: jsonEncode(data),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  // =====================================================
  // RESPONSE HANDLER
  // =====================================================

  Map<String, dynamic> _decodeResponse(
    http.Response response,
  ) {
    dynamic decoded;

    try {
      decoded = response.body.isNotEmpty
          ? jsonDecode(response.body)
          : {};
    } catch (_) {
      decoded = {};
    }

    if (response.statusCode >= 200 &&
        response.statusCode < 300) {
      return {
        'success': true,
        'data': decoded,
      };
    }

    String message = 'Something went wrong.';

    if (decoded is Map<String, dynamic>) {
      if (decoded['code'] == 'token_not_valid' ||
          (decoded['detail'] != null && decoded['detail'].toString().contains('token not valid'))) {
        message = 'Your session has expired. Please log in again.';
        _sessionService.refreshAccessToken();
      } else if (decoded['message'] != null) {
        message = decoded['message'].toString();
      } else if (decoded['error'] != null) {
        var errStr = decoded['error'].toString().trim();
        if (errStr.startsWith("['") && errStr.endsWith("']")) {
          errStr = errStr.substring(2, errStr.length - 2);
        }
        message = errStr;
      } else if (decoded['detail'] != null) {
        message = decoded['detail'].toString();
      } else if (decoded['errors'] != null) {
        message = _formatErrors(decoded['errors']);
      } else if (decoded.isNotEmpty) {
        message = _formatErrors(decoded);
      }
    }

    return {
      'success': false,
      'message': message,
      'statusCode': response.statusCode,
      'data': decoded,
    };
  }

  String _formatErrors(dynamic errors) {
    if (errors is Map) {
      final messages = <String>[];

      errors.forEach((key, value) {
        final field = key.toString();
        if (value is List) {
          messages.add('$field: ${value.join(', ')}');
        } else {
          messages.add('$field: $value');
        }
      });

      return messages.join('\n');
    }

    return errors.toString();
  }

  // =====================================================
  // TYPE / UNIT / STATUS CONVERSIONS
  // =====================================================

  String _typeToApi(String value) {
    switch (value) {
      case 'Raw Material':
        return 'raw_material';
      case 'Finished Product':
        return 'finished_product';
      default:
        return value.trim().toLowerCase().replaceAll(' ', '_');
    }
  }

  String _typeDisplay(String value) {
    switch (value) {
      case 'raw_material':
        return 'Raw Material';
      case 'finished_product':
        return 'Finished Product';
      default:
        return value;
    }
  }

  String _unitToApi(String value) {
    switch (value) {
      case 'Pcs':
        return 'pcs';
      case 'Bottles':
        return 'bottles';
      case 'Jars':
        return 'jars';
      case 'Kg':
        return 'kg';
      default:
        return value.trim().toLowerCase();
    }
  }

  String _unitDisplay(String value) {
    switch (value) {
      case 'pcs':
        return 'Pcs';
      case 'bottles':
        return 'Bottles';
      case 'jars':
        return 'Jars';
      case 'kg':
        return 'Kg';
      default:
        return value;
    }
  }

  String _requestTypeToApi(String value) {
    switch (value) {
      case 'Stock In':
        return 'stock_in';
      case 'Stock Out':
        return 'stock_out';
      default:
        return value.trim().toLowerCase().replaceAll(' ', '_');
    }
  }

  String _requestTypeDisplay(String value) {
    switch (value) {
      case 'stock_in':
        return 'Stock In';
      case 'stock_out':
        return 'Stock Out';
      default:
        return value;
    }
  }

  String _statusDisplay(String value) {
    switch (value) {
      case 'pending':
        return 'Pending';
      case 'approved':
        return 'Approved';
      case 'rejected':
        return 'Rejected';
      default:
        return value;
    }
  }

  // =====================================================
  // DATE FORMAT
  // =====================================================

  String _formatDate(dynamic value) {
    if (value == null || value.toString().isEmpty) {
      return '';
    }

    try {
      final date = DateTime.parse(value.toString()).toLocal();

      const months = [
        '',
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec',
      ];

      return '${date.day.toString().padLeft(2, '0')} '
          '${months[date.month]} '
          '${date.year}';
    } catch (_) {
      return value.toString();
    }
  }

  Future<Map<String, dynamic>> updateBatchCustomPricing(
    int batchId,
    Map<String, dynamic> payload,
  ) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/production-batches/$batchId/custom-pricing/');
      final response = await ApiClient.patch(
        uri,
        headers: await _headers(),
        body: jsonEncode(payload),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> getDealerStockRequestStatusTimeline(int requestId) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/dealer-stock-requests/$requestId/status/');
      final response = await ApiClient.get(uri, headers: await _headers())
          .timeout(const Duration(seconds: 20));
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> updateDealerStockRequestStatus(
    int requestId,
    String newStatus, {
    String notes = '',
  }) async {
    try {
      final uri = Uri.parse('$baseUrl/api/inventory/dealer-stock-requests/$requestId/status/');
      final response = await ApiClient.patch(
        uri,
        headers: await _headers(),
        body: jsonEncode({'status': newStatus, 'notes': notes}),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> getFranchiseAccountDetail(int dealerId) async {
    try {
      final uri = Uri.parse('$baseUrl/api/billing/franchise-accounts/$dealerId/');
      final response = await ApiClient.get(uri, headers: await _headers());
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }

  Future<Map<String, dynamic>> recordFranchisePayment(
    int dealerId,
    Map<String, dynamic> payload,
  ) async {
    try {
      final uri = Uri.parse('$baseUrl/api/billing/franchise-accounts/$dealerId/payments/');
      final response = await ApiClient.post(
        uri,
        headers: await _headers(),
        body: jsonEncode(payload),
      );
      return _decodeResponse(response);
    } catch (e) {
      return {'success': false, 'message': 'Network error: $e'};
    }
  }
}