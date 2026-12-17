import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shivnath_agency/features/admin/dashboard/admin_dashboard_screen.dart';
import 'package:shivnath_agency/features/admin/orders/admin_custom_pack_requests_screen.dart';

class _StubHttpResponse implements HttpClientResponse {
  final int _statusCode;
  final List<int> _bytes;

  _StubHttpResponse(this._statusCode, String body)
      : _bytes = utf8.encode(body);

  @override
  int get statusCode => _statusCode;

  @override
  int get contentLength => _bytes.length;

  @override
  HttpHeaders get headers => _StubHttpHeaders();

  @override
  bool get isRedirect => false;

  @override
  bool get persistentConnection => false;

  @override
  String get reasonPhrase => 'OK';

  @override
  List<RedirectInfo> get redirects => const [];

  @override
  X509Certificate? get certificate => null;

  @override
  HttpConnectionInfo? get connectionInfo => null;

  @override
  Future<Socket> detachSocket() => throw UnimplementedError();

  @override
  HttpClientResponseCompressionState get compressionState =>
      HttpClientResponseCompressionState.notCompressed;

  @override
  Future<bool> any(bool Function(List<int> element) test) =>
      Stream.value(_bytes).any(test);

  @override
  Stream<List<int>> asBroadcastStream({
    void Function(StreamSubscription<List<int>> subscription)? onListen,
    void Function(StreamSubscription<List<int>> subscription)? onCancel,
  }) =>
      Stream.value(_bytes).asBroadcastStream(
        onListen: onListen,
        onCancel: onCancel,
      );

  @override
  Stream<E> asyncExpand<E>(Stream<E>? Function(List<int> event) convert) =>
      Stream.value(_bytes).asyncExpand(convert);

  @override
  Stream<E> asyncMap<E>(FutureOr<E> Function(List<int> event) convert) =>
      Stream.value(_bytes).asyncMap(convert);

  @override
  Stream<R> cast<R>() => Stream.value(_bytes).cast<R>();

  @override
  Future<bool> contains(Object? needle) => Stream.value(_bytes).contains(needle);

  @override
  Future<int> get length => Stream.value(_bytes).length;

  @override
  Future<List<int>> get first => Stream.value(_bytes).first;

  @override
  Future<List<int>> get last => Stream.value(_bytes).last;

  @override
  Future<List<int>> get single => Stream.value(_bytes).single;

  @override
  Future<bool> get isEmpty => Stream.value(_bytes).isEmpty;

  @override
  Future<void> forEach(void Function(List<int> element) action) =>
      Stream.value(_bytes).forEach(action);

