import { describe, expect, it } from "vitest";
import { inventoryValuation } from "@/lib/inventory-valuation";
import { addProduct, adjustStock, writeOffStock } from "@/lib/store/actions";
import { emptyAppData } from "@/lib/store/storage";
import type { Product } from "@/lib/types";

function product(id: string, qty: number, buyPrice: number, sellPrice: number, active = true): Product {
  return { id, name: id, category: "Other", sectorId: "grocery", condition: "new", buyPrice, sellPrice,
    stockQty: qty, active, customFields: { unit: "kg" } };
}

describe("inventory valuation", () => {
  it("separates readiness, unknown costs, inactive and negative stock", () => {
    const products = [product("rice", 2.5, 60, 100), product("unknown-cost", 2, 0, 50),
      product("unpriced", 3, 10, 0), product("negative", -2, 20, 40),
      product("inactive", 8, 10, 20, false), product("empty", 0, 5, 10)];
    expect(inventoryValuation(products, true)).toEqual({
      activeCount: 5, readyCount: 2, missingSellingPriceCount: 1, missingCostCount: 1,
      missingCostWithStockCount: 1, negativeStockCount: 1, inactiveWithStockCount: 1,
      retailValue: 350, costValue: 180,
    });
    expect(inventoryValuation(products, false)).toMatchObject({ costValue: null, missingCostCount: null, missingCostWithStockCount: null });
  });

  it("rejects invalid and excessive movements without creating mismatched logs", () => {
    const data = addProduct(emptyAppData(), { name: "Rice", category: "Other", sectorId: "grocery",
      unit: "kg", buyPrice: 60, sellPrice: 100, stockQty: 2.5 });
    const id = data.products[0].id;
    expect(adjustStock(data, id, 3, "out")).toBe(data);
    expect(writeOffStock(data, id, 3)).toBe(data);
    expect(adjustStock(data, id, -1, "in")).toBe(data);
    expect(adjustStock(data, id, NaN, "in")).toBe(data);
    const next = writeOffStock(data, id, 0.75, "Damaged");
    expect(next.products[0].stockQty).toBe(1.75);
    expect(next.stockLogs[0]).toMatchObject({ type: "write_off", qty: 0.75 });
  });
});
