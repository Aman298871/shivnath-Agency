import '../../models/product_model.dart';

const Map<String, List<String>> _sizeSynonyms = {
  '200ml': ['200ml', '200 ml'],
  '250ml': ['250ml', '250 ml'],
  '500ml': ['500ml', '500 ml'],
  '1l': ['1l', '1 l', '1 litre', '1 liter', '1000ml', '1000 ml'],
  '1litre': ['1l', '1 l', '1 litre', '1 liter', '1000ml', '1000 ml'],
  '1liter': ['1l', '1 l', '1 litre', '1 liter', '1000ml', '1000 ml'],
  '20l': ['20l', '20 l', '20 litre', '20 liter', '20000ml'],
  '20litre': ['20l', '20 l', '20 litre', '20 liter', '20000ml'],
  '20liter': ['20l', '20 l', '20 litre', '20 liter', '20000ml'],
};

/// Case-insensitive, whitespace-trimmed, multi-token product search across
/// name, size, SKU, category, packaging type, and description.
bool matchesProductSearch(ProductModel product, String rawQuery) {
  final trimmed = rawQuery.trim().toLowerCase();
  if (trimmed.isEmpty) return true;

  final haystack = [
    product.name,
    product.size,
    product.sku,
    product.category,
    product.packageType,
    product.description,
  ].join(' ').toLowerCase();

  final compact = trimmed.replaceAll(' ', '');
  final compactSynonyms = _sizeSynonyms[compact];
  if (compactSynonyms != null) {
    return compactSynonyms.any((syn) => haystack.contains(syn));
  }

  final tokens = trimmed.split(RegExp(r'\s+')).where((t) => t.isNotEmpty);
  for (final token in tokens) {
    final variants = _sizeSynonyms[token] ?? [token];
    final matched = variants.any((v) => haystack.contains(v));
    if (!matched) return false;
  }
  return true;
}
