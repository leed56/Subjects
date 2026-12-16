import { describe, expect, it } from "vitest";
import { possibleProductNameMatches, productMargin, validateProductDraft } from "./product-form-validation";
import type { ProductInput } from "@/lib/store/types";
import type { Product } from "@/lib/types";
import { addProduct } from "@/lib/store/actions";
import { emptyAppData } from "@/lib/store/storage";

const existing: Product = { id: "p1", name: "Rice 1kg", sku: "R-01", category: "Rice, Flour & Grains",
  sectorId: "grocery", condition: "new", buyPrice: 60, sellPrice: 100, stockQty: 4, active: false,
  customFields: { barcode: "001234" } };
const draft: ProductInput = { name: "Rice 1kg", sku: "r-01", category: "Rice, Flour & Grains",
  sectorId: "grocery", unit: "kg", buyPrice: 60, sellPrice: 100, stockQty: 1,
  customFields: { barcode: " 001234 " }, active: true };

describe("product form validation", () => {
  it("checks identifiers across active and inactive products, excluding the edited item", () => {
    expect(validateProductDraft(draft, [existing])).toEqual({ sku: "duplicateSku", barcode: "duplicateBarcode" });
    expect(validateProductDraft(draft, [existing], "p1")).toEqual({});
  });
  it("requires a valid category and checks numeric values", () => {
    expect(validateProductDraft({ ...draft, name: "", category: "Grocery", buyPrice: -1, sellPrice: 0,
      stockQty: NaN, reorderLevel: -2 }, [])).toEqual({
      name: "required", category: "invalidCategory", buyPrice: "nonNegative", sellPrice: "sellingPrice",
      stockQty: "nonNegative", reorderLevel: "nonNegative",
    });
    expect(validateProductDraft({ ...draft, category: "Old category" }, [], "p1", "Old category")).toEqual({});
  });
  it("warns on names without blocking legitimate variants", () => {
    expect(possibleProductNameMatches(" rice  1KG ", [existing])).toHaveLength(1);
    expect(possibleProductNameMatches("Rice 1kg", [existing], "p1")).toHaveLength(0);
  });
  it("uses selling price for gross margin and leaves missing costs unknown", () => {
    expect(productMargin(60, 100)).toEqual({ profit: 40, margin: 40 });
    expect(productMargin(120, 100)).toEqual({ profit: -20, margin: -20 });
    expect(productMargin(0, 100)).toBeNull();
    expect(productMargin(60, 0)).toBeNull();
  });
  it("reuses product and opening-stock identifiers when retrying a creation", () => {
    const ids = { productId: "draft-product", openingLogId: "draft-opening" };
    const result = addProduct(emptyAppData(), { ...draft, stockQty: 3 }, ids);
    expect(result.products[0].id).toBe(ids.productId);
    expect(result.stockLogs[0]).toMatchObject({ id: ids.openingLogId, productId: ids.productId, qty: 3 });
  });
});
