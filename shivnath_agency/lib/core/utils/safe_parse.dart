/// Safe numeric parsing utilities for JSON/API values that may arrive as
/// [int], [double], numeric [String], empty string, or `null` (e.g. DRF DecimalFields).
class SafeParse {
  SafeParse._();

  static double? tryDouble(dynamic v) {
    if (v == null) return null;
    if (v is num) return v.isNaN || v.isInfinite ? null : v.toDouble();
    final s = v.toString().trim();
    if (s.isEmpty) return null;
    return double.tryParse(s);
  }

  static double toDouble(dynamic v, [double fallback = 0.0]) {
    return tryDouble(v) ?? fallback;
  }

  static int? tryInt(dynamic v) {
    if (v == null) return null;
    if (v is int) return v;
    if (v is num) return v.isNaN || v.isInfinite ? null : v.toInt();
    final s = v.toString().trim();
    if (s.isEmpty) return null;
    final direct = int.tryParse(s);
    if (direct != null) return direct;
    final asD = double.tryParse(s);
    return asD?.toInt();
  }

  static int toInt(dynamic v, [int fallback = 0]) {
    return tryInt(v) ?? fallback;
  }
}
