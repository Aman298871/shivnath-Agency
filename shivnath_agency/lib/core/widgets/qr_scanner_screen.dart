import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../services/auth_service.dart';

class QrScannerScreen extends StatefulWidget {
  const QrScannerScreen({super.key});

  @override
  State<QrScannerScreen> createState() => _QrScannerScreenState();
}

class _QrScannerScreenState extends State<QrScannerScreen> {
  final MobileScannerController _controller = MobileScannerController();
  bool _isProcessing = false;
  String? _error;
  Map<String, dynamic>? _result;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _handleCode(String raw) async {
    if (_isProcessing || raw.isEmpty) return;
    setState(() {
      _isProcessing = true;
      _error = null;
    });

    final res = await AuthService().lookupQrToken(raw);
    if (!mounted) return;
    setState(() {
      _isProcessing = false;
      if (res['success'] == true && res['data'] is Map<String, dynamic>) {
        _result = res['data'] as Map<String, dynamic>;
      } else {
        _error = res['message']?.toString() ?? 'Invalid or unrecognized QR code.';
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Scan Water Wala QR')),
      body: Column(
        children: [
          Expanded(
            flex: 3,
            child: Stack(
              children: [
                MobileScanner(
                  controller: _controller,
                  onDetect: (capture) {
                    final code = capture.barcodes.firstOrNull?.rawValue;
                    if (code != null && _result == null) {
                      _handleCode(code);
                    }
                  },
                ),
                if (_isProcessing)
                  const Center(child: CircularProgressIndicator()),
              ],
            ),
          ),
          Expanded(
            flex: 2,
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_error != null)
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: Colors.red.shade50,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: Colors.red.shade200),
                      ),
                      child: Text(_error!, style: TextStyle(color: Colors.red.shade800)),
                    ),
                  if (_result != null) ...[
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              _result!['qr_type'] == 'ORDER'
                                  ? 'Order Identified: ${_result!['order_code']}'
                                  : 'Customer Identified: ${_result!['name']}',
                              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
                            ),
                            const SizedBox(height: 6),
                            if (_result!['qr_type'] == 'ORDER') ...[
                              Text('Status: ${_result!['status']}'),
                              Text('Total: ₹${_result!['grand_total']}'),
                              if (_result!['is_urgent'] == true)
                                Text('Urgent Fee: ₹${_result!['urgent_delivery_fee']}', style: const TextStyle(color: Colors.deepOrange)),
                            ] else ...[
                              Text('Phone: ${_result!['phone']}'),
                              Text('City: ${_result!['city']}'),
                              Text('Address: ${_result!['address']}'),
                            ],
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 10),
                    ElevatedButton(
                      onPressed: () => setState(() {
                        _result = null;
                        _error = null;
                      }),
                      child: const Text('Scan Another QR'),
                    ),
                  ] else if (_error == null)
                    const Text(
                      'Point your camera at a Water Wala Customer ID or Order Tracking QR code.',
                      textAlign: TextAlign.center,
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
