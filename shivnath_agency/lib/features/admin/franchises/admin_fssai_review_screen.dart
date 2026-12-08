import 'package:flutter/material.dart';
import '../../../core/repositories/franchise_repository.dart';
import '../../../core/widgets/app_toast.dart';
import '../../../core/widgets/document_preview_dialog.dart';
import 'admin_franchise_detail_screen.dart';

class AdminFssaiReviewScreen extends StatefulWidget {
  const AdminFssaiReviewScreen({super.key});

  @override
  State<AdminFssaiReviewScreen> createState() => _AdminFssaiReviewScreenState();
}

class _AdminFssaiReviewScreenState extends State<AdminFssaiReviewScreen> {
  final FranchiseRepository _repo = FranchiseRepository();
  bool _loading = true;
  String _statusFilter = 'ALL';
  String _search = '';
  Map<String, dynamic> _summary = {};
  List<Map<String, dynamic>> _items = [];

  static const List<Map<String, String>> _tabs = [
    {'key': 'ALL', 'label': 'All'},
    {'key': 'NEEDS_ACTION', 'label': 'Needs Action'},
    {'key': 'UNDER_REVIEW', 'label': 'Under Review'},
    {'key': 'VERIFICATION_SERVICE_UNAVAILABLE', 'label': 'Service Unavailable'},
    {'key': 'INVALID_CERTIFICATE', 'label': 'Invalid'},
    {'key': 'EXPIRED', 'label': 'Expired'},
    {'key': 'DOCUMENT_UNREADABLE', 'label': 'Unreadable'},
    {'key': 'BUSINESS_DETAILS_MISMATCH', 'label': 'Mismatch'},
    {'key': 'CORRECTION_REQUIRED', 'label': 'Correction'},
    {'key': 'REJECTED', 'label': 'Rejected'},
    {'key': 'APPROVED_WITH_EXCEPTION', 'label': 'Exception'},
    {'key': 'VERIFIED', 'label': 'Verified'},
    {'key': 'NOT_SUBMITTED', 'label': 'Not Submitted'},
  ];

  @override
  void initState() {
    super.initState();
    _loadQueue();
  }

  Future<void> _loadQueue() async {
    setState(() => _loading = true);
    final res = await _repo.getFssaiReviewQueue(status: _statusFilter, search: _search);
    if (!mounted) return;
    if (res['success'] == true) {
      final data = res['data'] as Map<String, dynamic>;
      setState(() {
        _summary = Map<String, dynamic>.from(data['summary'] ?? {});
        _items = List<Map<String, dynamic>>.from(
          (data['results'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)),
        );
        _loading = false;
      });
    } else {
      setState(() => _loading = false);
      AppToast.error(context, res['message']?.toString() ?? 'Failed to load FSSAI review queue.');
    }
  }

  Color _statusBg(String status) {
    switch (status.toUpperCase()) {
      case 'VERIFIED':
        return const Color(0xFFDCFCE7);
      case 'APPROVED_WITH_EXCEPTION':
        return const Color(0xFFFFEDD5);
      case 'UNDER_REVIEW':
      case 'VERIFICATION_SERVICE_UNAVAILABLE':
      case 'PENDING_VERIFICATION':
        return const Color(0xFFFEF3C7);
      case 'NOT_SUBMITTED':
        return const Color(0xFFF1F5F9);
      default:
        return const Color(0xFFFEE2E2);
    }
  }

  Color _statusFg(String status) {
    switch (status.toUpperCase()) {
      case 'VERIFIED':
        return const Color(0xFF15803D);
      case 'APPROVED_WITH_EXCEPTION':
        return const Color(0xFFC2410C);
      case 'UNDER_REVIEW':
      case 'VERIFICATION_SERVICE_UNAVAILABLE':
      case 'PENDING_VERIFICATION':
        return const Color(0xFFB45309);
      case 'NOT_SUBMITTED':
        return const Color(0xFF475569);
      default:
        return const Color(0xFFB91C1C);
    }
  }

  Future<void> _retryVerification(int franchiseId) async {
    final res = await _repo.reviewFssai(franchiseId: franchiseId, action: 'retry');
    if (!mounted) return;
    if (res['success'] == true) {
      AppToast.success(context, res['message']?.toString() ?? 'Verification re-run complete.');
      _loadQueue();
    } else {
      AppToast.error(context, res['message']?.toString() ?? 'Retry failed.');
    }
  }

