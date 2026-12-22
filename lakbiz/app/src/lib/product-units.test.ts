import { describe, expect, it } from "vitest";
import { groceryProductQuantityLabel, groceryProductUnitDescription } from "@/lib/grocery-localization";
import {
  allowsFractionalQuantity,
  distinctPackageDescription,
  isMeasuredSellingUnit,
  isWeightBasedProduct,
  normalizeQuantityForProduct,
  productPackageDescription,
  productSellingUnit,
} from "@/lib/product-units";

describe("selling units and package descriptions", () => {
  it("keeps package size separate from the quantity sold", () => {
    const sauce = { customFields: { unit: "pcs", unitVariant: "200g" } };
    expect(productSellingUnit(sauce)).toBe("pcs");
    expect(productPackageDescription(sauce)).toBe("200g");
    expect(groceryProductQuantityLabel(2, sauce, "en")).toBe("2 pieces × 200 g");
    expect(groceryProductUnitDescription(sauce, "en")).toBe("pieces × 200 g");
    expect(groceryProductQuantityLabel(2, sauce, "si")).toBe("2 කෑලි × 200 ග්‍රෑම්");
    expect(groceryProductQuantityLabel(2, sauce, "ta")).toBe("2 துண்டுகள் × 200 கிராம்");
  });

  it("uses the selling measure for fractional and whole loose quantities", () => {
    const rice = { customFields: { unit: "kg", unitVariant: "1 kg" } };
    const loose = { customFields: { unit: "kg", unitVariant: "200 g" } };
    expect(isMeasuredSellingUnit(rice)).toBe(true);
    expect(distinctPackageDescription(rice)).toBe("");
    expect(groceryProductQuantityLabel(0.75, rice, "en")).toBe("0.75 kg");
    expect(groceryProductQuantityLabel(2, loose, "en")).toBe("2 kg");
    expect(groceryProductUnitDescription(rice, "si")).toBe("කිලෝග්‍රෑම්");
  });

  it("supports other sectors and missing legacy units without converting quantities", () => {
    const medicine = { customFields: { unit: "box", packSize: "10 tablets" } };
    const legacy = { customFields: { unitVariant: "250 g" } };
    expect(productSellingUnit(medicine)).toBe("box");
    expect(productPackageDescription(medicine)).toBe("10 tablets");
    expect(groceryProductQuantityLabel(3, medicine, "en")).toBe("3 boxes × 10 tablets");
    expect(productSellingUnit(legacy)).toBe("pcs");
    expect(groceryProductQuantityLabel(2, legacy, "en")).toBe("2 pieces × 250 g");
  });

  it("gates weight-based controls and fractional quantities strictly by selling unit", () => {
    const saucePacket = { customFields: { unit: "pcs", unitVariant: "200g" } };
    const bottleDrink = { customFields: { unit: "bottle", packSize: "1 L" } };
    const looseRice = { customFields: { unit: "kg" } };
    const spiceGrams = { customFields: { unit: "g" } };
    const fabricMetres = { customFields: { unit: "m" } };

    expect(isWeightBasedProduct(saucePacket)).toBe(false);
    expect(isWeightBasedProduct(bottleDrink)).toBe(false);
    expect(isWeightBasedProduct(fabricMetres)).toBe(false);
    expect(isWeightBasedProduct(looseRice)).toBe(true);
    expect(isWeightBasedProduct(spiceGrams)).toBe(true);

    expect(allowsFractionalQuantity(saucePacket)).toBe(false);
    expect(allowsFractionalQuantity(looseRice)).toBe(true);
    expect(allowsFractionalQuantity(fabricMetres)).toBe(true);

    expect(normalizeQuantityForProduct(saucePacket, 2.7, 10)).toBe(2);
    expect(normalizeQuantityForProduct(saucePacket, 15, 10)).toBe(10);
    expect(normalizeQuantityForProduct(looseRice, 0.4567, 10)).toBe(0.457);
    expect(normalizeQuantityForProduct(looseRice, -1, 10)).toBe(0);
  });
});