  @override
  StreamSubscription<List<int>> listen(
    void Function(List<int> event)? onData, {
    Function? onError,
    void Function()? onDone,
    bool? cancelOnError,
  }) {
    return Stream.value(_bytes).listen(
      onData,
      onError: onError,
      onDone: onDone,
      cancelOnError: cancelOnError,
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _StubHttpHeaders implements HttpHeaders {
  @override
  List<String>? operator [](String name) => null;

  @override
  void add(String name, Object value, {bool preserveHeaderCase = false}) {}

  @override
  void clear() {}

  @override
  void forEach(void Function(String name, List<String> values) action) {}

  @override
  void noFolding(String name) {}

  @override
  void remove(String name, Object value) {}

  @override
  void removeAll(String name) {}

  @override
  void set(String name, Object value, {bool preserveHeaderCase = false}) {}

  @override
  String? value(String name) => 'application/json';

  @override
  ContentType? get contentType => ContentType.json;

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _StubHttpRequest implements HttpClientRequest {
  final String _method;
  final Uri _uri;
  final String Function(String method, Uri uri) _responder;

  _StubHttpRequest(this._method, this._uri, this._responder);

  @override
  Uri get uri => _uri;

  @override
  HttpHeaders get headers => _StubHttpHeaders();

  @override
  Encoding encoding = utf8;

  @override
  void add(List<int> data) {}

  @override
  void addError(Object error, [StackTrace? stackTrace]) {}

  @override
  Future<void> addStream(Stream<List<int>> stream) async {}

  @override
  Future<HttpClientResponse> close() async {
    return _StubHttpResponse(200, _responder(_method, _uri));
  }

  @override
  Future<HttpClientResponse> get done async => close();

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _StubHttpClient implements HttpClient {
  final String Function(String method, Uri uri) responder;

  _StubHttpClient(this.responder);

  @override
  bool autoUncompress = true;

  @override
  Duration? connectionTimeout;

  @override
  Future<HttpClientRequest> openUrl(String method, Uri url) async {
    return _StubHttpRequest(method, url, responder);
  }

  @override
  Future<HttpClientRequest> getUrl(Uri url) async => _StubHttpRequest('GET', url, responder);

  @override
  Future<HttpClientRequest> postUrl(Uri url) async => _StubHttpRequest('POST', url, responder);

  @override
  void close({bool force = false}) {}

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _TestHttpOverrides extends HttpOverrides {
  final String Function(String method, Uri uri) responder;

  _TestHttpOverrides(this.responder);

  @override
  HttpClient createHttpClient(SecurityContext? context) {
    return _StubHttpClient(responder);
  }
}

void main() {
  testWidgets(
    'AdminDashboardScreen auto-pops AlertDialog for unread custom_pack_request and navigates to AdminCustomPackRequestsScreen',
    (tester) async {
      tester.view.physicalSize = const Size(412, 915);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      SharedPreferences.setMockInitialValues({
        'auth_token': 'test-admin-token',
        'user_session': jsonEncode({
          'id': 1,
          'username': 'Shivnath Agencies',
          'role': 'super_admin',
        }),
      });

      bool markedRead = false;
      final prevOverrides = HttpOverrides.current;
      HttpOverrides.global = _TestHttpOverrides((method, uri) {
        final p = uri.path;
        if (p.contains('/notifications/')) {
          if (method.toUpperCase() == 'POST' || p.contains('/read')) {
            markedRead = true;
            return jsonEncode({'success': true});
          }
          return jsonEncode({
            'success': true,
            'notifications': [
              {
                'id': 501,
                'notification_type': 'custom_pack_request',
                'title': 'New Custom Pack Request #77',
                'message': 'Rohan Sharma requested 20 Peti (480 units) of 500ml for "Royal Events".',
                'reference_id': 77,
                'is_read': false,
                'created_at': '2026-12-17T10:30:00Z',
              },
            ],
          });
        }
        if (p.endsWith('/custom-requests/77/')) {
          return jsonEncode({
            'success': true,
            'request': {
              'id': 77,
              'customer_name': 'Rohan Sharma',
              'client_name': 'Royal Events',
              'customer_phone': '9876543210',
              'bottle_size': '500ml',
              'bottle_type': 'Premium Clear PET',
              'packaging_type': 'Master Carton (Peti)',
              'label_type': 'Waterproof Glossy Sticker',
              'peti_quantity': 20,
              'quantity': 480,
              'status': 'submitted',
              'created_at': '2026-12-17T10:30:00Z',
            },
          });
        }
        if (p.endsWith('/custom-requests/')) {
          return jsonEncode({'success': true, 'requests': []});
        }
        if (p.contains('/orders/')) {
          return jsonEncode({'success': true, 'orders': []});
        }
        return jsonEncode({'success': true, 'data': []});
      });
      addTearDown(() => HttpOverrides.global = prevOverrides);

      await tester.pumpWidget(
        const MaterialApp(home: Scaffold(body: AdminDashboardScreen())),
      );

      // Advance past the 2-second initial live-alert timer
      await tester.pump(const Duration(seconds: 3));
      await tester.pumpAndSettle();

      expect(find.byType(AlertDialog), findsOneWidget);
      expect(find.text('NEW CUSTOM PACKAGE REQUEST RECEIVED'), findsOneWidget);
      expect(find.text('CPR-77'), findsOneWidget);
      expect(find.textContaining('Rohan Sharma (Royal Events)'), findsOneWidget);
      expect(find.textContaining('20 Peti (480 units)'), findsOneWidget);

      // Tap the action button in the dialog to navigate to AdminCustomPackRequestsScreen
      final viewBtn = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(ElevatedButton),
      );
      expect(viewBtn, findsOneWidget);
      await tester.ensureVisible(viewBtn);
      await tester.tap(viewBtn);
      await tester.pumpAndSettle();

      expect(markedRead, isTrue);
      expect(find.byType(AdminCustomPackRequestsScreen), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}