  void _openActionDialog(Map<String, dynamic> item) {
    String selectedAction = 'mark_verified';
    final reasonCtrl = TextEditingController(text: item['fssai_rejection_reason']?.toString() ?? '');
    final notesCtrl = TextEditingController(text: item['fssai_notes']?.toString() ?? '');
    final evidenceCtrl = TextEditingController(text: item['fssai_exception_evidence']?.toString() ?? '');
    final refCtrl = TextEditingController();
    final bizCtrl = TextEditingController(
      text: item['fssai_business_name']?.toString() ?? item['business_name']?.toString() ?? '',
    );
    final excExpiryCtrl = TextEditingController(
      text: item['fssai_exception_expiry_date']?.toString() ?? '',
    );
    bool confirmCheck = false;
    bool saving = false;

    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => AlertDialog(
          title: Text('Review FSSAI — ${item['business_name']}'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'FSSAI #${item['fssai_number'] ?? 'N/A'} • Current: ${item['fssai_verification_status']}',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  value: selectedAction,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Admin Action',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                  items: const [
                    DropdownMenuItem(value: 'mark_verified', child: Text('Mark Verified (FoSCoS Confirmed)')),
                    DropdownMenuItem(value: 'request_correction', child: Text('Request Correction')),
                    DropdownMenuItem(value: 'request_reupload', child: Text('Request Clearer / New Upload')),
                    DropdownMenuItem(value: 'reject', child: Text('Reject Certificate')),
                    DropdownMenuItem(
                      value: 'approve_with_exception',
                      child: Text('Approve with Controlled Exception'),
                    ),
                  ],
                  onChanged: (v) => setModalState(() => selectedAction = v ?? 'mark_verified'),
                ),
                if (selectedAction == 'approve_with_exception') ...[
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFFF7ED),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFFDBA74)),
                    ),
                    child: const Text(
                      'WARNING: Exception approval does NOT mark FSSAI as VERIFIED. Reason & evidence are required and audited.',
                      style: TextStyle(fontSize: 11, color: Color(0xFF9A3412), fontWeight: FontWeight.w600),
                    ),
                  ),
                ],
                if (selectedAction == 'mark_verified') ...[
                  const SizedBox(height: 10),
                  TextField(
                    controller: bizCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Official FoSCoS Business Name',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: refCtrl,
                    decoration: const InputDecoration(
                      labelText: 'FoSCoS Reference / Receipt #',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    value: confirmCheck,
                    onChanged: (v) => setModalState(() => confirmCheck = v ?? false),
                    title: const Text(
                      'I confirmed license validity & business details on FoSCoS.',
                      style: TextStyle(fontSize: 12),
                    ),
                  ),
                ],
                if (selectedAction != 'mark_verified') ...[
                  const SizedBox(height: 10),
                  TextField(
                    controller: reasonCtrl,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      labelText: 'Mandatory Reason / Justification *',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                ],
                if (selectedAction == 'approve_with_exception') ...[
                  const SizedBox(height: 8),
                  TextField(
                    controller: evidenceCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Supporting Evidence / Receipt *',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: excExpiryCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Temporary Exception Expiry (YYYY-MM-DD)',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                ],
                const SizedBox(height: 8),
                TextField(
                  controller: notesCtrl,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    labelText: 'Admin Remarks / Notes',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: saving ? null : () => Navigator.pop(ctx), child: const Text('Cancel')),
            ElevatedButton(
              onPressed: saving
                  ? null
                  : () async {
                      setModalState(() => saving = true);
                      final res = await _repo.reviewFssai(
                        franchiseId: item['franchise_id'] as int,
                        action: selectedAction,
                        reason: reasonCtrl.text.trim(),
                        notes: notesCtrl.text.trim(),
                        evidence: evidenceCtrl.text.trim(),
                        officialBusinessName: bizCtrl.text.trim(),
                        officialReference: refCtrl.text.trim(),
                        exceptionExpiryDate: excExpiryCtrl.text.trim(),
                        confirmAuthoritativeCheck: selectedAction != 'mark_verified' || confirmCheck,
                      );
                      if (!mounted) return;
                      setModalState(() => saving = false);
                      if (res['success'] == true) {
                        Navigator.pop(ctx);
                        AppToast.success(context, res['message']?.toString() ?? 'FSSAI status updated.');
                        _loadQueue();
                      } else {
                        AppToast.error(context, res['message']?.toString() ?? 'Failed to apply action.');
                      }
                    },
              child: Text(saving ? 'Saving...' : 'Submit'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text('FSSAI Verification Review'),
        actions: [
          IconButton(icon: const Icon(Icons.refresh_rounded), onPressed: _loadQueue),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: TextField(
              decoration: InputDecoration(
                hintText: 'Search business, city, or FSSAI #...',
                prefixIcon: const Icon(Icons.search_rounded),
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                isDense: true,
              ),
              onSubmitted: (val) {
                _search = val;
                _loadQueue();
              },
            ),
          ),
          SizedBox(
            height: 44,
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              scrollDirection: Axis.horizontal,
              itemCount: _tabs.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (_, idx) {
                final t = _tabs[idx];
                final key = t['key']!;
                final selected = _statusFilter == key;
                final count = _summary[key];
                return ChoiceChip(
                  label: Text(count != null ? '${t['label']} ($count)' : t['label']!),
                  selected: selected,
                  onSelected: (_) {
                    setState(() => _statusFilter = key);
                    _loadQueue();
                  },
                );
              },
            ),
          ),
          const SizedBox(height: 8),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _items.isEmpty
                    ? const Center(child: Text('No FSSAI records in this status queue.'))
                    : ListView.separated(
                        padding: const EdgeInsets.all(16),
                        itemCount: _items.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 12),
                        itemBuilder: (_, idx) {
                          final item = _items[idx];
                          final st = (item['fssai_verification_status'] ?? 'PENDING_VERIFICATION').toString();
                          final doc = item['document'] as Map<String, dynamic>?;
                          final docUrl = doc?['document_url']?.toString() ?? '';
                          return Container(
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
                                  children: [
                                    Expanded(
                                      child: Text(
                                        item['business_name']?.toString() ?? 'Franchise',
                                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                                      ),
                                    ),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                      decoration: BoxDecoration(
                                        color: _statusBg(st),
                                        borderRadius: BorderRadius.circular(20),
                                      ),
                                      child: Text(
                                        st,
                                        style: TextStyle(
                                          color: _statusFg(st),
                                          fontWeight: FontWeight.w700,
                                          fontSize: 11,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  '${item['application_id']} • FSSAI: ${item['fssai_number'] ?? 'N/A'} • Attempts: ${item['fssai_verification_attempts'] ?? 0}',
                                  style: const TextStyle(fontSize: 12, color: Color(0xFF475569)),
                                ),
                                if ((item['fssai_rejection_reason'] ?? '').toString().isNotEmpty ||
                                    (item['fssai_notes'] ?? '').toString().isNotEmpty) ...[
                                  const SizedBox(height: 6),
                                  Text(
                                    (item['fssai_rejection_reason'] ?? item['fssai_notes']).toString(),
                                    style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                                  ),
                                ],
                                const SizedBox(height: 10),
                                Wrap(
                                  spacing: 8,
                                  runSpacing: 8,
                                  children: [
                                    if (docUrl.isNotEmpty)
                                      OutlinedButton.icon(
                                        icon: const Icon(Icons.visibility_rounded, size: 16),
                                        label: const Text('Preview'),
                                        onPressed: () {
                                          DocumentPreviewDialog.show(
                                            context: context,
                                            title: 'FSSAI Certificate — ${item['business_name']}',
                                            documentUrl: docUrl,
                                            documentNumber: item['fssai_number']?.toString(),
                                            documentType: 'FSSAI_CERTIFICATE',
                                            verificationStatus: st,
                                          );
                                        },
                                      ),
                                    OutlinedButton.icon(
                                      icon: const Icon(Icons.refresh_rounded, size: 16),
                                      label: const Text('Retry'),
                                      onPressed: () => _retryVerification(item['franchise_id'] as int),
                                    ),
                                    ElevatedButton.icon(
                                      icon: const Icon(Icons.gavel_rounded, size: 16),
                                      label: const Text('Review'),
                                      onPressed: () => _openActionDialog(item),
                                    ),
                                    TextButton(
                                      onPressed: () {
                                        Navigator.push(
                                          context,
                                          MaterialPageRoute(
                                            builder: (_) => AdminFranchiseDetailScreen(
                                              franchiseId: item['franchise_id'] as int,
                                              franchiseName: item['business_name']?.toString() ?? 'Franchise',
                                            ),
                                          ),
                                        );
                                      },
                                      child: const Text('Details & Audit'),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }
}
