import { describe, expect, it } from "vitest";
import { matchPosBarcode } from "@/lib/pos-barcode-match";
import type { Product } from "@/lib/types";

function item(id: string, barcode: string, sku = ""): Product {
  return { id, name: id, sku, category: "Other", sectorId: "grocery", condition: "new",
    buyPrice: 1, sellPrice: 2, stockQty: 3, active: true, customFields: { barcode } };
}

describe("POS barcode matching", () => {
  it("prefers exact matches, preserves zeros and accepts a unique numeric suffix", () => {
    const a = item("a", "04792085002395", "SKU-A");
    expect(matchPosBarcode("04792085002395", [a])).toMatchObject({ status: "matched", match: "exact", product: a });
    expect(matchPosBarcode("sku-a", [a])).toMatchObject({ status: "matched", match: "exact" });
    expect(matchPosBarcode("792085002395", [a])).toMatchObject({ status: "matched", match: "suffix" });
    expect(matchPosBarcode("2395", [a])).toEqual({ status: "none" });
  });

  it("never chooses between colliding identifiers or suffixes", () => {
    const a = item("a", "14792085002395");
    const b = item("b", "24792085002395");
    expect(matchPosBarcode("792085002395", [a, b]).status).toBe("ambiguous");
    expect(matchPosBarcode("14792085002395", [a, item("c", "14792085002395")]).status).toBe("ambiguous");
    expect(matchPosBarcode("14792085002395", [a, b])).toMatchObject({ status: "matched", match: "exact" });
  });
});
