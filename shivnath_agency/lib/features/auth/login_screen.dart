import 'package:flutter/material.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:provider/provider.dart';

import '../../core/constants/app_constants.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/repositories/auth_repository.dart';
import '../../core/services/notification_service.dart';
import '../../core/services/session_service.dart';
import '../../core/theme/brand_colors.dart';
import '../../core/theme/role_theme.dart';
import '../../core/widgets/shivnath_logo.dart';
import '../../models/user_model.dart';
import '../../routes/app_routes.dart';
import 'change_password_dialog.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final emailController = TextEditingController();
  final passwordController = TextEditingController();
  final SessionService _sessionService = SessionService();
  final formKey = GlobalKey<FormState>();

  bool obscurePassword = true;
  bool isLoading = false;
  String role = AppConstants.customerRole;
  String? _loginError;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final args = ModalRoute.of(context)?.settings.arguments;
    if (args is String && args.isNotEmpty) {
      role = args;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          Provider.of<RoleThemeProvider>(context, listen: false).setRole(role);
        }
      });
    }
  }

  RoleThemeConfig get roleConfig => RoleTheme.fromKey(role);

  String get roleTitle {
    switch (role) {
      case AppConstants.customerRole:
        return 'Customer Login';
      case AppConstants.franchiseRole:
        return 'Franchise Login';
      case AppConstants.adminRole:
        return 'Admin Login';
      default:
        return 'Login';
    }
  }

  IconData get roleIcon => roleConfig.icon;

  Future<void> _login() async {
    if (!(formKey.currentState?.validate() ?? false)) {
      return;
    }

    if (role.isEmpty) {
      role = AppConstants.customerRole;
    }

    setState(() {
      isLoading = true;
      _loginError = null;
    });

    try {
      final email = emailController.text.trim();
      final password = passwordController.text;

      final authProvider = context.read<AuthProvider>();
      final result = await authProvider.login(
        email: email,
        password: password,
        role: role,
      );

      if (!mounted) return;

      if (result['success'] != true) {
        final msg = result['message']?.toString() ?? 'Invalid email or password.';
        setState(() => _loginError = msg);
        _showMessage(msg);
        return;
      }

      final rawData = result['data'];
      final Map<String, dynamic> response = (rawData is Map)
          ? Map<String, dynamic>.from(rawData)
          : <String, dynamic>{};

      final tokensMap = response['tokens'] is Map ? Map<String, dynamic>.from(response['tokens'] as Map) : null;
      final accessToken = (response['access'] ?? response['token'] ?? tokensMap?['access'] ?? '').toString();
      final refreshToken = (response['refresh'] ?? tokensMap?['refresh'] ?? accessToken).toString();
      final rawUser = response['user'];

      final Map<String, dynamic> userJson = rawUser is Map
          ? Map<String, dynamic>.from(rawUser)
          : <String, dynamic>{};

      if (accessToken.isEmpty || userJson.isEmpty) {
        throw Exception('Server returned incomplete login data');
      }

      final user = UserModel.fromJson(userJson);

      bool hasAccess = false;
      if (role.isEmpty) {
        hasAccess = true;
      } else if (role == AppConstants.adminRole) {
        hasAccess = user.isStaffOrAdmin;
      } else if (role == AppConstants.franchiseRole) {
        hasAccess = user.isDealer;
      } else if (role == AppConstants.customerRole) {
        hasAccess = user.isCustomer;
      } else {
        hasAccess = user.role.toLowerCase() == role.toLowerCase();
      }

      if (!hasAccess) {
        final msg = 'This account is registered as ${user.roleDisplay}. Please log in using the correct portal.';
        setState(() => _loginError = msg);
        _showMessage(msg);
        return;
      }

      await _sessionService.saveTokens(
        accessToken: accessToken,
        refreshToken: refreshToken.isNotEmpty ? refreshToken : accessToken,
      );
      await _sessionService.saveUser(user);
      await _sessionService.saveRole(user.role);

      NotificationService().registerDeviceTokenWithBackend(force: true).catchError((fcmErr) {
        debugPrint('FCM token registration warning: $fcmErr');
        return false;
      });

      if (!mounted) return;

      if (user.mustChangePassword) {
        ChangePasswordDialog.show(
          context,
          userEmail: user.email,
          onSuccess: () => _openDashboard(user.role),
        );
        return;
      }

      _openDashboard(user.role);
    } catch (e) {
      debugPrint('Login processing error: $e');
      final msg = e.toString().replaceAll('Exception: ', '').trim();
      if (mounted) {
        setState(() => _loginError = msg.isNotEmpty ? msg : 'Unable to sign in. Please try again.');
        _showMessage(_loginError!);
      }
    } finally {
      if (mounted) {
        setState(() => isLoading = false);
      }
    }
  }

  void _openDashboard(String userRole) {
    final r = userRole.toLowerCase();

    if (r == AppConstants.customerRole) {
      Navigator.pushNamedAndRemoveUntil(
        context,
        AppRoutes.customerDashboard,
        (_) => false,
      );
      return;
    }

    if (r == AppConstants.franchiseRole) {
      Navigator.pushNamedAndRemoveUntil(
        context,
        AppRoutes.franchiseDashboard,
        (_) => false,
      );
      return;
    }

    if (r == AppConstants.adminRole ||
        r == AppConstants.superAdminRole ||
        r == AppConstants.salesExecutiveRole) {
      Navigator.pushNamedAndRemoveUntil(
        context,
        AppRoutes.adminDashboard,
        (_) => false,
      );
      return;
    }

    _showMessage('Unknown account role: $userRole');
  }

  void _openCustomerRegistration() {
    Navigator.pushNamed(context, AppRoutes.customerRegister);
  }

  Future<void> _completeSocialOrOtpLogin(Map<String, dynamic> data) async {
    final access = data['access']?.toString() ?? '';
    final refresh = data['refresh']?.toString() ?? '';
    final userMap = (data['user'] is Map<String, dynamic>) ? data['user'] as Map<String, dynamic> : <String, dynamic>{};
    await _sessionService.saveTokens(accessToken: access, refreshToken: refresh);
    await _sessionService.saveRole(AppConstants.customerRole);
    final userModel = UserModel.fromJson(userMap);
    await _sessionService.saveUser(userModel);
    if (!mounted) return;
    await context.read<AuthProvider>().initialize();
    if (!mounted) return;
    _openDashboard(AppConstants.customerRole);
  }

  Future<void> _loginWithGoogle() async {
    setState(() {
      isLoading = true;
      _loginError = null;
    });
    try {
      final googleSignIn = GoogleSignIn(
        scopes: ['email', 'profile'],
        serverClientId: AppConstants.googleWebClientId,
      );
      final account = await googleSignIn.signIn();
      if (account == null) {
        return; // User cancelled
      }
      final auth = await account.authentication;
      final idToken = auth.idToken;
      if (idToken == null || idToken.isEmpty) {
        const msg = 'Google Sign-In did not return an ID token. Configure your Web & Android OAuth Client IDs (SHA-1) in Google Cloud Console.';
        if (mounted) setState(() => _loginError = msg);
        _showMessage(msg);
        return;
      }
      final res = await AuthRepository().loginWithGoogle(idToken: idToken);
      if (!mounted) return;
      if (res['success'] == true && res['data'] is Map<String, dynamic>) {
        await _completeSocialOrOtpLogin(res['data'] as Map<String, dynamic>);
      } else {
        final msg = res['message']?.toString() ?? 'Google authentication failed.';
        setState(() => _loginError = msg);
        _showMessage(msg);
      }
    } catch (e) {
      final raw = e.toString();
      final msg = raw.contains('ApiException: 10') || raw.contains('sign_in_failed')
          ? 'Google Sign-In is not configured for this build signing certificate (SHA-1 / OAuth Client ID).'
          : 'Google Sign-In failed. Please try again.';
      if (mounted) {
        setState(() => _loginError = msg);
        _showMessage(msg);
      }
    } finally {
      if (mounted) setState(() => isLoading = false);
    }
  }

  Future<void> _openMobileOtpSheet() async {
    final phoneCtrl = TextEditingController();
    final otpCtrl = TextEditingController();
    bool otpSent = false;
    bool busy = false;
    String? err;
    String? infoMsg;
    int cooldown = 0;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) {
          void startCooldown() {
            cooldown = 60;
            Future.doWhile(() async {
              await Future.delayed(const Duration(seconds: 1));
              if (!ctx.mounted || cooldown <= 0) return false;
              setModalState(() => cooldown -= 1);
              return cooldown > 0;
            });
          }

          Future<void> sendOtp() async {
            final cleanPhone = phoneCtrl.text.replaceAll(RegExp(r'[\s\-\+]'), '');
            if (!RegExp(r'^[6-9][0-9]{9}$').hasMatch(cleanPhone)) {
              setModalState(() => err = 'Enter a valid 10-digit Indian mobile number.');
              return;
            }
            setModalState(() {
              busy = true;
              err = null;
              infoMsg = null;
            });
            try {
              final r = await AuthRepository().requestMobileOtp(phone: cleanPhone);
              if (!ctx.mounted) return;
              if (r['success'] == true) {
                setModalState(() {
                  otpSent = true;
                  infoMsg = r['message']?.toString() ?? 'OTP sent to $cleanPhone.';
                });
                startCooldown();
              } else {
                setModalState(() => err = r['message']?.toString() ?? 'Failed to send OTP.');
              }
            } catch (_) {
              if (ctx.mounted) setModalState(() => err = 'Network error while requesting OTP.');
            } finally {
              if (ctx.mounted) setModalState(() => busy = false);
            }
          }

          return Padding(
            padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 24),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      decoration: BoxDecoration(color: const Color(0xFFCBD5E1), borderRadius: BorderRadius.circular(2)),
                    ),
                  ),
                  const SizedBox(height: 16),
                  const Text('Mobile OTP Sign In', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: BrandColors.textPrimary)),
                  const SizedBox(height: 4),
                  const Text('Enter your 10-digit mobile number to receive a one-time passcode.', style: TextStyle(fontSize: 13, color: BrandColors.textSecondary)),
                  const SizedBox(height: 14),
                  if (err != null) ...[
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(color: const Color(0xFFFEF2F2), borderRadius: BorderRadius.circular(12)),
                      child: Text(err!, style: const TextStyle(color: Color(0xFFB91C1C), fontSize: 12, fontWeight: FontWeight.w600)),
                    ),
                    const SizedBox(height: 10),
                  ],
                  if (infoMsg != null) ...[
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(color: const Color(0xFFF0F9FF), borderRadius: BorderRadius.circular(12)),
                      child: Text(infoMsg!, style: const TextStyle(color: Color(0xFF0369A1), fontSize: 12, fontWeight: FontWeight.w600)),
                    ),
                    const SizedBox(height: 10),
                  ],
                  TextField(
                    controller: phoneCtrl,
                    keyboardType: TextInputType.phone,
                    maxLength: 10,
                    enabled: !otpSent && !busy,
                    decoration: InputDecoration(
                      labelText: '10-digit Mobile Number',
                      counterText: '',
                      filled: true,
                      fillColor: const Color(0xFFF8FAFC),
                      prefixIcon: const Icon(Icons.phone_android_rounded),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
                    ),
                  ),
                  if (otpSent) ...[
                    const SizedBox(height: 12),
                    TextField(
                      controller: otpCtrl,
                      keyboardType: TextInputType.number,
                      maxLength: 6,
                      decoration: InputDecoration(
                        labelText: 'Enter 6-digit OTP',
                        counterText: '',
                        filled: true,
                        fillColor: const Color(0xFFF8FAFC),
                        prefixIcon: const Icon(Icons.sms_outlined),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
                      ),
                    ),
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(
                        onPressed: (busy || cooldown > 0) ? null : sendOtp,
                        child: Text(cooldown > 0 ? 'Resend OTP in ${cooldown}s' : 'Resend OTP'),
                      ),
                    ),
                  ],
                  const SizedBox(height: 14),
                  SizedBox(
                    height: 50,
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: BrandColors.primaryBlue,
                        foregroundColor: Colors.white,
                        elevation: 0,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      onPressed: busy
                          ? null
                          : () async {
                              if (!otpSent) {
                                await sendOtp();
                                return;
                              }
                              final otp = otpCtrl.text.trim();
                              if (otp.length < 4) {
                                setModalState(() => err = 'Enter the 6-digit OTP sent to your mobile.');
                                return;
                              }
                              setModalState(() {
                                busy = true;
                                err = null;
                              });
                              try {
                                final r = await AuthRepository().verifyMobileOtp(
                                  phone: phoneCtrl.text.replaceAll(RegExp(r'[\s\-\+]'), ''),
                                  otp: otp,
                                );
                                if (!ctx.mounted) return;
                                if (r['success'] == true && r['data'] is Map<String, dynamic>) {
                                  Navigator.of(ctx).pop();
                                  await _completeSocialOrOtpLogin(r['data'] as Map<String, dynamic>);
                                } else {
                                  setModalState(() => err = r['message']?.toString() ?? 'Invalid or expired OTP.');
                                }
                              } catch (_) {
                                if (ctx.mounted) setModalState(() => err = 'Network error while verifying OTP.');
                              } finally {
                                if (ctx.mounted) setModalState(() => busy = false);
                              }
                            },
                      child: Text(
                        busy ? 'Please wait...' : (otpSent ? 'Verify & Sign In' : 'Send OTP'),
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  void _openFranchiseRegistration() {
    Navigator.pushNamed(context, AppRoutes.franchiseRegister);
  }

  Future<void> _continueAsGuest() async {
    final authProvider = context.read<AuthProvider>();
    await authProvider.enterGuestMode();
    if (!mounted) return;
    final roleProvider = Provider.of<RoleThemeProvider>(context, listen: false);
    roleProvider.setRole(AppConstants.customerRole);
    await _sessionService.saveRole(AppConstants.customerRole);
    if (!mounted) return;
    Navigator.pushNamedAndRemoveUntil(
      context,
      AppRoutes.customerDashboard,
      (_) => false,
    );
  }

  void _showMessage(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  void dispose() {
    emailController.dispose();
    passwordController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final cfg = roleConfig;
    final primaryThemeColor = cfg.primary;

    return Scaffold(
      backgroundColor: BrandColors.white,
      appBar: AppBar(
        backgroundColor: BrandColors.white,
        elevation: 0,
        leading: IconButton(
          onPressed: isLoading ? null : () => Navigator.pop(context),
          icon: const Icon(Icons.arrow_back_rounded, color: BrandColors.textPrimary),
        ),
        actions: const [
          Padding(
            padding: EdgeInsets.only(right: 14.0),
            child: SizedBox(
              width: 170,
              height: 40,
              child: FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerRight,
                child: ShivnathLogo.appBar(size: 24),
              ),
            ),
          ),
        ],
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
          child: Form(
            key: formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const SizedBox(height: 12),

                // Header Section (Clean Water Wala branding without boxy container clutter)
                Row(
                  children: [
                    CircleAvatar(
                      radius: 24,
                      backgroundColor: cfg.primarySoft,
                      child: Icon(roleIcon, size: 26, color: primaryThemeColor),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            roleTitle,
                            style: const TextStyle(
                              fontSize: 24,
                              fontWeight: FontWeight.w800,
                              color: BrandColors.textPrimary,
                              letterSpacing: -0.4,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            cfg.isAdmin ? 'Security & Control Portal' : 'Pure Water, Delivered Fast',
                            style: const TextStyle(
                              fontSize: 13,
                              color: BrandColors.textSecondary,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),

                const SizedBox(height: 24),

                if (_loginError != null) ...[
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEF2F2),
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: Row(
                      children: [
                        const Icon(Icons.error_outline_rounded, color: Color(0xFFDC2626), size: 18),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            _loginError!,
                            style: const TextStyle(fontSize: 12, color: Color(0xFF991B1B), fontWeight: FontWeight.w600),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                ],

                // Email
                TextFormField(
                  controller: emailController,
                  enabled: !isLoading,
                  keyboardType: TextInputType.emailAddress,
                  textInputAction: TextInputAction.next,
                  decoration: InputDecoration(
                    labelText: 'Email Address',
                    filled: true,
                    fillColor: const Color(0xFFF8FAFC),
                    prefixIcon: Icon(
                      Icons.email_outlined,
                      color: primaryThemeColor,
                      size: 20,
                    ),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(16),
                      borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(16),
                      borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(16),
                      borderSide: BorderSide(
                        color: primaryThemeColor,
                        width: 1.8,
                      ),
                    ),
                  ),
                  validator: (value) {
                    if (value == null || value.trim().isEmpty) {
                      return 'Enter registered email address';
                    }
                    return null;
                  },
                ),

                const SizedBox(height: 14),

                // Password
                TextFormField(
                  controller: passwordController,
                  enabled: !isLoading,
                  obscureText: obscurePassword,
                  textInputAction: TextInputAction.done,
                  onFieldSubmitted: (_) => _login(),
                  decoration: InputDecoration(
                    labelText: 'Password',
                    filled: true,
                    fillColor: const Color(0xFFF8FAFC),
                    prefixIcon: Icon(
                      Icons.lock_outline_rounded,
                      color: primaryThemeColor,
                      size: 20,
                    ),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(16),
                      borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(16),
                      borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(16),
                      borderSide: BorderSide(
                        color: primaryThemeColor,
                        width: 1.8,
                      ),
                    ),
                    suffixIcon: IconButton(
                      onPressed: () {
                        setState(() {
                          obscurePassword = !obscurePassword;
                        });
                      },
                      icon: Icon(
                        obscurePassword
                            ? Icons.visibility_outlined
                            : Icons.visibility_off_outlined,
                        color: BrandColors.textSecondary,
                      ),
                    ),
                  ),
                  validator: (value) {
                    if (value == null || value.isEmpty) {
                      return 'Enter password';
                    }
                    return null;
                  },
                ),

                const SizedBox(height: 10),

                // Forgot Password
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(
                    onPressed: isLoading
                        ? null
                        : () {
                            Navigator.pushNamed(
                              context,
                              AppRoutes.forgotPassword,
                              arguments: {
                                'email': emailController.text.trim(),
                                'role': role,
                              },
                            );
                          },
                    child: Text(
                      'Forgot Password?',
                      style: TextStyle(
                        color: primaryThemeColor,
                        fontWeight: FontWeight.w600,
                        fontSize: 13,
                      ),
                    ),
                  ),
                ),

                const SizedBox(height: 16),

                // Login Button
                SizedBox(
                  width: double.infinity,
                  height: 52,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: primaryThemeColor,
                      foregroundColor: Colors.white,
                      elevation: 0,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                    onPressed: isLoading ? null : _login,
                    child: isLoading
                        ? const SizedBox(
                            width: 22,
                            height: 22,
                            child: CircularProgressIndicator(
                              strokeWidth: 2.2,
                              color: Colors.white,
                            ),
                          )
                        : const Text(
                            'Login',
                            style: TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                              letterSpacing: 0.2,
                            ),
                          ),
                  ),
                ),

                // Customer Alternative Sign-In & Guest Access
                if (role == AppConstants.customerRole) ...[
                  const SizedBox(height: 20),
                  Row(
                    children: [
                      const Expanded(child: Divider(color: Color(0xFFE2E8F0))),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        child: Text(
                          'or continue with',
                          style: TextStyle(fontSize: 12, color: Colors.grey[600], fontWeight: FontWeight.w500),
                        ),
                      ),
                      const Expanded(child: Divider(color: Color(0xFFE2E8F0))),
                    ],
                  ),
                  const SizedBox(height: 16),
                  SizedBox(
                    width: double.infinity,
                    height: 50,
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        backgroundColor: Colors.white,
                        foregroundColor: const Color(0xFF1F2937),
                        side: const BorderSide(color: Color(0xFFE2E8F0), width: 1.2),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                      ),
                      onPressed: isLoading ? null : _loginWithGoogle,
                      child: const Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          _GoogleGLogo(size: 20),
                          SizedBox(width: 12),
                          Flexible(
                            child: Text(
                              'Continue with Google',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    height: 50,
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        backgroundColor: const Color(0xFFF8FAFC),
                        foregroundColor: BrandColors.textPrimary,
                        side: const BorderSide(color: Color(0xFFE2E8F0), width: 1.2),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                      ),
                      onPressed: isLoading ? null : _openMobileOtpSheet,
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.phone_android_rounded, size: 19, color: primaryThemeColor),
                          const SizedBox(width: 10),
                          const Flexible(
                            child: Text(
                              'Sign in with Mobile OTP',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Center(
                    child: TextButton(
                      onPressed: isLoading ? null : _continueAsGuest,
                      child: const Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.storefront_outlined, size: 18, color: BrandColors.primaryBlue),
                          SizedBox(width: 8),
                          Flexible(
                            child: Text(
                              'Browse Products as Guest',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: BrandColors.primaryBlue),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],

                const SizedBox(height: 24),

                // Registration Link for Customer
                if (role == AppConstants.customerRole)
                  Center(
                    child: Wrap(
                      crossAxisAlignment: WrapCrossAlignment.center,
                      alignment: WrapAlignment.center,
                      children: [
                        const Text(
                          "Don't have an account? ",
                          style: TextStyle(color: BrandColors.textSecondary),
                        ),
                        TextButton(
                          onPressed: isLoading ? null : _openCustomerRegistration,
                          child: const Text(
                            'Create Account',
                            style: TextStyle(
                              color: BrandColors.primaryBlue,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),

                // Registration Link for Franchise
                if (role == AppConstants.franchiseRole)
                  Center(
                    child: Wrap(
                      crossAxisAlignment: WrapCrossAlignment.center,
                      alignment: WrapAlignment.center,
                      children: [
                        const Text(
                          'New Franchise Partner? ',
                          style: TextStyle(color: BrandColors.textSecondary),
                        ),
                        TextButton(
                          onPressed: isLoading ? null : _openFranchiseRegistration,
                          child: const Text(
                            'Register Now',
                            style: TextStyle(
                              color: BrandColors.greenDark,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),

                const SizedBox(height: 12),

                // Info Box
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: BrandColors.surfaceVariant,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: BrandColors.border),
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(
                        Icons.info_outline_rounded,
                        size: 18,
                        color: primaryThemeColor,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          _getInfoText(),
                          style: const TextStyle(
                            fontSize: 12,
                            height: 1.45,
                            color: BrandColors.textSecondary,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  String _getInfoText() {
    if (role == AppConstants.customerRole) {
      return '${AppConstants.brandShortName}: ${AppConstants.appTagline}. Sign in with your registered email or create a new account.';
    }
    if (role == AppConstants.franchiseRole) {
      return 'Franchise Portal: Authorized partners can manage inventory, place bulk orders, and review billing.';
    }
    if (role == AppConstants.adminRole) {
      return 'Admin Control Panel: Reserved for Super Admin, Plant Operations, and authorized personnel.';
    }
    return 'Use your registered email and password to access your Water Wala account.';
  }
}

class _GoogleGLogo extends StatelessWidget {
  final double size;
  const _GoogleGLogo({this.size = 20});

  @override
  Widget build(BuildContext context) {
    return CustomPaint(
      size: Size.square(size),
      painter: _GoogleGLogoPainter(),
    );
  }
}

class _GoogleGLogoPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final center = Offset(w / 2, h / 2);
    final stroke = w * 0.21;
    final rect = Rect.fromCircle(center: center, radius: (w - stroke) / 2);

    Paint arcPaint(Color c) => Paint()
      ..color = c
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.butt;

    // Red top-left arc
    canvas.drawArc(rect, -2.55, 1.85, false, arcPaint(const Color(0xFFEA4335)));
    // Yellow left arc
    canvas.drawArc(rect, 2.55, 1.18, false, arcPaint(const Color(0xFFFBBC05)));
    // Green bottom arc
    canvas.drawArc(rect, 0.72, 1.83, false, arcPaint(const Color(0xFF34A853)));
    // Blue right-bottom arc
    canvas.drawArc(rect, -0.05, 0.85, false, arcPaint(const Color(0xFF4285F4)));

    // Blue horizontal crossbar
    final barPaint = Paint()..color = const Color(0xFF4285F4);
    canvas.drawRect(
      Rect.fromLTWH(w * 0.50, h * 0.41, w * 0.46, stroke * 0.92),
      barPaint,
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}