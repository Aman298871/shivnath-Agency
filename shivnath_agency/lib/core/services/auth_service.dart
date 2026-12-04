import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;
import '../constants/app_constants.dart';
import '../../models/user_model.dart';
import 'api_client.dart';
import 'session_service.dart';

class AuthService {
  static String get baseUrl => AppConstants.apiBaseUrl;
  static const Duration defaultTimeout = Duration(seconds: 45);

  Future<Map<String, dynamic>> getCurrentUser() async {
    final token = await SessionService().getAccessToken();
    try {
      final response = await ApiClient.get(
        Uri.parse('$baseUrl/api/auth/me/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
      ).timeout(defaultTimeout);

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': 'Failed to fetch user data', 'data': decoded};
    } on TimeoutException {
      return {'success': false, 'message': 'Server is starting up. Please wait a moment and try again.'};
    } catch (_) {
      return {'success': false, 'message': 'Unable to connect to server. Please check your internet connection.'};
    }
  }

  Future<Map<String, dynamic>> updateProfile(Map<String, dynamic> data) async {
    final token = await SessionService().getAccessToken();
    try {
      final response = await ApiClient.patch(
        Uri.parse('$baseUrl/api/accounts/me/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
        body: jsonEncode(data),
      ).timeout(const Duration(seconds: 15));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        try {
          final user = UserModel.fromJson(decoded);
          await SessionService().saveUser(user);
        } catch (_) {}
        return {'success': true, 'data': decoded};
      }
      return {
        'success': false,
        'message': decoded is Map && decoded['message'] != null
            ? decoded['message'].toString()
            : (decoded is Map && decoded['detail'] != null ? decoded['detail'].toString() : 'Failed to update profile'),
        'data': decoded,
      };
    } catch (e) {
      return {'success': false, 'message': 'Server unavailable. Please start the backend and try again.'};
    }
  }

  Future<Map<String, dynamic>> deleteAccount({
    required String password,
    String? reason,
  }) async {
    final token = await SessionService().getAccessToken();
    try {
      final response = await ApiClient.post(
        Uri.parse('$baseUrl/api/accounts/account/delete/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
        body: jsonEncode({
          'password': password,
          'reason': reason ?? 'User requested in-app account deletion',
        }),
      ).timeout(const Duration(seconds: 15));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300) {
        return {
          'success': true,
          'message': decoded is Map && decoded['message'] != null
              ? decoded['message'].toString()
              : 'Account deleted successfully.',
          'status': decoded is Map ? decoded['status'] : 'COMPLETED',
        };
      }
      return {
        'success': false,
        'message': decoded is Map && decoded['message'] != null
            ? decoded['message'].toString()
            : 'Account deletion failed. Please check your password.',
      };
    } catch (_) {
      return {
        'success': false,
        'message': 'Unable to connect to server. Please check your connection and try again.',
      };
    }
  }

  Future<Map<String, dynamic>> login({
    required String email,
    required String password,
    required String role,
  }) async {
    return _post(
      '/api/auth/login/',
      {
        'email': email,
        'password': password,
        'role': role,
      },
      allowRetry: true,
    );
  }

  Future<Map<String, dynamic>> forgotPassword({
    required String emailOrPhone,
  }) async {
    return _post(
      '/api/auth/forgot-password/',
      {
        'email_or_phone': emailOrPhone.trim(),
      },
      allowRetry: false,
    );
  }

  Future<Map<String, dynamic>> resetPassword({
    required String emailOrPhone,
    required String token,
    required String newPassword,
    required String confirmPassword,
  }) async {
    return _post(
      '/api/auth/reset-password/',
      {
        'email_or_phone': emailOrPhone.trim(),
        'token': token.trim(),
        'new_password': newPassword,
        'confirm_password': confirmPassword,
      },
      allowRetry: false,
    );
  }


  Future<Map<String, dynamic>> changePassword({
    required String currentPassword,
    required String newPassword,
    required String confirmPassword,
  }) async {
    final token = await SessionService().getAccessToken();
    try {
      final response = await ApiClient.post(
        Uri.parse('$baseUrl/api/auth/change-password/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
        body: jsonEncode({
          'current_password': currentPassword,
          'new_password': newPassword,
          'confirm_password': confirmPassword,
        }),
      ).timeout(const Duration(seconds: 15));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        if (decoded['access'] != null) {
          await SessionService().saveTokens(
            accessToken: decoded['access'].toString(),
            refreshToken: decoded['refresh']?.toString() ?? decoded['access'].toString(),
          );
        }
        if (decoded['user'] is Map) {
          try {
            final user = UserModel.fromJson(Map<String, dynamic>.from(decoded['user'] as Map));
            await SessionService().saveUser(user);
          } catch (_) {}
        }
        return {'success': true, 'data': decoded, 'message': decoded['message'] ?? 'Password changed successfully.'};
      }
      return {
        'success': false,
        'message': _extractError(decoded is Map<String, dynamic> ? decoded : {}),
        'data': decoded,
      };
    } catch (_) {
      return {'success': false, 'message': 'Unable to connect to server. Please try again.'};
    }
  }

  Future<Map<String, dynamic>> adminResetPassword({
    required int userId,
    required String verificationReason,
  }) async {
    final token = await SessionService().getAccessToken();
    try {
      final response = await ApiClient.post(
        Uri.parse('$baseUrl/api/accounts/users/$userId/reset-password/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
        body: jsonEncode({
          'verification_reason': verificationReason.trim(),
        }),
      ).timeout(const Duration(seconds: 15));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {
          'success': true,
          'data': decoded,
          'temporary_password': decoded['temporary_password'],
          'message': decoded['message'] ?? 'Temporary password generated.',
        };
      }
      return {
        'success': false,
        'message': _extractError(decoded is Map<String, dynamic> ? decoded : {}),
        'data': decoded,
      };
    } catch (_) {
      return {'success': false, 'message': 'Unable to connect to server. Please try again.'};
    }
  }

  Future<Map<String, dynamic>> getDistricts() async {
    try {
      final uri = Uri.parse('$baseUrl/api/auth/territory-master/');
      final response = await ApiClient.get(uri, headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      }).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }
      if (response.statusCode >= 200 && response.statusCode < 300) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': 'Failed to load districts', 'data': decoded};
    } catch (_) {
      return {'success': false, 'message': 'Network error loading districts'};
    }
  }

  Future<Map<String, dynamic>> getTerritories({required String district}) async {
    try {
      final uri = Uri.parse('$baseUrl/api/auth/territory-master/').replace(
        queryParameters: {'district': district.trim()},
      );
      final response = await ApiClient.get(uri, headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      }).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }
      if (response.statusCode >= 200 && response.statusCode < 300) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': 'Failed to load territories', 'data': decoded};
    } catch (_) {
      return {'success': false, 'message': 'Network error loading territories'};
    }
  }

  Future<Map<String, dynamic>> getEligibleFranchises({
    int? territoryId,
    int? zoneId,
    String? district,
    String? city,
  }) async {
    try {
      final effectiveId = territoryId ?? zoneId;
      final params = <String, String>{};
      if (effectiveId != null) {
        params['territory_id'] = effectiveId.toString();
        params['zone_id'] = effectiveId.toString();
      }
      if (district != null && district.isNotEmpty) params['district'] = district;
      if (city != null && city.isNotEmpty) params['city'] = city;

      final uri = Uri.parse('$baseUrl/api/auth/eligible-franchises/').replace(
        queryParameters: params.isNotEmpty ? params : null,
      );
      final response = await ApiClient.get(uri, headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      }).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }
      if (response.statusCode >= 200 && response.statusCode < 300) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': 'Failed to load franchises', 'data': decoded};
    } catch (_) {
      return {'success': false, 'message': 'Network error loading franchises'};
    }
  }

  Future<Map<String, dynamic>> registerCustomer({
    required String name,
    required String phone,
    required String email,
    required String password,
    required String confirmPassword,
    required String city,
    String? district,
    int? zoneId,
    int? franchiseId,
    String address = '',
    String locality = '',
    String pincode = '',
    double? latitude,
    double? longitude,
  }) async {
    final res = await _post(
      '/api/auth/register/customer/',
      {
        'name': name,
        'phone': phone,
        'email': email,
        'password': password,
        'confirm_password': confirmPassword,
        'city': city,
        if (district != null && district.isNotEmpty) 'district': district,
        if (zoneId != null) 'zone_id': zoneId,
        'franchise_id': ?franchiseId,
        if (address.isNotEmpty) 'address': address,
        if (locality.isNotEmpty) 'locality': locality,
        if (pincode.isNotEmpty) 'pincode': pincode,
        if (latitude != null) 'latitude': latitude,
        if (longitude != null) 'longitude': longitude,
      },
      allowRetry: false,
    );

    if (res['success'] != true &&
        (res['timeout'] == true ||
         res['message']?.toString().toLowerCase().contains('timed out') == true)) {
      return {
        'success': false,
        'unconfirmed': true,
        'message': 'Registration request was submitted, but the cloud server response timed out. '
                   'If your details were processed, your account may already be created. '
                   'Please try logging in with your credentials, or wait a minute before retrying.',
        'data': res['data'],
      };
    }
    return res;
  }

  Future<Map<String, dynamic>> registerFranchise({
    required String ownerName,
    required String businessName,
    required String phone,
    required String email,
    required String password,
    required String confirmPassword,
    required String city,
    required String address,
    required String territory,
    required String fssaiNumber,
    required String documentFilePath,
    String fssaiBusinessName = '',
    String fssaiPremisesAddress = '',
    String fssaiState = '',
    String fssaiDistrict = '',
    String fssaiExpiryDate = '',
    String documentType = 'FSSAI_CERTIFICATE',
    String gstNumber = '',
    String panNumber = '',
    String aadhaarNumber = '',
  }) async {
    try {
      var request = http.MultipartRequest(
        'POST',
        Uri.parse('$baseUrl/api/auth/register/franchise/'),
      );

      request.fields.addAll({
        'owner_name': ownerName,
        'business_name': businessName,
        'phone': phone,
        'email': email,
        'password': password,
        'confirm_password': confirmPassword,
        'city': city,
        'address': address,
        'territory': territory,
        'fssai_number': fssaiNumber,
        'document_type': documentType,
        if (fssaiBusinessName.isNotEmpty) 'fssai_business_name': fssaiBusinessName,
        if (fssaiPremisesAddress.isNotEmpty) 'fssai_premises_address': fssaiPremisesAddress,
        if (fssaiState.isNotEmpty) 'fssai_state': fssaiState,
        if (fssaiDistrict.isNotEmpty) 'fssai_district': fssaiDistrict,
        if (fssaiExpiryDate.isNotEmpty) 'fssai_expiry_date': fssaiExpiryDate,
        if (gstNumber.isNotEmpty) 'gst_number': gstNumber,
        if (panNumber.isNotEmpty) 'pan_number': panNumber,
        if (aadhaarNumber.isNotEmpty) 'aadhaar_number': aadhaarNumber,
      });

    request.files.add(
      await http.MultipartFile.fromPath('document_file', documentFilePath),
    );

    final streamedResponse = await request.send().timeout(defaultTimeout);
    final response = await http.Response.fromStream(streamedResponse);

    dynamic decoded;
    try {
      decoded = jsonDecode(response.body);
    } catch (_) {
      decoded = {};
    }

    final Map<String, dynamic> data = decoded is Map<String, dynamic> ? decoded : {};

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return {'success': true, 'data': data};
    }

    return {
      'success': false,
      'message': _extractError(data),
      'data': data,
    };
  } catch (e) {
    return {
      'success': false,
      'message': 'Failed to submit registration. Please check your connection and try again.',
    };
  }
}
  Future<Map<String, dynamic>> _post(
    String endpoint,
    Map<String, dynamic> body, {
    bool allowRetry = false,
  }) async {
    final int maxAttempts = allowRetry ? 2 : 1;
    for (int attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        final timeoutDuration = attempt == 1 ? const Duration(seconds: 15) : const Duration(seconds: 20);
        final response = await http
            .post(
              Uri.parse(
                '$baseUrl$endpoint',
              ),
              headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
              },
              body: jsonEncode(body),
            )
            .timeout(timeoutDuration);

        dynamic decoded;
        try {
          decoded = jsonDecode(response.body);
        } catch (_) {
          decoded = {};
        }

        final Map<String, dynamic> data =
            decoded is Map<String, dynamic> ? decoded : {};

        // If cloud host returns 502/503/504 while spinning up, retry once with backoff
        if ((response.statusCode == 502 || response.statusCode == 503 || response.statusCode == 504) && attempt < maxAttempts) {
          await Future.delayed(const Duration(seconds: 2));
          continue;
        }

        if (response.statusCode == 502 || response.statusCode == 503 || response.statusCode == 504) {
          return {
            'success': false,
            'message':
                'Cloud server is starting up (cold start). Please wait a few seconds and try again.',
            'data': data,
          };
        }

        if (response.statusCode >= 200 && response.statusCode < 300) {
          return {
            'success': true,
            'data': data,
          };
        }

        return {
          'success': false,
          'message': _extractError(data),
          'data': data,
        };
      } on TimeoutException {
        if (attempt < maxAttempts) {
          continue;
        }
        return {
          'success': false,
          'timeout': true,
          'message':
              'Request timed out. Please check your connection and try again.',
        };
      } catch (_) {
        if (attempt < maxAttempts) {
          await Future.delayed(const Duration(seconds: 2));
          continue;
        }
        return {
          'success': false,
          'message':
              'Unable to connect to server. Please check your internet connection and try again.',
        };
      }
    }
    return {
      'success': false,
      'timeout': true,
      'message': 'Request timed out. Please try again.',
    };
  }

  String _extractError(
    Map<String, dynamic> data,
  ) {
    if (data['message'] != null) {
      return data['message'].toString();
    }

    if (data['detail'] != null) {
      return _valueToString(
        data['detail'],
      );
    }

    if (data['errors']
        is Map<String, dynamic>) {
      final errors =
          data['errors']
              as Map<String, dynamic>;

      if (errors.isNotEmpty) {
        return _valueToString(
          errors.values.first,
        );
      }
    }

    for (final key in [
      'email',
      'password',
      'phone',
      'territory',
      'zone_id',
      'district',
      'role',
      'non_field_errors',
    ]) {
      if (data[key] != null) {
        return _valueToString(
          data[key],
        );
      }
    }

    if (data.isNotEmpty) {
      final firstVal = data.values.first;
      if (firstVal != null) {
        return _valueToString(firstVal);
      }
    }

    return 'Something went wrong.';
  }

  String _valueToString(
    dynamic value,
  ) {
    if (value is List &&
        value.isNotEmpty) {
      return value.first.toString();
    }

    if (value is Map &&
        value.isNotEmpty) {
      return value.toString();
    }

    return value?.toString() ?? '';
  }

  Future<Map<String, dynamic>> getUsers({
    String? role,
    String? search,
  }) async {
    final token = await SessionService().getAccessToken();
    try {
      final queryParams = <String, String>{};
      if (role != null && role.isNotEmpty && role != 'all') {
        queryParams['role'] = role;
      }
      if (search != null && search.trim().isNotEmpty) {
        queryParams['search'] = search.trim();
      }

      final uri = Uri.parse('$baseUrl/api/accounts/users/').replace(
        queryParameters: queryParams.isEmpty ? null : queryParams,
      );

      final response = await ApiClient.get(
        uri,
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
      ).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': 'Failed to fetch users', 'data': decoded};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please start the backend and try again.'};
    }
  }

  Future<Map<String, dynamic>> getAdminNotifications() async {
    final token = await SessionService().getAccessToken();
    try {
      final response = await ApiClient.get(
        Uri.parse('$baseUrl/api/accounts/notifications/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
      ).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': 'Failed to fetch notifications', 'data': decoded};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please start the backend and try again.'};
    }
  }

  Future<Map<String, dynamic>> markNotificationsAsRead({int? id}) async {
    final token = await SessionService().getAccessToken();
    try {
      final response = await ApiClient.post(
        Uri.parse('$baseUrl/api/accounts/notifications/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
        body: jsonEncode(id != null ? {'id': id} : {}),
      ).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': 'Failed to update notifications', 'data': decoded};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please start the backend and try again.'};
    }
  }

  // =========================================================
  // TERRITORY & ZONE RESOLUTION
  // =========================================================

  Future<Map<String, dynamic>> resolveZone({
    required String district,
    required String pincode,
    String locality = '',
  }) async {
    return _post(
      '/api/accounts/resolve-zone/',
      {
        'district': district.trim(),
        'pincode': pincode.trim(),
        if (locality.trim().isNotEmpty) 'locality': locality.trim(),
      },
      allowRetry: true,
    );
  }

  Future<Map<String, dynamic>> getTerritoryMaster() async {
    try {
      final response = await ApiClient.get(
        Uri.parse('$baseUrl/api/accounts/territory-master/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
      ).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': 'Failed to fetch territory master', 'data': decoded};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please start the backend and try again.'};
    }
  }

  // =========================================================
  // SERVICE STATUS (HOLD / RESUME)
  // =========================================================

  Future<Map<String, dynamic>> updateServiceStatus({
    required String action,
    String reason = '',
    int? customerId,
  }) async {
    final token = await SessionService().getAccessToken();
    try {
      final payload = <String, dynamic>{
        'action': action.trim().toLowerCase(),
        if (reason.trim().isNotEmpty) 'reason': reason.trim(),
        'customer_id': ?customerId,
      };

      final response = await ApiClient.post(
        Uri.parse('$baseUrl/api/accounts/service-status/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
        body: jsonEncode(payload),
      ).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {'success': true, 'data': decoded};
      }
      final msg = decoded is Map && decoded['error'] != null ? decoded['error'].toString() : 'Failed to update service status';
      return {'success': false, 'message': msg, 'data': decoded};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please start the backend and try again.'};
    }
  }

  // =========================================================
  // FRANCHISE CUSTOMERS
  // =========================================================

  Future<Map<String, dynamic>> getFranchiseCustomers({String? search}) async {
    final token = await SessionService().getAccessToken();
    try {
      final queryParams = <String, String>{};
      if (search != null && search.trim().isNotEmpty) {
        queryParams['search'] = search.trim();
      }

      final uri = Uri.parse('$baseUrl/api/accounts/franchise-customers/').replace(
        queryParameters: queryParams.isEmpty ? null : queryParams,
      );

      final response = await ApiClient.get(
        uri,
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
      ).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': 'Failed to fetch franchise customers', 'data': decoded};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please start the backend and try again.'};
    }
  }

  // =========================================================
  // FRANCHISE NOTIFICATIONS
  // =========================================================

  Future<Map<String, dynamic>> getFranchiseNotifications() async {
    final token = await SessionService().getAccessToken();
    try {
      final response = await ApiClient.get(
        Uri.parse('$baseUrl/api/accounts/franchise-notifications/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
      ).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': 'Failed to fetch franchise notifications', 'data': decoded};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please start the backend and try again.'};
    }
  }

  Future<Map<String, dynamic>> markFranchiseNotificationsAsRead({int? id}) async {
    final token = await SessionService().getAccessToken();
    try {
      final response = await ApiClient.post(
        Uri.parse('$baseUrl/api/accounts/franchise-notifications/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
        body: jsonEncode(id != null ? {'id': id} : {}),
      ).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': 'Failed to update franchise notifications', 'data': decoded};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please start the backend and try again.'};
    }
  }

  // =========================================================
  // SUPPORT CONTACT
  // =========================================================

  Future<Map<String, dynamic>> getSupportContact({
    String? role,
    String? inquiryType,
    bool fetchAll = false,
  }) async {
    try {
      final token = await SessionService().getAccessToken();
      final queryParams = <String, String>{};
      if (role != null && role.isNotEmpty) queryParams['role'] = role;
      if (inquiryType != null && inquiryType.isNotEmpty) queryParams['inquiry_type'] = inquiryType;
      if (fetchAll) queryParams['all'] = 'true';

      final uri = Uri.parse('$baseUrl/api/accounts/support-contact/').replace(
        queryParameters: queryParams.isNotEmpty ? queryParams : null,
      );

      final headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
      };

      final response = await ApiClient.get(uri, headers: headers).timeout(const Duration(seconds: 4));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': decoded['message'] ?? 'Failed to fetch support contact', 'data': decoded};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please start the backend and try again.'};
    }
  }

  Future<Map<String, dynamic>> updateSupportContact({
    required String role,
    required String name,
    required String phone,
    String email = '',
    String messageTemplate = '',
  }) async {
    try {
      final token = await SessionService().getAccessToken();
      final response = await ApiClient.post(
        Uri.parse('$baseUrl/api/accounts/support-contact/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
        body: jsonEncode({
          'role': role,
          'name': name,
          'phone': phone,
          'email': email,
          'message_template': messageTemplate,
        }),
      ).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': decoded['message'] ?? decoded['error'] ?? 'Failed to update support contact'};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please try again.'};
    }
  }

  // =========================================================
  // SUPER ADMIN: ADMIN ACCOUNT MANAGEMENT
  // =========================================================

  Future<Map<String, dynamic>> getSuperAdminAdmins() async {
    try {
      final token = await SessionService().getAccessToken();
      final response = await ApiClient.get(
        Uri.parse('$baseUrl/api/accounts/super-admin/admins/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
      ).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': decoded['message'] ?? decoded['error'] ?? 'Failed to fetch admin accounts'};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please try again.'};
    }
  }

  Future<Map<String, dynamic>> createSuperAdminAdmin(Map<String, dynamic> data) async {
    try {
      final token = await SessionService().getAccessToken();
      final response = await ApiClient.post(
        Uri.parse('$baseUrl/api/accounts/super-admin/admins/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
        body: jsonEncode(data),
      ).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': decoded['message'] ?? decoded['error'] ?? 'Failed to create admin account'};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please try again.'};
    }
  }

  Future<Map<String, dynamic>> updateSuperAdminAdmin(int adminId, Map<String, dynamic> data) async {
    try {
      final token = await SessionService().getAccessToken();
      final response = await ApiClient.patch(
        Uri.parse('$baseUrl/api/accounts/super-admin/admins/$adminId/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
        body: jsonEncode(data),
      ).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': decoded['message'] ?? decoded['error'] ?? 'Failed to update admin account'};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please try again.'};
    }
  }

  Future<Map<String, dynamic>> toggleSuperAdminAdminActive(int adminId, bool isActive) async {
    return updateSuperAdminAdmin(adminId, {'is_active': isActive});
  }

  Future<Map<String, dynamic>> resetSuperAdminAdminPassword(int adminId, String newPassword) async {
    return updateSuperAdminAdmin(adminId, {'password': newPassword});
  }

  // =========================================================
  // SUPER ADMIN: ADMIN PERFORMANCE & ACTIVITY REPORTING
  // =========================================================

  Future<Map<String, dynamic>> getSuperAdminAdminPerformance({
    String dateFilter = 'today',
    String? startDate,
    String? endDate,
  }) async {
    try {
      final token = await SessionService().getAccessToken();
      final queryParams = <String, String>{'date_filter': dateFilter};
      if (startDate != null && startDate.isNotEmpty) queryParams['start_date'] = startDate;
      if (endDate != null && endDate.isNotEmpty) queryParams['end_date'] = endDate;

      final uri = Uri.parse('$baseUrl/api/accounts/super-admin/admin-performance/').replace(
        queryParameters: queryParams,
      );

      final response = await ApiClient.get(
        uri,
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
      ).timeout(const Duration(seconds: 10));

      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = {};
      }

      if (response.statusCode >= 200 && response.statusCode < 300 && decoded is Map<String, dynamic>) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': decoded['message'] ?? decoded['error'] ?? 'Failed to fetch admin performance reporting'};
    } catch (_) {
      return {'success': false, 'message': 'Server unavailable. Please try again.'};
    }
  }

  Future<Map<String, dynamic>> requestMobileOtp({required String phone, String purpose = 'login'}) async {
    return _post('/api/auth/otp/request/', {'phone': phone.trim(), 'purpose': purpose}, allowRetry: false);
  }

  Future<Map<String, dynamic>> verifyMobileOtp({
    required String phone,
    required String otp,
    String? name,
    String? address,
    double? latitude,
    double? longitude,
  }) async {
    return _post(
      '/api/auth/otp/verify/',
      {
        'phone': phone.trim(),
        'otp': otp.trim(),
        if (name != null && name.isNotEmpty) 'name': name.trim(),
        if (address != null && address.isNotEmpty) 'address': address.trim(),
        if (latitude != null) 'latitude': latitude,
        if (longitude != null) 'longitude': longitude,
      },
      allowRetry: false,
    );
  }

  Future<Map<String, dynamic>> loginWithGoogle({
    required String idToken,
    String? phone,
    String? address,
    double? latitude,
    double? longitude,
  }) async {
    return _post(
      '/api/auth/google/',
      {
        'id_token': idToken,
        if (phone != null && phone.isNotEmpty) 'phone': phone.trim(),
        if (address != null && address.isNotEmpty) 'address': address.trim(),
        if (latitude != null) 'latitude': latitude,
        if (longitude != null) 'longitude': longitude,
      },
      allowRetry: false,
    );
  }

  Future<Map<String, dynamic>> getMyCustomerQr() async {
    final token = await SessionService().getAccessToken();
    try {
      final response = await ApiClient.get(
        Uri.parse('$baseUrl/api/accounts/qr/me/'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
      ).timeout(const Duration(seconds: 12));
      final decoded = jsonDecode(response.body);
      if (response.statusCode >= 200 && response.statusCode < 300 && decoded['success'] == true) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': decoded['message'] ?? 'Unable to load QR code.'};
    } catch (_) {
      return {'success': false, 'message': 'Network error loading QR code.'};
    }
  }

  Future<Map<String, dynamic>> lookupQrToken(String rawPayload) async {
    final token = await SessionService().getAccessToken();
    final trimmed = rawPayload.trim();
    final isOrder = trimmed.startsWith('WW:ORD:') || trimmed.startsWith('WW-ORD-');
    final clean = trimmed.replaceFirst('WW:ORD:', '').replaceFirst('WW:CUST:', '');
    final path = isOrder ? '/api/orders/qr/$clean/' : '/api/accounts/qr/lookup/$clean/';
    try {
      final response = await ApiClient.get(
        Uri.parse('$baseUrl$path'),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
        },
      ).timeout(const Duration(seconds: 12));
      final decoded = jsonDecode(response.body);
      if (response.statusCode >= 200 && response.statusCode < 300 && decoded['success'] == true) {
        return {'success': true, 'data': decoded};
      }
      return {'success': false, 'message': decoded['message'] ?? 'Invalid or unknown QR code.'};
    } catch (_) {
      return {'success': false, 'message': 'Unable to verify QR code.'};
    }
  }
}