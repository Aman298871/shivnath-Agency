import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/constants/app_constants.dart';
import '../../../core/services/session_service.dart';
import '../../../core/repositories/app_repositories.dart';
import '../../../core/utils/app_toast.dart';
import '../../../core/widgets/document_preview_dialog.dart';

class AdminFranchiseDetailScreen extends StatefulWidget {
  final int franchiseId;
  final String franchiseName;

  const AdminFranchiseDetailScreen({
    super.key,
    required this.franchiseId,
    required this.franchiseName,
  });

  @override
  State<AdminFranchiseDetailScreen> createState() =>
      _AdminFranchiseDetailScreenState();
}

class _AdminFranchiseDetailScreenState extends State<AdminFranchiseDetailScreen>
    with SingleTickerProviderStateMixin {
  final FranchiseRepository _franchiseService = FranchiseRepository();
  final InventoryRepository _inventoryService = InventoryRepository();
  final AuthRepository _authRepository = AuthRepository();
  bool isLoading = true;
  String? errorMessage;
  Map<String, dynamic>? detailData;
  late TabController _tabController;

  // KYC Documents
  List<Map<String, dynamic>> _kycDocs = [];
  bool _loadingDocs = false;

  // Credit Profile & Aging + Account Ledger
  Map<String, dynamic>? _creditProfile;
  Map<String, dynamic>? _agingReport;
  Map<String, dynamic>? _accountDetail;
  bool _loadingCredit = false;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 4, vsync: this);
    _loadDetail();
    _loadKycDocs();
    _loadCreditProfile();
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  Future<void> _loadDetail() async {
    setState(() {
      isLoading = true;
      errorMessage = null;
    });

    final res = await _franchiseService.getFranchiseDetail(widget.franchiseId);
    if (!mounted) return;

    if (res['success'] == true && res['data'] is Map) {
      setState(() {
        isLoading = false;
        detailData = Map<String, dynamic>.from(res['data']);
      });
    } else {
      setState(() {
        isLoading = false;
        errorMessage =
            res['message']?.toString() ?? 'Unable to load franchise details.';
      });
    }
  }

  Future<void> _loadKycDocs() async {
    setState(() => _loadingDocs = true);
    final res = await _franchiseService.getFranchiseDocuments(widget.franchiseId);
    if (!mounted) return;
    if (res['success'] == true) {
      final data = res['data'];
      final docsList = data is Map ? (data['documents'] ?? []) : (data is List ? data : []);
      setState(() {
        _kycDocs = List<Map<String, dynamic>>.from(
          (docsList as List).map((d) => Map<String, dynamic>.from(d as Map)),
        );
        _loadingDocs = false;
      });
    } else {
      setState(() => _loadingDocs = false);
    }
  }

  Future<void> _verifyDoc(int docId, String action) async {
    String? rejectionReason;
    if (action == 'REJECTED') {
      rejectionReason = await _showRejectionDialog();
      if (rejectionReason == null) return; // cancelled
    }

    final res = await _franchiseService.verifyFranchiseDocument(
      docId: docId,
      action: action,
      rejectionReason: rejectionReason ?? '',
    );
    if (!mounted) return;

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(res['message']?.toString() ?? (res['success'] == true ? 'Done!' : 'Error')),
        backgroundColor: res['success'] == true ? const Color(0xFF16A34A) : Colors.red,
        behavior: SnackBarBehavior.floating,
      ),
    );

    if (res['success'] == true) {
      _loadKycDocs();
    }
  }

  Future<String?> _showRejectionDialog() async {
    final ctrl = TextEditingController();
    String? localError;
    return showDialog<String>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          actionsOverflowDirection: VerticalDirection.down,
          actionsOverflowButtonSpacing: 8,
          title: const Row(
            children: [
              Icon(Icons.report_problem_rounded, color: Color(0xFFDC2626)),
              SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Mandatory Rejection Reason',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                ),
              ),
            ],
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Specify the regulatory or verification defect (e.g. invalid FSSAI number, illegible certificate, expired license, mismatched business name):',
                  style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: ctrl,
                  maxLines: 3,
                  autofocus: true,
                  decoration: InputDecoration(
                    hintText: 'Enter specific reason for rejection...',
                    border: const OutlineInputBorder(),
                    errorText: localError,
                  ),
                  onChanged: (val) {
                    if (localError != null && val.trim().isNotEmpty) {
                      setDialogState(() => localError = null);
                    }
                  },
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, null),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFFDC2626),
                foregroundColor: Colors.white,
              ),
              onPressed: () {
                final reason = ctrl.text.trim();
                if (reason.isEmpty) {
                  setDialogState(() {
                    localError = 'A detailed rejection reason is required for compliance audit.';
                  });
                  return;
                }
                Navigator.pop(ctx, reason);
              },
              child: const Text('Reject Document'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _loadCreditProfile() async {
    setState(() => _loadingCredit = true);
    try {
      final cpRes = await _inventoryService.getDealerCreditProfile(widget.franchiseId);
      final agRes = await _inventoryService.getDealerAgingReport(widget.franchiseId);
      final accRes = await _inventoryService.getFranchiseAccountDetail(widget.franchiseId);
      if (!mounted) return;
      setState(() {
        if (cpRes['success'] == true) {
          _creditProfile = Map<String, dynamic>.from(cpRes['data'] ?? cpRes);
        }
        if (agRes['success'] == true) {
          _agingReport = Map<String, dynamic>.from(agRes['data'] ?? agRes);
        }
        if (accRes['success'] == true) {
          _accountDetail = Map<String, dynamic>.from(accRes['data'] ?? accRes);
        }
        _loadingCredit = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loadingCredit = false);
    }
  }

  Future<void> _exportFranchiseStatement(String fmt) async {
    final token = await SessionService().getAccessToken();
    final url =
        '${AppConstants.apiBaseUrl}/api/billing/franchise-accounts/${widget.franchiseId}/statement/export/?format=$fmt${token != null && token.isNotEmpty ? '&token=$token' : ''}';
    final uri = Uri.parse(url);
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  Future<void> _showRecordFranchisePaymentDialog() async {
    final amtCtrl = TextEditingController();
    final refCtrl = TextEditingController();
    final notesCtrl = TextEditingController();
    String mode = 'BANK_TRANSFER';
    String allocMode = 'AUTO_FIFO';
    bool submitting = false;

    await showDialog(
      context: context,
      builder: (dlgCtx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: const Text('Record Franchise Payment'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: amtCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'Amount (₹)', isDense: true),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: mode,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Payment Mode', isDense: true),
                  items: const [
                    DropdownMenuItem(value: 'BANK_TRANSFER', child: Text('Bank Transfer (NEFT/RTGS)', overflow: TextOverflow.ellipsis)),
                    DropdownMenuItem(value: 'UPI', child: Text('UPI', overflow: TextOverflow.ellipsis)),
                    DropdownMenuItem(value: 'CASH', child: Text('Cash', overflow: TextOverflow.ellipsis)),
                    DropdownMenuItem(value: 'CHEQUE', child: Text('Cheque', overflow: TextOverflow.ellipsis)),
                    DropdownMenuItem(value: 'OTHER', child: Text('Other', overflow: TextOverflow.ellipsis)),
                  ],
                  onChanged: (v) => setDlgState(() => mode = v ?? 'BANK_TRANSFER'),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: allocMode,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Allocation Strategy', isDense: true),
                  items: const [
                    DropdownMenuItem(value: 'AUTO_FIFO', child: Text('Auto-FIFO (Oldest Invoices, excess -> Advance)', overflow: TextOverflow.ellipsis)),
                    DropdownMenuItem(value: 'ADVANCE', child: Text('Hold as Unallocated Advance Credit', overflow: TextOverflow.ellipsis)),
                  ],
                  onChanged: (v) => setDlgState(() => allocMode = v ?? 'AUTO_FIFO'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: refCtrl,
                  decoration: const InputDecoration(labelText: 'Reference / UTR #', isDense: true),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: notesCtrl,
                  decoration: const InputDecoration(labelText: 'Notes', isDense: true),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(dlgCtx), child: const Text('Cancel')),
            ElevatedButton(
              onPressed: submitting
                  ? null
                  : () async {
                      final amt = double.tryParse(amtCtrl.text.trim()) ?? 0.0;
                      if (amt <= 0) {
                        AppToast.error(context, 'Enter a valid amount > 0');
                        return;
                      }
                      setDlgState(() => submitting = true);
                      final res = await _inventoryService.recordFranchisePayment(
                        widget.franchiseId,
                        {
                          'amount': amt,
                          'payment_mode': mode,
                          'allocation_mode': allocMode,
                          'reference_number': refCtrl.text.trim(),
                          'remarks': notesCtrl.text.trim(),
                        },
                      );
                      setDlgState(() => submitting = false);
                      if (!mounted) return;
                      if (res['success'] == true) {
                        Navigator.pop(dlgCtx);
                        AppToast.success(context, res['message']?.toString() ?? 'Payment recorded.');
                        _loadCreditProfile();
                      } else {
                        AppToast.error(context, res['message']?.toString() ?? 'Failed to record payment');
                      }
                    },
              child: const Text('Record Payment'),
            ),
          ],
        ),
      ),
    );
    amtCtrl.dispose();
    refCtrl.dispose();
    notesCtrl.dispose();
  }

  Future<void> _showEditCreditDialog() async {
    final limitCtrl = TextEditingController(
      text: _creditProfile != null
          ? (_creditProfile!['credit_limit']?.toString() ?? '0')
          : '0',
    );
    final termsCtrl = TextEditingController(
      text: _creditProfile != null
          ? (_creditProfile!['payment_terms_days']?.toString() ?? '15')
          : '15',
    );
    String creditStatus = _creditProfile?['credit_status']?.toString() ?? 'ACTIVE';

    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          actionsOverflowDirection: VerticalDirection.down,
          actionsOverflowButtonSpacing: 8,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          title: const Row(
            children: [
              Icon(Icons.edit_note_rounded, color: Color(0xFF0284C7)),
              SizedBox(width: 8),
              Expanded(child: Text('Edit Credit & Billing', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold))),
            ],
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Credit Limit (₹)', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                const SizedBox(height: 6),
                TextField(
                  controller: limitCtrl,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: InputDecoration(
                    prefixText: '₹ ',
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  ),
                ),
                const SizedBox(height: 16),
                const Text('Payment Terms (Days)', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                const SizedBox(height: 6),
                TextField(
                  controller: termsCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    suffixText: 'Days',
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  ),
                ),
                const SizedBox(height: 16),
                const Text('Credit Status', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                const SizedBox(height: 6),
                DropdownButtonFormField<String>(
                  isExpanded: true,
                  initialValue: ['ACTIVE', 'SUSPENDED', 'BLOCKED', 'UNDER_REVIEW'].contains(creditStatus)
                      ? creditStatus
                      : 'ACTIVE',
                  items: const [
                    DropdownMenuItem(value: 'ACTIVE', child: Text('ACTIVE (Normal)', overflow: TextOverflow.ellipsis)),
                    DropdownMenuItem(value: 'UNDER_REVIEW', child: Text('UNDER_REVIEW', overflow: TextOverflow.ellipsis)),
                    DropdownMenuItem(value: 'SUSPENDED', child: Text('SUSPENDED (Grace)', overflow: TextOverflow.ellipsis)),
                    DropdownMenuItem(value: 'BLOCKED', child: Text('BLOCKED (No Orders)', overflow: TextOverflow.ellipsis)),
                  ],
                  onChanged: (val) {
                    if (val != null) setDialogState(() => creditStatus = val);
                  },
                  decoration: InputDecoration(
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFF0284C7),
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
              ),
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Save Changes'),
            ),
          ],
        ),
      ),
    );

    if (saved == true) {
      final double? parsedLimit = double.tryParse(limitCtrl.text.trim());
      final int? parsedDays = int.tryParse(termsCtrl.text.trim());
      if (parsedLimit == null) {
        if (mounted) AppToast.error(context, 'Please enter a valid credit limit amount');
        return;
      }
      final res = await _inventoryService.updateDealerCreditProfile(
        dealerId: widget.franchiseId,
        creditLimit: parsedLimit,
        paymentTermsDays: parsedDays ?? 15,
        creditStatus: creditStatus,
      );
      if (!mounted) return;
      if (res['success'] == true) {
        AppToast.success(context, 'Credit profile updated successfully');
        _loadCreditProfile();
      } else {
        AppToast.error(context, res['message']?.toString() ?? 'Failed to update credit profile');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: Text(widget.franchiseName),
        actions: [
          IconButton(
            tooltip: 'Reset Password',
            icon: const Icon(Icons.lock_reset, color: Color(0xFFD97706)),
            onPressed: () {
              final franchise = Map<String, dynamic>.from(detailData?['franchise'] as Map? ?? {});
              _showFranchiseResetPasswordDialog(franchise);
            },
          ),
          IconButton(
            tooltip: 'Refresh',
            icon: const Icon(Icons.refresh),
            onPressed: () {
              _loadDetail();
              _loadKycDocs();
              _loadCreditProfile();
            },
          ),
        ],
      ),
      body: isLoading
          ? const Center(child: CircularProgressIndicator())
          : errorMessage != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Icon(Icons.error_outline, size: 48, color: Colors.red),
                    const SizedBox(height: 12),
                    Text(errorMessage!, style: const TextStyle(fontSize: 14)),
                    const SizedBox(height: 16),
                    ElevatedButton(
                      onPressed: _loadDetail,
                      child: const Text('Try Again'),
                    ),
                  ],
                ),
              ),
            )
          : _buildContent(),
    );
  }

  Widget _buildContent() {
    final franchise = Map<String, dynamic>.from(detailData?['franchise'] as Map? ?? {});
    final summary = detailData?['summary'] as Map? ?? {};
    final servedCustomers = (detailData?['served_customers'] as List? ?? []);
    final registeredCustomers = (detailData?['registered_customers'] as List? ?? []);
    final orders = (detailData?['orders'] as List? ?? []);
    final stockCycles = (detailData?['stock_cycles'] as List? ?? []);

    // Count pending docs for badge
    final pendingDocs = _kycDocs.where((d) => d['verification_status'] == 'PENDING').length;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 1100),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Franchise Overview Card
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                  boxShadow: const [
                    BoxShadow(
                      color: Color(0x08000000),
                      blurRadius: 10,
                      offset: Offset(0, 4),
                    ),
                  ],
                ),
                child: Row(
                  children: [
                    Container(
                      width: 56,
                      height: 56,
                      decoration: BoxDecoration(
                        color: const Color(0xFFE0F2FE),
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: const Icon(Icons.storefront_rounded, color: Color(0xFF0284C7), size: 30),
                    ),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Flexible(
                                child: Text(
                                  franchise['business_name']?.toString() ?? widget.franchiseName,
                                  style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              const SizedBox(width: 10),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                decoration: BoxDecoration(
                                  color: franchise['status'] == 'approved'
                                      ? const Color(0xFFDCFCE7)
                                      : franchise['status'] == 'rejected'
                                          ? const Color(0xFFFEE2E2)
                                          : const Color(0xFFFEF3C7),
                                  borderRadius: BorderRadius.circular(6),
                                ),
                                child: Text(
                                  (franchise['status']?.toString() ?? 'Pending').toUpperCase(),
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w700,
                                    color: franchise['status'] == 'approved'
                                        ? const Color(0xFF16A34A)
                                        : franchise['status'] == 'rejected'
                                            ? const Color(0xFFDC2626)
                                            : const Color(0xFFD97706),
                                  ),
                                ),
                              ),
                              if (pendingDocs > 0) ...[
                                const SizedBox(width: 8),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFFFEF3C7),
                                    borderRadius: BorderRadius.circular(6),
                                    border: Border.all(color: const Color(0xFFFCD34D)),
                                  ),
                                  child: Text(
                                    '$pendingDocs KYC Pending',
                                    style: const TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w700,
                                      color: Color(0xFFD97706),
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Owner: ${franchise['owner_name'] ?? 'N/A'} • Territory: ${franchise['territory'] ?? 'Unassigned'} • City: ${franchise['city'] ?? ''}',
                            style: const TextStyle(color: Color(0xFF64748B), fontSize: 13),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            'Phone: ${franchise['phone'] ?? 'N/A'} • Email: ${franchise['email'] ?? 'N/A'}',
                            style: const TextStyle(color: Color(0xFF64748B), fontSize: 12),
                          ),
                          const SizedBox(height: 8),
                          OutlinedButton.icon(
                            style: OutlinedButton.styleFrom(
                              foregroundColor: const Color(0xFFB45309),
                              side: const BorderSide(color: Color(0xFFF59E0B)),
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              visualDensity: VisualDensity.compact,
                            ),
                            icon: const Icon(Icons.lock_reset_rounded, size: 16),
                            label: const Text('Reset Password (Admin Assisted)', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                            onPressed: () => _showFranchiseResetPasswordDialog(franchise),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),

              const SizedBox(height: 18),

              // Authoritative FSSAI Regulatory Details Card
              _buildFssaiDetailsCard(franchise),

              if (franchise['status'] == 'pending') ...[
                const SizedBox(height: 16),
                _buildApplicationDecisionBar(franchise),
              ],

              const SizedBox(height: 18),

              // 4 Summary Metrics
              Row(
                children: [
                  Expanded(child: _metricCard(
                    title: 'Customers Served',
                    value: '${summary['customers_served_count'] ?? servedCustomers.length}',
                    subtitle: 'Currently fulfilling',
                    icon: Icons.local_shipping_outlined,
                    color: const Color(0xFF0284C7),
                  )),
                  const SizedBox(width: 12),
                  Expanded(child: _metricCard(
                    title: 'Registered Cust.',
                    value: '${summary['registered_customers_count'] ?? registeredCustomers.length}',
                    subtitle: 'Direct registration',
                    icon: Icons.how_to_reg_outlined,
                    color: const Color(0xFF16A34A),
                  )),
                  const SizedBox(width: 12),
                  Expanded(child: _metricCard(
                    title: 'Total Orders',
                    value: '${summary['total_orders_count'] ?? orders.length}',
                    subtitle: 'Historical orders',
                    icon: Icons.shopping_bag_outlined,
                    color: const Color(0xFFD97706),
                  )),
                  const SizedBox(width: 12),
                  Expanded(child: _metricCard(
                    title: 'KYC Documents',
                    value: '${_kycDocs.length}',
                    subtitle: '$pendingDocs pending review',
                    icon: Icons.verified_user_outlined,
                    color: pendingDocs > 0 ? const Color(0xFFD97706) : const Color(0xFF9333EA),
                  )),
                ],
              ),

              const SizedBox(height: 24),

              // Tab Bar
              Container(
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                ),
                child: TabBar(
                  controller: _tabController,
                  isScrollable: true,
                  tabAlignment: TabAlignment.start,
                  labelColor: const Color(0xFF0284C7),
                  unselectedLabelColor: const Color(0xFF64748B),
                  indicatorColor: const Color(0xFF0284C7),
                  tabs: [
                    const Tab(
                      icon: Icon(Icons.people_outline_rounded, size: 18),
                      text: 'Customers',
                    ),
                    const Tab(
                      icon: Icon(Icons.receipt_long_rounded, size: 18),
                      text: 'Orders & Stock',
                    ),
                    Tab(
                      icon: Stack(
                        clipBehavior: Clip.none,
                        children: [
                          const Icon(Icons.badge_outlined, size: 18),
                          if (pendingDocs > 0)
                            Positioned(
                              top: -4,
                              right: -6,
                              child: Container(
                                padding: const EdgeInsets.all(2),
                                decoration: const BoxDecoration(
                                  color: Colors.red,
                                  shape: BoxShape.circle,
                                ),
                                child: Text(
                                  '$pendingDocs',
                                  style: const TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.bold),
                                ),
                              ),
                            ),
                        ],
                      ),
                      text: 'KYC Documents',
                    ),
                    const Tab(
                      icon: Icon(Icons.account_balance_wallet_outlined, size: 18),
                      text: 'Credit & Billing',
                    ),
                  ],
                ),
              ),

              const SizedBox(height: 16),

              // Tab Views
              SizedBox(
                height: 600,
                child: TabBarView(
                  controller: _tabController,
                  children: [
                    _buildCustomersTab(servedCustomers, registeredCustomers),
                    _buildOrdersTab(orders, stockCycles),
                    _buildKycDocsTab(),
                    _buildCreditBillingTab(),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _metricCard({
    required String title,
    required String value,
    required String subtitle,
    required IconData icon,
    required Color color,
  }) {
    return Container(
      padding: const EdgeInsets.all(16),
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
              Icon(icon, size: 18, color: color),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  title,
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(0xFF64748B)),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(value, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: color)),
          const SizedBox(height: 2),
          Text(subtitle, style: const TextStyle(fontSize: 10, color: Color(0xFF94A3B8))),
        ],
      ),
    );
  }

  Widget _buildKycDocsTab() {
    if (_loadingDocs) {
      return const Center(child: CircularProgressIndicator());
    }

    if (_kycDocs.isEmpty) {
      return Container(
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: const Center(
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(Icons.folder_open_rounded, size: 52, color: Color(0xFF94A3B8)),
              SizedBox(height: 12),
              Text(
                'No KYC documents uploaded yet.',
                style: TextStyle(fontSize: 15, color: Color(0xFF64748B)),
              ),
              SizedBox(height: 6),
              Text(
                'Documents will appear here once the franchise submits them.',
                style: TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
              ),
            ],
          ),
        ),
      );
    }

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: ListView.separated(
        padding: const EdgeInsets.all(14),
        itemCount: _kycDocs.length,
        separatorBuilder: (_, _) => const Divider(height: 1, color: Color(0xFFF1F5F9)),
        itemBuilder: (ctx, i) {
          final doc = _kycDocs[i];
          final docStatus = doc['verification_status']?.toString() ?? 'PENDING';
          final docType = doc['document_type_display']?.toString() ?? doc['document_type']?.toString() ?? 'Document';
          final docNumber = doc['document_number']?.toString() ?? '';
          final uploadedAt = (doc['uploaded_at']?.toString() ?? '').split('T').first;
          final docUrl = doc['document_url']?.toString() ?? '';

          Color statusColor;
          IconData statusIcon;
          Color statusBg;

          switch (docStatus) {
            case 'VERIFIED':
              statusColor = const Color(0xFF16A34A);
              statusBg = const Color(0xFFDCFCE7);
              statusIcon = Icons.verified_rounded;
              break;
            case 'REJECTED':
              statusColor = const Color(0xFFDC2626);
              statusBg = const Color(0xFFFEE2E2);
              statusIcon = Icons.cancel_rounded;
              break;
            default:
              statusColor = const Color(0xFFD97706);
              statusBg = const Color(0xFFFEF3C7);
              statusIcon = Icons.pending_rounded;
          }

          return Padding(
            padding: const EdgeInsets.symmetric(vertical: 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(
                        color: statusBg,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Icon(statusIcon, color: statusColor, size: 22),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Flexible(
                                child: Text(
                                  docType,
                                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              const SizedBox(width: 8),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFF1F5F9),
                                  borderRadius: BorderRadius.circular(4),
                                  border: Border.all(color: const Color(0xFFCBD5E1)),
                                ),
                                child: Text(
                                  'v${doc['version'] ?? 1}',
                                  style: const TextStyle(fontSize: 10, fontWeight: FontWeight.bold, color: Color(0xFF475569)),
                                ),
                              ),
                            ],
                          ),
                          if (docNumber.isNotEmpty)
                            Text(
                              'Document No: $docNumber',
                              style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                            ),
                          Text(
                            'Uploaded: $uploadedAt',
                            style: const TextStyle(fontSize: 11, color: Color(0xFF94A3B8)),
                          ),
                        ],
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                      decoration: BoxDecoration(
                        color: statusBg,
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(color: statusColor.withValues(alpha: 0.4)),
                      ),
                      child: Text(
                        docStatus,
                        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: statusColor),
                      ),
                    ),
                  ],
                ),
                if (doc['rejection_reason']?.toString().isNotEmpty == true) ...[
                  const SizedBox(height: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEE2E2),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      'Rejection Reason: ${doc['rejection_reason']}',
                      style: const TextStyle(fontSize: 12, color: Color(0xFFDC2626)),
                    ),
                  ),
                ],
                if (docStatus == 'PENDING') ...[
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          style: OutlinedButton.styleFrom(
                            side: const BorderSide(color: Color(0xFFDC2626)),
                            foregroundColor: const Color(0xFFDC2626),
                            padding: const EdgeInsets.symmetric(vertical: 8),
                          ),
                          onPressed: () => _verifyDoc(doc['id'] as int, 'REJECTED'),
                          icon: const Icon(Icons.close_rounded, size: 16),
                          label: const Text('Reject', style: TextStyle(fontWeight: FontWeight.w700)),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF16A34A),
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 8),
                          ),
                          onPressed: () => _verifyDoc(doc['id'] as int, 'VERIFIED'),
                          icon: const Icon(Icons.check_rounded, size: 16),
                          label: const Text('Verify & Approve', style: TextStyle(fontWeight: FontWeight.w700)),
                        ),
                      ),
                    ],
                  ),
                ],
                if (docStatus == 'VERIFIED') ...[
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      const Icon(Icons.check_circle_rounded, color: Color(0xFF16A34A), size: 16),
                      const SizedBox(width: 6),
                      Text(
                        doc['verified_at'] != null
                            ? 'Verified on ${doc['verified_at'].toString().split('T').first}'
                            : 'Document Verified',
                        style: const TextStyle(fontSize: 12, color: Color(0xFF16A34A), fontWeight: FontWeight.w600),
                      ),
                      if (doc['verified_by'] != null) ...[
                        const Text(' by ', style: TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                        Text(
                          doc['verified_by'].toString(),
                          style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                        ),
                      ],
                    ],
                  ),
                ],
                if (docUrl.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  InkWell(
                    borderRadius: BorderRadius.circular(8),
                    onTap: () {
                      DocumentPreviewDialog.show(
                        context: context,
                        title: '${doc['document_type_display'] ?? doc['document_type'] ?? 'KYC Document'} - ${widget.franchiseName}',
                        documentUrl: docUrl,
                        documentNumber: doc['document_number']?.toString(),
                        documentType: doc['document_type']?.toString(),
                        verificationStatus: docStatus,
                      );
                    },
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEFF6FF),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: const Color(0xFF93C5FD)),
                      ),
                      child: Row(
                        children: [
                          const Icon(Icons.description_rounded, size: 18, color: Color(0xFF0284C7)),
                          const SizedBox(width: 8),
                          const Expanded(
                            child: Text(
                              'VIEW ATTACHED DOCUMENT',
                              style: TextStyle(fontSize: 12, color: Color(0xFF0369A1), fontWeight: FontWeight.w700, letterSpacing: 0.3),
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                            decoration: BoxDecoration(
                              color: const Color(0xFF0284C7),
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: const Row(
                              children: [
                                Icon(Icons.visibility_rounded, size: 13, color: Colors.white),
                                SizedBox(width: 4),
                                Text(
                                  'VIEW',
                                  style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
                if (doc['verification_logs'] is List && (doc['verification_logs'] as List).isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Container(
                    decoration: BoxDecoration(
                      color: const Color(0xFFF8FAFC),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFE2E8F0)),
                    ),
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            const Icon(Icons.history_rounded, size: 15, color: Color(0xFF64748B)),
                            const SizedBox(width: 6),
                            Text(
                              'Audit Trail (${(doc['verification_logs'] as List).length} decision${(doc['verification_logs'] as List).length > 1 ? 's' : ''})',
                              style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF475569)),
                            ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        ...((doc['verification_logs'] as List).map((logItem) {
                          final log = Map<String, dynamic>.from(logItem as Map);
                          final action = (log['action']?.toString() ?? '').toUpperCase();
                          final isReject = action == 'REJECTED';
                          final reviewer = log['verified_by_name'] ?? log['verified_by_phone'] ?? 'Admin';
                          final ver = log['version']?.toString() ?? '1';
                          final notes = log['notes']?.toString() ?? '';
                          final at = (log['verified_at']?.toString() ?? '').replaceFirst('T', ' ').split('.').first;
                          return Padding(
                            padding: const EdgeInsets.only(bottom: 6),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Icon(
                                  isReject ? Icons.cancel_outlined : Icons.check_circle_outline,
                                  size: 14,
                                  color: isReject ? const Color(0xFFDC2626) : const Color(0xFF16A34A),
                                ),
                                const SizedBox(width: 6),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        '$action (v$ver) by $reviewer • $at',
                                        style: TextStyle(
                                          fontSize: 10,
                                          fontWeight: FontWeight.bold,
                                          color: isReject ? const Color(0xFFB91C1C) : const Color(0xFF15803D),
                                        ),
                                      ),
                                      if (notes.isNotEmpty)
                                        Text(
                                          'Reason/Notes: $notes',
                                          style: TextStyle(
                                            fontSize: 11,
                                            color: isReject ? const Color(0xFF7F1D1D) : const Color(0xFF334155),
                                          ),
                                        ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          );
                        })),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _buildCustomersTab(List<dynamic> servedList, List<dynamic> registeredList) {
    if (servedList.isEmpty && registeredList.isEmpty) {
      return const Center(child: Text('No customers associated with this franchise yet.'));
    }

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: ListView.separated(
        padding: const EdgeInsets.all(12),
        itemCount: servedList.length,
        separatorBuilder: (_, _) => const Divider(height: 1, color: Color(0xFFF1F5F9)),
        itemBuilder: (ctx, index) {
          final c = servedList[index] as Map? ?? {};
          final isRegisteredToThis = registeredList.any((r) => r['id'] == c['id']);

          return ListTile(
            leading: const CircleAvatar(
              backgroundColor: Color(0xFFE0F2FE),
              child: Icon(Icons.person_outline, color: Color(0xFF0284C7)),
            ),
            title: Row(
              children: [
                Text(
                  c['name']?.toString() ?? 'Customer',
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration: BoxDecoration(
                    color: isRegisteredToThis ? const Color(0xFFDCFCE7) : const Color(0xFFEFF6FF),
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(
                    isRegisteredToThis ? 'Registered & Serving' : 'Served (Other Franchise)',
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w600,
                      color: isRegisteredToThis ? const Color(0xFF16A34A) : const Color(0xFF1D4ED8),
                    ),
                  ),
                ),
              ],
            ),
            subtitle: Text(
              'Phone: ${c['phone'] ?? ''} • Territory: ${c['territory'] ?? 'Default'} • Orders: ${c['orders_count'] ?? 0}',
              style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
            ),
            trailing: Text(
              '${c['active_stock'] ?? 0} active jars',
              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(0xFF0284C7)),
            ),
          );
        },
      ),
    );
  }

  Widget _buildOrdersTab(List<dynamic> orders, List<dynamic> stockCycles) {
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: orders.isEmpty
          ? const Center(child: Text('No order records fulfilled by this franchise yet.'))
          : ListView.separated(
              padding: const EdgeInsets.all(12),
              itemCount: orders.length,
              separatorBuilder: (_, _) => const Divider(height: 1, color: Color(0xFFF1F5F9)),
              itemBuilder: (ctx, index) {
                final o = orders[index] as Map? ?? {};
                return ListTile(
                  leading: const Icon(Icons.receipt_outlined, color: Color(0xFF64748B)),
                  title: Text(
                    'Order #${o['id']} • Customer: ${o['customer_name'] ?? 'Direct Customer'}',
                    style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                  ),
                  subtitle: Text(
                    'Items: ${o['items']} • Status: ${o['status']} • Date: ${o['created_at'] ?? ''}',
                    style: const TextStyle(fontSize: 11, color: Color(0xFF64748B)),
                  ),
                  trailing: Text(
                    '₹${o['amount'] ?? 0}',
                    style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: Color(0xFF0F172A)),
                  ),
                );
              },
            ),
    );
  }

  Widget _buildCreditBillingTab() {
    if (_loadingCredit) {
      return Container(
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: const Center(child: CircularProgressIndicator()),
      );
    }

    final double creditLimit = double.tryParse(_creditProfile?['credit_limit']?.toString() ?? '0') ?? 0.0;
    final double outstanding = double.tryParse(_creditProfile?['current_outstanding']?.toString() ?? '0') ?? 0.0;
    final double availableCredit = double.tryParse(_creditProfile?['available_credit']?.toString() ?? '0') ?? (creditLimit - outstanding);
    final int termsDays = int.tryParse(_creditProfile?['payment_terms_days']?.toString() ?? '15') ?? 15;
    final String status = _creditProfile?['credit_status']?.toString() ?? 'ACTIVE';

    final aging = _agingReport?['aging'] as Map<String, dynamic>? ?? {};

    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 12,
              runSpacing: 10,
              children: [
                const Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Franchise Credit & Billing Profile',
                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16, color: Color(0xFF0F172A)),
                    ),
                    SizedBox(height: 2),
                    Text(
                      'Live backend ledger and enforceable credit limit',
                      style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                    ),
                  ],
                ),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    ElevatedButton.icon(
                      onPressed: _showRecordFranchisePaymentDialog,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF16A34A),
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      ),
                      icon: const Icon(Icons.payments_outlined, size: 16),
                      label: const Text('Record Payment', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 12)),
                    ),
                    const SizedBox(width: 8),
                    ElevatedButton.icon(
                      onPressed: _showEditCreditDialog,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF0284C7),
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                      ),
                      icon: const Icon(Icons.edit, size: 16),
                      label: const Text('Edit Credit & Terms', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                    ),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 20),

            // Credit summary tiles
            LayoutBuilder(
              builder: (ctx, constraints) {
                final isNarrow = constraints.maxWidth < 600;
                final tiles = [
                  _creditStatTile('Credit Limit', '₹${creditLimit.toStringAsFixed(0)}', const Color(0xFF0284C7), Icons.credit_score_rounded),
                  _creditStatTile('Current Outstanding', '₹${outstanding.toStringAsFixed(0)}', const Color(0xFFDC2626), Icons.money_off_rounded),
                  _creditStatTile('Available Credit', '₹${availableCredit.toStringAsFixed(0)}', availableCredit > 0 ? const Color(0xFF16A34A) : Colors.red, Icons.account_balance_wallet_rounded),
                  _creditStatTile('Payment Terms', '$termsDays Days', const Color(0xFF6366F1), Icons.calendar_today_rounded),
                ];

                if (isNarrow) {
                  return Column(
                    children: tiles.map((t) => Padding(padding: const EdgeInsets.only(bottom: 12), child: t)).toList(),
                  );
                }

                return Row(
                  children: tiles.map((t) => Expanded(child: Padding(padding: const EdgeInsets.symmetric(horizontal: 6), child: t))).toList(),
                );
              },
            ),

            const SizedBox(height: 24),
            const Divider(color: Color(0xFFF1F5F9)),
            const SizedBox(height: 16),

            // Credit Status & Risk Level
            Wrap(
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 10,
              runSpacing: 6,
              children: [
                const Text('Credit Status: ', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13, color: Color(0xFF475569))),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: status == 'ACTIVE'
                        ? const Color(0xFFDCFCE7)
                        : (status == 'SUSPENDED' ? const Color(0xFFFEF3C7) : const Color(0xFFFEE2E2)),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Text(
                    status,
                    style: TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 11,
                      color: status == 'ACTIVE'
                          ? const Color(0xFF16A34A)
                          : (status == 'SUSPENDED' ? const Color(0xFFD97706) : Colors.red),
                    ),
                  ),
                ),
                Text(
                  availableCredit <= 0 ? '⚠ Limit Exceeded — Stock Orders Blocked' : '✓ Credit in Good Standing',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: availableCredit <= 0 ? Colors.red : const Color(0xFF16A34A),
                  ),
                ),
              ],
            ),

            const SizedBox(height: 24),
            const Text(
              'Aging Ledger Breakdown (Unpaid Balance by Duration)',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: Color(0xFF1E293B)),
            ),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: const Color(0xFFF8FAFC),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFE2E8F0)),
              ),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    _agingColumn('Current', '₹${aging['current'] ?? _agingReport?['current'] ?? '0.00'}', const Color(0xFF16A34A)),
                    const SizedBox(width: 20),
                    _agingColumn('1-15 Days', '₹${aging['days_1_15'] ?? _agingReport?['days_1_15'] ?? aging['1_15_days'] ?? '0.00'}', const Color(0xFF0284C7)),
                    const SizedBox(width: 20),
                    _agingColumn('16-30 Days', '₹${aging['bucket_16_to_30'] ?? _agingReport?['bucket_16_to_30'] ?? aging['days_16_30'] ?? '0.00'}', const Color(0xFFD97706)),
                    const SizedBox(width: 20),
                    _agingColumn('31-60 Days', '₹${aging['bucket_31_to_60'] ?? _agingReport?['bucket_31_to_60'] ?? '0.00'}', Colors.orange),
                    const SizedBox(width: 20),
                    _agingColumn('60+ Days', '₹${aging['bucket_60_plus'] ?? _agingReport?['bucket_60_plus'] ?? '0.00'}', Colors.red),
                  ],
                ),
              ),
            ),

            const SizedBox(height: 20),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'Account Ledger & Statement',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: Color(0xFF1E293B)),
                ),
                Wrap(
                  spacing: 8,
                  children: [
                    OutlinedButton.icon(
                      onPressed: () => _exportFranchiseStatement('csv'),
                      icon: const Icon(Icons.table_chart_outlined, size: 15),
                      label: const Text('CSV', style: TextStyle(fontSize: 12)),
                    ),
                    ElevatedButton.icon(
                      onPressed: () => _exportFranchiseStatement('pdf'),
                      icon: const Icon(Icons.picture_as_pdf_outlined, size: 15),
                      label: const Text('PDF Statement', style: TextStyle(fontSize: 12)),
                    ),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 8),
            if (_accountDetail != null && _accountDetail!['summary'] is Map)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(
                  'Advance Credit: ₹${(_accountDetail!['summary']['unallocated_advance'] ?? 0)}   •   Total Billed: ₹${(_accountDetail!['summary']['total_billed'] ?? 0)}   •   Total Paid: ₹${(_accountDetail!['summary']['total_paid'] ?? 0)}',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(0xFF0284C7)),
                ),
              ),
            ...(((_accountDetail?['ledger']?['entries'] as List?) ?? []).reversed.take(15).map((entry) {
              final e = Map<String, dynamic>.from(entry as Map);
              final debit = (e['debit'] as num?)?.toDouble() ?? 0.0;
              final credit = (e['credit'] as num?)?.toDouble() ?? 0.0;
              return ListTile(
                dense: true,
                contentPadding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                title: Text('${e['reference_number'] ?? ''} • ${e['description'] ?? ''}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                subtitle: Text('${(e['date'] ?? '').toString().split('T').first}  •  Bal: ₹${(e['running_balance'] ?? 0)}', style: const TextStyle(fontSize: 11)),
                trailing: Text(
                  debit > 0 ? '-₹${debit.toStringAsFixed(2)}' : '+₹${credit.toStringAsFixed(2)}',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12, color: debit > 0 ? Colors.red : const Color(0xFF16A34A)),
                ),
              );
            })),
          ],
        ),
      ),
    );
  }

  Widget _creditStatTile(String label, String value, Color color, IconData icon) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.06),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: color.withValues(alpha: 0.2)),
      ),
      child: Row(
        children: [
          CircleAvatar(
            backgroundColor: color.withValues(alpha: 0.12),
            radius: 18,
            child: Icon(icon, color: color, size: 20),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: const TextStyle(fontSize: 11, color: Color(0xFF64748B), fontWeight: FontWeight.w500)),
                const SizedBox(height: 2),
                Text(value, style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: color)),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _agingColumn(String bucket, String amount, Color color) {
    return Column(
      children: [
        Text(bucket, style: const TextStyle(fontSize: 11, color: Color(0xFF64748B), fontWeight: FontWeight.w600)),
        const SizedBox(height: 4),
        Text(amount, style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: color)),
      ],
    );
  }

  // =========================================================
  // AUTHORITATIVE FSSAI REGULATORY COMPLIANCE WIDGETS & ACTIONS
  // =========================================================

  Widget _buildFssaiDetailsCard(Map<String, dynamic> franchise) {
    final fssaiNumber = franchise['fssai_number']?.toString() ?? '';
    final status = (franchise['fssai_verification_status']?.toString() ?? 'PENDING_VERIFICATION').toUpperCase();
    final certUrl = franchise['fssai_certificate_url']?.toString() ?? '';
    final rejectionReason = franchise['fssai_rejection_reason']?.toString() ?? '';
    final fssaiBusiness = franchise['fssai_business_name']?.toString() ?? franchise['business_name']?.toString() ?? '';
    final verifiedBy = franchise['fssai_verified_by']?.toString();
    final verifiedAt = franchise['fssai_verified_at']?.toString();
    final expiryDate = franchise['fssai_expiry_date']?.toString();
    final officialLink = franchise['official_verification_link']?.toString() ?? 'https://foscos.fssai.gov.in/';

    Color badgeBg;
    Color badgeFg;
    IconData badgeIcon;

    switch (status) {
      case 'VERIFIED':
        badgeBg = const Color(0xFFDCFCE7);
        badgeFg = const Color(0xFF16A34A);
        badgeIcon = Icons.check_circle_rounded;
        break;
      case 'APPROVED_WITH_EXCEPTION':
        badgeBg = const Color(0xFFFFEDD5);
        badgeFg = const Color(0xFFC2410C);
        badgeIcon = Icons.gpp_maybe_rounded;
        break;
      case 'PENDING':
      case 'PENDING_VERIFICATION':
        badgeBg = const Color(0xFFEFF6FF);
        badgeFg = const Color(0xFF0284C7);
        badgeIcon = Icons.pending_actions_rounded;
        break;
      case 'UNDER_REVIEW':
      case 'MANUAL_REVIEW_REQUIRED':
      case 'VERIFICATION_SERVICE_UNAVAILABLE':
        badgeBg = const Color(0xFFFEF3C7);
        badgeFg = const Color(0xFFD97706);
        badgeIcon = Icons.warning_amber_rounded;
        break;
      case 'FAILED':
      case 'REJECTED':
      case 'INVALID_CERTIFICATE':
      case 'DOCUMENT_UNREADABLE':
      case 'BUSINESS_DETAILS_MISMATCH':
      case 'CORRECTION_REQUIRED':
        badgeBg = const Color(0xFFFEE2E2);
        badgeFg = const Color(0xFFDC2626);
        badgeIcon = Icons.cancel_rounded;
        break;
      case 'EXPIRED':
        badgeBg = const Color(0xFFFEE2E2);
        badgeFg = const Color(0xFFDC2626);
        badgeIcon = Icons.timer_off_rounded;
        break;
      default:
        badgeBg = const Color(0xFFF1F5F9);
        badgeFg = const Color(0xFF64748B);
        badgeIcon = Icons.info_outline_rounded;
    }

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: status == 'FAILED'
              ? const Color(0xFFFCA5A5)
              : (status == 'VERIFIED' ? const Color(0xFF86EFAC) : const Color(0xFFE2E8F0)),
        ),
        boxShadow: const [
          BoxShadow(
            color: Color(0x06000000),
            blurRadius: 8,
            offset: Offset(0, 3),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Section Title Row
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: const Color(0xFF0284C7).withValues(alpha: 0.1),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const Icon(Icons.verified_rounded, color: Color(0xFF0284C7), size: 22),
                  ),
                  const SizedBox(width: 12),
                  const Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'FSSAI Regulatory Compliance',
                        style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16, color: Color(0xFF0F172A)),
                      ),
                      Text(
                        'FoSCoS Food Safety License & Certification',
                        style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                      ),
                    ],
                  ),
                ],
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                decoration: BoxDecoration(
                  color: badgeBg,
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(color: badgeFg.withValues(alpha: 0.3)),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(badgeIcon, size: 14, color: badgeFg),
                    const SizedBox(width: 5),
                    Text(
                      status.replaceAll('_', ' '),
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        color: badgeFg,
                        letterSpacing: 0.3,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          const Divider(height: 1, color: Color(0xFFF1F5F9)),
          const SizedBox(height: 16),

          // Details Grid
          Wrap(
            spacing: 24,
            runSpacing: 14,
            children: [
              _fssaiInfoItem('FSSAI Number', fssaiNumber.isNotEmpty ? fssaiNumber : 'Not Provided', Icons.assignment_outlined, isMonospace: true),
              _fssaiInfoItem('FBO / Business Name', fssaiBusiness, Icons.business_outlined),
              if (expiryDate != null && expiryDate.isNotEmpty)
                _fssaiInfoItem('Certificate Expiry', expiryDate, Icons.calendar_today_outlined),
              if (verifiedBy != null && verifiedBy.isNotEmpty)
                _fssaiInfoItem('Verified By', '$verifiedBy${verifiedAt != null ? ' (${verifiedAt.split('T').first})' : ''}', Icons.person_outline),
            ],
          ),

          // Failure / Rejection Reason Banner
          if (rejectionReason.isNotEmpty) ...[
            const SizedBox(height: 14),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFFFEE2E2),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFFCA5A5)),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(Icons.error_outline_rounded, color: Color(0xFFDC2626), size: 18),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Verification Issue / Rejection Reason:',
                          style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12, color: Color(0xFF991B1B)),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          rejectionReason,
                          style: const TextStyle(fontSize: 12, color: Color(0xFFDC2626)),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ],

          const SizedBox(height: 18),

          // Action Buttons: [ VIEW DOCUMENT ] & [ VERIFY FSSAI ]
          Wrap(
            spacing: 12,
            runSpacing: 10,
            children: [
              if (certUrl.isNotEmpty)
                ElevatedButton.icon(
                  onPressed: () {
                    DocumentPreviewDialog.show(
                      context: context,
                      title: 'FSSAI Certificate - ${franchise['business_name'] ?? 'Franchise'}',
                      documentUrl: certUrl,
                      documentNumber: fssaiNumber,
                      documentType: 'FSSAI_CERTIFICATE',
                      verificationStatus: status,
                    );
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF0284C7),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                  ),
                  icon: const Icon(Icons.visibility_rounded, size: 18),
                  label: const Text(
                    'VIEW DOCUMENT',
                    style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13, letterSpacing: 0.3),
                  ),
                ),
              OutlinedButton.icon(
                onPressed: () => _showVerifyFssaiDialog(franchise),
                style: OutlinedButton.styleFrom(
                  foregroundColor: const Color(0xFF0F172A),
                  side: const BorderSide(color: Color(0xFFCBD5E1)),
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                icon: const Icon(Icons.rule_rounded, size: 18, color: Color(0xFF0284C7)),
                label: const Text(
                  'VERIFY FSSAI',
                  style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                ),
              ),
              OutlinedButton.icon(
                onPressed: () async {
                  final uri = Uri.parse(officialLink);
                  if (await canLaunchUrl(uri)) {
                    await launchUrl(uri, mode: LaunchMode.externalApplication);
                  }
                },
                style: OutlinedButton.styleFrom(
                  foregroundColor: const Color(0xFF64748B),
                  side: const BorderSide(color: Color(0xFFE2E8F0)),
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                icon: const Icon(Icons.open_in_new_rounded, size: 16),
                label: const Text('FoSCoS Portal', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _fssaiInfoItem(String label, String value, IconData icon, {bool isMonospace = false}) {
    return SizedBox(
      width: 220,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 16, color: const Color(0xFF64748B)),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: const TextStyle(fontSize: 11, color: Color(0xFF94A3B8), fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 2),
                Text(
                  value,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: const Color(0xFF1E293B),
                    fontFamily: isMonospace ? 'monospace' : null,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildApplicationDecisionBar(Map<String, dynamic> franchise) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFFFFFBEB),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFFDE68A)),
      ),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final isNarrow = constraints.maxWidth < 600;
          const infoHeader = Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(Icons.hourglass_top_rounded, color: Color(0xFFD97706), size: 24),
              SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Application Decision',
                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15, color: Color(0xFF92400E)),
                    ),
                    Text(
                      'This franchise application is pending approval. Verify FSSAI before approving.',
                      style: TextStyle(fontSize: 12, color: Color(0xFFB45309)),
                    ),
                  ],
                ),
              ),
            ],
          );

          final actions = Wrap(
            spacing: 12,
            runSpacing: 8,
            children: [
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  side: const BorderSide(color: Color(0xFFDC2626)),
                  foregroundColor: const Color(0xFFDC2626),
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                ),
                onPressed: () => _rejectFranchise(franchise),
                icon: const Icon(Icons.close_rounded, size: 16),
                label: const Text('REJECT', style: TextStyle(fontWeight: FontWeight.w800)),
              ),
              ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF16A34A),
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                ),
                onPressed: () => _approveFranchise(franchise),
                icon: const Icon(Icons.check_rounded, size: 18),
                label: const Text('APPROVE', style: TextStyle(fontWeight: FontWeight.w800)),
              ),
            ],
          );

          if (isNarrow) {
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                infoHeader,
                const SizedBox(height: 12),
                actions,
              ],
            );
          }

          return Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Expanded(child: infoHeader),
              const SizedBox(width: 12),
              actions,
            ],
          );
        },
      ),
    );
  }

  Future<void> _showVerifyFssaiDialog(Map<String, dynamic> franchise) async {
    String selectedAction = 'VERIFIED';
    final officialNameCtrl = TextEditingController(text: franchise['fssai_business_name']?.toString() ?? franchise['business_name']?.toString() ?? '');
    final notesCtrl = TextEditingController();
    final reasonCtrl = TextEditingController();
    final officialExpiryCtrl = TextEditingController(text: franchise['fssai_expiry_date']?.toString() ?? '');

    final confirmed = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) {
          return AlertDialog(
            actionsOverflowDirection: VerticalDirection.down,
            actionsOverflowButtonSpacing: 8,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            title: const Row(
              children: [
                Icon(Icons.rule_folder_rounded, color: Color(0xFF0284C7)),
                SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Verify FSSAI Registration',
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 17),
                  ),
                ),
              ],
            ),
            content: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 520),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEFF6FF),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: const Color(0xFFBFDBFE)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'FSSAI Number: ${franchise['fssai_number'] ?? 'N/A'}',
                            style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: Color(0xFF1E3A8A)),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Franchise Name: ${franchise['business_name'] ?? 'N/A'}',
                            style: const TextStyle(fontSize: 12, color: Color(0xFF1E40AF)),
                          ),
                          const SizedBox(height: 8),
                          InkWell(
                            onTap: () async {
                              final uri = Uri.parse('https://foscos.fssai.gov.in/');
                              if (await canLaunchUrl(uri)) {
                                await launchUrl(uri, mode: LaunchMode.externalApplication);
                              }
                            },
                            child: const Row(
                              children: [
                                Icon(Icons.open_in_new_rounded, size: 14, color: Color(0xFF0284C7)),
                                SizedBox(width: 4),
                                Text(
                                  'Lookup on Official FoSCoS Portal (https://foscos.fssai.gov.in)',
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: Color(0xFF0284C7),
                                    fontWeight: FontWeight.w600,
                                    decoration: TextDecoration.underline,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                    const Text('Verification Decision *', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                    const SizedBox(height: 8),
                    SegmentedButton<String>(
                      segments: const [
                        ButtonSegment(value: 'VERIFIED', label: Text('Verified', style: TextStyle(fontSize: 12))),
                        ButtonSegment(value: 'MANUAL_REVIEW_REQUIRED', label: Text('Review', style: TextStyle(fontSize: 12))),
                        ButtonSegment(value: 'FAILED', label: Text('Failed', style: TextStyle(fontSize: 12))),
                      ],
                      selected: {selectedAction},
                      onSelectionChanged: (set) {
                        setDialogState(() {
                          selectedAction = set.first;
                        });
                      },
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: officialNameCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Official Business Name (on FoSCoS portal)',
                        hintText: 'Exact FBO name returned by FoSCoS',
                        border: OutlineInputBorder(),
                        contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: officialExpiryCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Official Validity Expiry (YYYY-MM-DD)',
                        hintText: 'e.g. 2027-12-31',
                        border: OutlineInputBorder(),
                        contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      ),
                    ),
                    if (selectedAction == 'FAILED' || selectedAction == 'MANUAL_REVIEW_REQUIRED') ...[
                      const SizedBox(height: 12),
                      TextField(
                        controller: reasonCtrl,
                        maxLines: 2,
                        decoration: InputDecoration(
                          labelText: selectedAction == 'FAILED' ? 'Rejection Reason *' : 'Review Reason',
                          hintText: selectedAction == 'FAILED'
                              ? 'Explain why certificate failed verification...'
                              : 'Reason for manual review / mismatch notes...',
                          border: const OutlineInputBorder(),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    TextField(
                      controller: notesCtrl,
                      maxLines: 2,
                      decoration: const InputDecoration(
                        labelText: 'Internal Audit Notes',
                        hintText: 'Optional remarks for audit history...',
                        border: OutlineInputBorder(),
                        contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Cancel'),
              ),
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: selectedAction == 'FAILED'
                      ? const Color(0xFFDC2626)
                      : (selectedAction == 'VERIFIED' ? const Color(0xFF16A34A) : const Color(0xFFD97706)),
                  foregroundColor: Colors.white,
                ),
                onPressed: () {
                  if (selectedAction == 'FAILED' && reasonCtrl.text.trim().isEmpty) {
                    AppToast.error(ctx, 'Rejection reason is required when marking FSSAI as FAILED.');
                    return;
                  }
                  Navigator.pop(ctx, true);
                },
                child: Text('Submit $selectedAction'),
              ),
            ],
          );
        },
      ),
    );

    if (confirmed == true) {
      final res = await _franchiseService.verifyFranchiseFSSAI(
        franchiseId: widget.franchiseId,
        action: selectedAction,
        notes: notesCtrl.text.trim(),
        reason: reasonCtrl.text.trim(),
        officialBusinessName: officialNameCtrl.text.trim(),
        officialExpiryDate: officialExpiryCtrl.text.trim().isNotEmpty ? officialExpiryCtrl.text.trim() : null,
      );

      if (!mounted) return;
      if (res['success'] == true) {
        AppToast.success(context, res['message']?.toString() ?? 'FSSAI status updated successfully');
        _loadDetail();
        _loadKycDocs();
      } else {
        AppToast.error(context, res['message']?.toString() ?? 'Failed to update FSSAI status');
      }
    }
  }

  Future<void> _approveFranchise(Map<String, dynamic> franchise) async {
    final fssaiStatus = (franchise['fssai_verification_status']?.toString() ?? 'PENDING_VERIFICATION').toUpperCase();

    if (fssaiStatus == 'FAILED' || fssaiStatus == 'EXPIRED') {
      await showDialog(
        context: context,
        builder: (ctx) => AlertDialog(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          title: const Row(
            children: [
              Icon(Icons.block_rounded, color: Color(0xFFDC2626)),
              SizedBox(width: 10),
              Text('Approval Blocked'),
            ],
          ),
          content: Text(
            'Cannot approve franchise: Mandatory FSSAI verification is marked as $fssaiStatus.\n\n'
            'Reason: ${franchise['fssai_rejection_reason'] ?? 'Non-compliant or invalid certificate.'}\n\n'
            'The franchise partner must rectify regulatory compliance before their account can be approved.',
            style: const TextStyle(fontSize: 13, height: 1.5),
          ),
          actions: [
            ElevatedButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('OK'),
            ),
          ],
        ),
      );
      return;
    }

    String? overrideReason;
    if (fssaiStatus != 'VERIFIED') {
      final overrideCtrl = TextEditingController();
      final proceed = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          actionsOverflowDirection: VerticalDirection.down,
          actionsOverflowButtonSpacing: 8,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          title: const Row(
            children: [
              Icon(Icons.warning_amber_rounded, color: Color(0xFFD97706)),
              SizedBox(width: 10),
              Expanded(child: Text('FSSAI Not Yet Verified')),
            ],
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'FSSAI Status: $fssaiStatus.\n'
                'Approving an unverified franchise requires a Super Admin regulatory override reason.',
                style: const TextStyle(fontSize: 13, height: 1.4),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: overrideCtrl,
                maxLines: 2,
                decoration: const InputDecoration(
                  labelText: 'Override Justification *',
                  hintText: 'Enter reason for approving without verified FSSAI...',
                  border: OutlineInputBorder(),
                ),
              ),
            ],
          ),
        ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFD97706), foregroundColor: Colors.white),
              onPressed: () {
                if (overrideCtrl.text.trim().isEmpty) {
                  AppToast.error(ctx, 'Override justification is required.');
                  return;
                }
                Navigator.pop(ctx, true);
              },
              child: const Text('Proceed with Override'),
            ),
          ],
        ),
      );
      if (proceed != true) return;
      overrideReason = overrideCtrl.text.trim();
    } else {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Row(
            children: [
              Icon(Icons.check_circle_outline, color: Color(0xFF16A34A)),
              SizedBox(width: 10),
              Text('Approve Franchise'),
            ],
          ),
          content: Text(
            'Are you sure you want to approve "${franchise['business_name']}" as an active franchise partner?\n'
            'FSSAI certificate is VERIFIED.',
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF16A34A), foregroundColor: Colors.white),
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Approve'),
            ),
          ],
        ),
      );
      if (confirmed != true) return;
    }

    final res = await _franchiseService.approveFranchise(widget.franchiseId, overrideReason: overrideReason);
    if (!mounted) return;
    if (res['success'] == true) {
      AppToast.success(context, 'Franchise approved successfully');
      _loadDetail();
    } else {
      AppToast.error(context, res['message']?.toString() ?? 'Unable to approve franchise');
    }
  }

  Future<void> _rejectFranchise(Map<String, dynamic> franchise) async {
    final reasonCtrl = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        actionsOverflowDirection: VerticalDirection.down,
        actionsOverflowButtonSpacing: 8,
        title: const Row(
          children: [
            Icon(Icons.cancel_outlined, color: Color(0xFFDC2626)),
            SizedBox(width: 10),
            Expanded(child: Text('Reject Franchise')),
          ],
        ),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Reject application for "${franchise['business_name']}". Enter the reason for rejection:'),
            const SizedBox(height: 12),
            TextField(
              controller: reasonCtrl,
              maxLines: 3,
              decoration: const InputDecoration(
                labelText: 'Rejection Reason *',
                hintText: 'Enter reason...',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
      ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFDC2626), foregroundColor: Colors.white),
            onPressed: () {
              if (reasonCtrl.text.trim().isEmpty) {
                AppToast.error(ctx, 'Rejection reason is required.');
                return;
              }
              Navigator.pop(ctx, true);
            },
            child: const Text('Reject Franchise'),
          ),
        ],
      ),
    );

    if (confirmed != true) return;
    final res = await _franchiseService.rejectFranchise(franchiseId: widget.franchiseId, reason: reasonCtrl.text.trim());
    if (!mounted) return;
    if (res['success'] == true) {
      AppToast.success(context, 'Franchise rejected successfully');
      _loadDetail();
    } else {
      AppToast.error(context, res['message']?.toString() ?? 'Failed to reject franchise');
    }
  }

  Future<void> _showFranchiseResetPasswordDialog(Map<String, dynamic> franchise) async {
    final rawUserId = franchise['user_id'];
    final userId = rawUserId is int ? rawUserId : int.tryParse(rawUserId?.toString() ?? '');
    if (userId == null) {
      AppToast.error(context, 'Unable to identify user account for this franchise.');
      return;
    }

    final ownerName = (franchise['owner_name'] ?? 'Franchise Owner').toString();
    final businessName = (franchise['business_name'] ?? widget.franchiseName).toString();
    final reasonController = TextEditingController();
    bool isSubmitting = false;

    await showDialog(
      context: context,
      barrierDismissible: false,
      builder: (dialogCtx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          title: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: Colors.amber.shade100,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Icon(Icons.shield_outlined, color: Colors.amber.shade900),
              ),
              const SizedBox(width: 12),
              const Expanded(
                child: Text(
                  'Franchise Password Reset',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                ),
              ),
            ],
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Target Franchise: $businessName',
                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                ),
                Text(
                  'Operator: $ownerName',
                  style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                ),
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: Colors.amber.shade50,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: Colors.amber.shade300),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Icon(Icons.info_outline, size: 16, color: Colors.amber.shade900),
                          const SizedBox(width: 6),
                          Text(
                            'Security Requirements',
                            style: TextStyle(
                              fontWeight: FontWeight.bold,
                              fontSize: 12,
                              color: Colors.amber.shade900,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        '• Generates a cryptographically random temporary password.\n'
                        '• Forces franchise to set a new password upon login.\n'
                        '• Terminates all active sessions for this franchise.\n'
                        '• Identity verification will be permanently logged in audit trail.',
                        style: TextStyle(fontSize: 12, color: Colors.amber.shade900, height: 1.3),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                const Text(
                  'Identity Verification Reason / Reference *',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: reasonController,
                  maxLines: 2,
                  enabled: !isSubmitting,
                  decoration: InputDecoration(
                    hintText: 'e.g., Verified authorized partner via registered contact and FSSAI/KYC documents',
                    hintStyle: const TextStyle(fontSize: 12),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                    contentPadding: const EdgeInsets.all(10),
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
              style: ElevatedButton.styleFrom(
                backgroundColor: Colors.amber.shade800,
                foregroundColor: Colors.white,
              ),
              onPressed: isSubmitting
                  ? null
                  : () async {
                      final reason = reasonController.text.trim();
                      if (reason.length < 5) {
                        AppToast.error(context, 'Please enter a valid verification reason (min 5 chars).');
                        return;
                      }

                      setDialogState(() => isSubmitting = true);
                      final res = await _authRepository.adminResetPassword(
                        userId: userId,
                        verificationReason: reason,
                      );
                      setDialogState(() => isSubmitting = false);

                      if (!mounted || !dialogCtx.mounted) return;
                      Navigator.pop(dialogCtx);

                      if (res['success'] == true && res['temporary_password'] != null) {
                        _showTemporaryPasswordSuccessDialog(businessName, res['temporary_password'].toString());
                      } else {
                        AppToast.error(context, res['message']?.toString() ?? 'Failed to reset password.');
                      }
                    },
              child: isSubmitting
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                    )
                  : const Text('Generate Temporary Password'),
            ),
          ],
        ),
      ),
    );
  }

  void _showTemporaryPasswordSuccessDialog(String targetName, String tempPassword) {
    showDialog(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: const Row(
          children: [
            Icon(Icons.check_circle, color: Colors.green, size: 28),
            SizedBox(width: 10),
            Expanded(
              child: Text(
                'Password Reset Successful',
                style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
              ),
            ),
          ],
        ),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Temporary password generated for $targetName:'),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(
                color: const Color(0xFFF1F5F9),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: const Color(0xFFCBD5E1)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: SelectableText(
                      tempPassword,
                      style: const TextStyle(
                        fontFamily: 'monospace',
                        fontWeight: FontWeight.bold,
                        fontSize: 18,
                        letterSpacing: 1.5,
                        color: Color(0xFF0F172A),
                      ),
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.copy, color: Color(0xFF0284C7)),
                    tooltip: 'Copy password',
                    onPressed: () {
                      Clipboard.setData(ClipboardData(text: tempPassword));
                      AppToast.success(context, 'Temporary password copied to clipboard!');
                    },
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.red.shade50,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: Colors.red.shade200),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(Icons.warning_amber_rounded, size: 18, color: Colors.red.shade700),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'IMPORTANT: This temporary password is shown ONLY ONCE. Share it securely with the verified partner. It is never logged or retrievable again.',
                      style: TextStyle(fontSize: 12, color: Colors.red.shade800, fontWeight: FontWeight.w600),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
        actions: [
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF0284C7),
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Understood & Close'),
          ),
        ],
      ),
    );
  }
}
