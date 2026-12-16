import { describe, expect, it } from "vitest";
import { reviewCatalogueIntegrity } from "@/lib/catalogue-integrity";
import type { Product } from "@/lib/types";

function product(id: string, name: string, sku: string, fields: Product["customFields"]): Product {
  return { id, name, sku, category: "Other", sectorId: "grocery", condition: "new", buyPrice: 0,
    sellPrice: 100, stockQty: 5, active: true, customFields: fields };
}

describe("catalogue integrity review", () => {
  it("separates identifier collisions from possible name matches, including inactive products", () => {
    const a = product("a", "Sauce", "ABC", { barcode: "00123", unit: "pcs", unitVariant: "200g" });
    const b = { ...product("b", " sauce ", " abc ", { barcode: " 00123 ", unit: "pcs", packSize: "500 g" }), active: false };
    const issues = reviewCatalogueIntegrity([a, b]);
    expect(issues.filter((i) => i.severity === "confirmed").map((i) => i.kind).sort()).toEqual(["barcode", "sku"]);
    expect(issues.find((i) => i.kind === "name")?.severity).toBe("possible");
    expect(issues.filter((i) => i.kind === "variant")).toHaveLength(2);
    expect(a.customFields.barcode).toBe("00123");
  });

  it("preserves leading zeros and does not flag equivalent package measures", () => {
    const a = product("a", "Sauce 200g", "A", { barcode: "00123", unit: "pcs", unitVariant: "200 g" });
    const b = product("b", "Sauce 0.2kg", "B", { barcode: "123", unit: "pcs", unitVariant: "200g" });
    expect(reviewCatalogueIntegrity([a, b])).toEqual([]);
  });

  it("flags missing identifiers and clear package mismatches for review", () => {
    const item = product("a", "Fanta 1050ml", "", { unit: "bottle", unitVariant: "500 ml" });
    const issues = reviewCatalogueIntegrity([item]);
    expect(issues.map((i) => [i.kind, i.severity])).toEqual([["package", "possible"], ["missing", "information"]]);
    expect(issues.find((i) => i.kind === "missing")?.value).toBe("SKU / barcode");
  });
});
