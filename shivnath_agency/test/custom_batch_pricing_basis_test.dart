import 'package:flutter_test/flutter_test.dart';
import 'package:shivnath_agency/features/admin/inventory/custom_batch_pricing.dart';

void main() {
  test('Scenario A: 10 boxes x 24 units/box @ Rs 92 per box = Rs 920', () {
    final s = CustomBatchPricingCalculator.calculate(
      const CustomBatchPricingInput(
        totalUnits: 240,
        totalBoxes: 10,
        unitsPerBox: 24,
        pricingBasis: 'PER_BOX',
        enteredPrice: 92.0,
        components: [],
        applyGst: false,
      ),
    );
    expect(s.sellingPricePerPeti, 92.0);
    expect(s.sellingPricePerUnit, 3.83);
    expect(s.grossSubtotal, 920.0);
    expect(s.finalOrderAmount, 920.0);
  });

  test('Scenario B: 10 boxes x 24 units/box @ Rs 92 per bottle = Rs 22,080', () {
    final s = CustomBatchPricingCalculator.calculate(
      const CustomBatchPricingInput(
        totalUnits: 240,
        totalBoxes: 10,
        unitsPerBox: 24,
        pricingBasis: 'PER_UNIT',
        enteredPrice: 92.0,
        components: [],
        applyGst: false,
      ),
    );
    expect(s.sellingPricePerUnit, 92.0);
    expect(s.sellingPricePerPeti, 2208.0);
    expect(s.grossSubtotal, 22080.0);
    expect(s.finalOrderAmount, 22080.0);
  });

  test('Scenario C: Unit-only 100 units @ Rs 5 per unit = Rs 500', () {
    final s = CustomBatchPricingCalculator.calculate(
      const CustomBatchPricingInput(
        totalUnits: 100,
        totalBoxes: 0,
        unitsPerBox: 1,
        pricingBasis: 'PER_UNIT',
        enteredPrice: 5.0,
        components: [],
        applyGst: false,
      ),
    );
    expect(s.sellingPricePerUnit, 5.0);
    expect(s.grossSubtotal, 500.0);
    expect(s.finalOrderAmount, 500.0);
  });

  test('Scenario D: 10 boxes x 24 units/box @ Rs 2208 per box = Rs 92/unit & Rs 22,080 total', () {
    final s = CustomBatchPricingCalculator.calculate(
      const CustomBatchPricingInput(
        totalUnits: 240,
        totalBoxes: 10,
        unitsPerBox: 24,
        pricingBasis: 'PER_BOX',
        enteredPrice: 2208.0,
        components: [],
        applyGst: false,
      ),
    );
    expect(s.sellingPricePerPeti, 2208.0);
    expect(s.sellingPricePerUnit, 92.0);
    expect(s.grossSubtotal, 22080.0);
    expect(s.finalOrderAmount, 22080.0);
  });

  test('Reference Scenario: 2 boxes x 30 bottles @ Rs 109/box components = Rs 218 total (Rs 3.63/unit)', () {
    final comps = const [
      CustomComponentCost(name: 'Bottle', quantityPerUnit: 1, unitPrice: 8),
      CustomComponentCost(name: 'Cap', quantityPerUnit: 1, unitPrice: 2),
      CustomComponentCost(name: 'Sticker', quantityPerUnit: 1, unitPrice: 3),
      CustomComponentCost(name: 'Printing', quantityPerUnit: 1, unitPrice: 2),
      CustomComponentCost(name: 'Liquid', quantityPerUnit: 1, unitPrice: 92),
      CustomComponentCost(name: 'Packaging', quantityPerUnit: 1, unitPrice: 2),
    ];
    final s2 = CustomBatchPricingCalculator.calculate(
      CustomBatchPricingInput(
        totalUnits: 60,
        totalBoxes: 2,
        unitsPerBox: 30,
        pricingBasis: 'PER_BOX',
        marginType: 'NONE',
        components: comps,
        applyGst: false,
      ),
    );
    expect(s2.componentCostPerBox, 109.0);
    expect(s2.componentCostPerUnit, 3.63);
    expect(s2.totalMaterialCost, 218.0);
    expect(s2.finalOrderAmount, 218.0);

    final s1 = CustomBatchPricingCalculator.calculate(
      CustomBatchPricingInput(
        totalUnits: 30,
        totalBoxes: 1,
        unitsPerBox: 30,
        pricingBasis: 'PER_BOX',
        marginType: 'NONE',
        components: comps,
        applyGst: false,
      ),
    );
    expect(s1.finalOrderAmount, 109.0);

    final s10 = CustomBatchPricingCalculator.calculate(
      CustomBatchPricingInput(
        totalUnits: 240,
        totalBoxes: 10,
        unitsPerBox: 24,
        pricingBasis: 'PER_BOX',
        marginType: 'NONE',
        components: comps,
        applyGst: false,
      ),
    );
    expect(s10.componentCostPerUnit, 4.54);
    expect(s10.finalOrderAmount, 1090.0);
  });
}
