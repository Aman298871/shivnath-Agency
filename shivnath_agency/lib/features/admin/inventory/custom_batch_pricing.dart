/// Deterministic Custom Batch pricing & packaging calculator matching
/// backend `apply_custom_batch_pricing_atomic` (`inventory/services.py`) and
/// React Web Admin `PlantStock.jsx`.
class CustomBatchPricingInput {
  final int totalUnits;
  final int totalBoxes;
  final int unitsPerBox;
  final String costingUnit; // 'UNIT' or 'PETI'
  final String pricingBasis; // 'PER_UNIT' or 'PER_BOX'
  final double? enteredPrice; // Optional direct selling/quotation price in selected basis
  final List<CustomComponentCost> components;
  final double perUnitAdditionalCharges;
  final double additionalCharges;
  final String marginType; // 'PERCENT', 'FLAT_PER_UNIT', 'NONE'
  final double marginValue;
  final double discountAmount;
  final bool applyGst;
  final double gstRatePercent;
  final double amountReceived;

  const CustomBatchPricingInput({
    required this.totalUnits,
    required this.totalBoxes,
    required this.unitsPerBox,
    this.costingUnit = 'PETI',
    this.pricingBasis = 'PER_BOX',
    this.enteredPrice,
    required this.components,
    this.perUnitAdditionalCharges = 0.0,
    this.additionalCharges = 0.0,
    this.marginType = 'PERCENT',
    this.marginValue = 0.0,
    this.discountAmount = 0.0,
    this.applyGst = true,
    this.gstRatePercent = 18.0,
    this.amountReceived = 0.0,
  });
}

class CustomComponentCost {
  final String name;
  final double quantityPerUnit;
  final double unitPrice;

  const CustomComponentCost({
    required this.name,
    required this.quantityPerUnit,
    required this.unitPrice,
  });

  double get costPerUnit => quantityPerUnit * unitPrice;
}

class CustomBatchPricingSummary {
  final double componentCostPerCostingUnit;
  final double componentCostPerUnit;
  final double componentCostPerBox;
  final double totalMaterialCost;
  final double effectiveCostPerCostingUnit;
  final double sellingPricePerCostingUnit;
  final double sellingPricePerUnit;
  final double sellingPricePerPeti;
  final double grossSubtotal;
  final double discountAmount;
  final double taxableAmount;
  final double gstAmount;
  final double finalOrderAmount;
  final double amountReceived;
  final double balanceDue;

  const CustomBatchPricingSummary({
    required this.componentCostPerCostingUnit,
    required this.componentCostPerUnit,
    required this.componentCostPerBox,
    required this.totalMaterialCost,
    required this.effectiveCostPerCostingUnit,
    required this.sellingPricePerCostingUnit,
    required this.sellingPricePerUnit,
    required this.sellingPricePerPeti,
    required this.grossSubtotal,
    required this.discountAmount,
    required this.taxableAmount,
    required this.gstAmount,
    required this.finalOrderAmount,
    required this.amountReceived,
    required this.balanceDue,
  });
}

class CustomBatchPricingCalculator {
  CustomBatchPricingCalculator._();

  static double _round2(double v) => double.parse(v.toStringAsFixed(2));

  static CustomBatchPricingSummary calculate(CustomBatchPricingInput input) {
    final upb = input.unitsPerBox > 0 ? input.unitsPerBox : 1;
    final basis = input.pricingBasis.toUpperCase();
    final isPeti = basis == 'PER_BOX' ||
        (basis.isEmpty && input.costingUnit.toUpperCase() == 'PETI');
    final int multiplier = isPeti
        ? (input.totalBoxes > 0
            ? input.totalBoxes
            : (input.totalUnits > 0 ? (input.totalUnits / upb).ceil() : 1))
        : (input.totalUnits > 0 ? input.totalUnits : 0);

    double compSum = 0.0;
    for (final c in input.components) {
      if (c.name.trim().isEmpty) continue;
      compSum += c.costPerUnit;
    }

    final batchChargePerDenom =
        multiplier > 0 ? (input.additionalCharges / multiplier) : 0.0;
    final effectiveCost =
        compSum + input.perUnitAdditionalCharges + batchChargePerDenom;

    double sellingPerDenom;
    double grossSubtotal;
    if (input.enteredPrice != null && input.enteredPrice! >= 0) {
      sellingPerDenom = _round2(input.enteredPrice!);
      final basicTotal = _round2(sellingPerDenom * multiplier);
      final extraTotal = _round2(
          (input.perUnitAdditionalCharges * multiplier) + input.additionalCharges);
      grossSubtotal = _round2(basicTotal + extraTotal);
    } else {
      final mType = input.marginType.toUpperCase();
      if (mType == 'PERCENT') {
        sellingPerDenom = effectiveCost * (1.0 + (input.marginValue / 100.0));
      } else if (mType == 'FLAT_PER_UNIT') {
        sellingPerDenom = effectiveCost + input.marginValue;
      } else {
        sellingPerDenom = effectiveCost;
      }
      sellingPerDenom = _round2(sellingPerDenom);
      grossSubtotal = _round2(sellingPerDenom * multiplier);
    }

    final sellingPerUnit =
        isPeti ? _round2(sellingPerDenom / upb) : sellingPerDenom;
    final sellingPerPeti =
        isPeti ? sellingPerDenom : _round2(sellingPerDenom * upb);

    final taxable =
        _round2((grossSubtotal - input.discountAmount).clamp(0.0, double.infinity));
    final gstAmt =
        input.applyGst ? _round2(taxable * (input.gstRatePercent / 100.0)) : 0.0;
    final finalAmt = _round2(taxable + gstAmt);
    final balance =
        _round2((finalAmt - input.amountReceived).clamp(0.0, double.infinity));

    final compCostPerUnit = isPeti ? _round2(compSum / upb) : _round2(compSum);
    final compCostPerBox = isPeti ? _round2(compSum) : _round2(compSum * upb);
    final totalMatCost = _round2(compSum * multiplier);

    return CustomBatchPricingSummary(
      componentCostPerCostingUnit: _round2(compSum),
      componentCostPerUnit: compCostPerUnit,
      componentCostPerBox: compCostPerBox,
      totalMaterialCost: totalMatCost,
      effectiveCostPerCostingUnit: _round2(effectiveCost),
      sellingPricePerCostingUnit: sellingPerDenom,
      sellingPricePerUnit: sellingPerUnit,
      sellingPricePerPeti: sellingPerPeti,
      grossSubtotal: grossSubtotal,
      discountAmount: _round2(input.discountAmount),
      taxableAmount: taxable,
      gstAmount: gstAmt,
      finalOrderAmount: finalAmt,
      amountReceived: _round2(input.amountReceived),
      balanceDue: balance,
    );
  }
}
