import { describe, expect, it } from "vitest";
import {
  buildDepartmentRevenueReport,
  categoryAtSale,
  classifyRevenueDepartment,
} from "./department-revenue";
import type { Sale } from "@/lib/store/types";
import type { Product } from "@/lib/types";

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: overrides.id ?? "p-1",
    name: overrides.name ?? "Item",
    sku: overrides.sku,
    category: overrides.category ?? "General",
    sectorId: "grocery",
    condition: "new",
    buyPrice: overrides.buyPrice ?? 0,
    sellPrice: overrides.sellPrice ?? 100,
    stockQty: overrides.stockQty ?? 10,
    active: true,
    customFields: overrides.customFields ?? {},
  };
}

describe("department-revenue", () => {
  it("classifies Chicken, Grinding Services, Spices, Maliban, Munchee, and ED (Edinburgh) accurately", () => {
    expect(classifyRevenueDepartment("Broiler Chicken Whole")).toBe("chicken");
    expect(classifyRevenueDepartment("Chicken Drumsticks 1kg")).toBe("chicken");
    expect(classifyRevenueDepartment("Chicken Breast Skinless")).toBe("chicken");
    expect(classifyRevenueDepartment("Parent Bird / Farm Chicken")).toBe("chicken");
    expect(classifyRevenueDepartment("Kukul Mas Curry Cut")).toBe("chicken");
    expect(classifyRevenueDepartment("CHICKEN LIVER")).toBe("chicken");
    expect(classifyRevenueDepartment("Bairaha Chicken 400g")).toBe("chicken");

    // Chicken-flavoured noodles, soya meat, soup cubes, and fish must NOT be classified as poultry
    expect(classifyRevenueDepartment("Kottu Mee raman Fiery Chicken 110g")).not.toBe("chicken");
    expect(classifyRevenueDepartment("Maggi Chicken 73g")).not.toBe("chicken");
    expect(classifyRevenueDepartment("LankaSoy Chicken 90g")).not.toBe("chicken");
    expect(classifyRevenueDepartment("Maggi Chicken Soup Cubes 25 x 4g Tin")).not.toBe("chicken");
    expect(classifyRevenueDepartment("Katta Karawala")).not.toBe("chicken");

    expect(classifyRevenueDepartment("Coffee Seeds Grinding")).toBe("grinding");
    expect(classifyRevenueDepartment("Red Dried Chillies Grinding")).toBe("grinding");
    expect(classifyRevenueDepartment("හාල් ඇඹරීම")).toBe("grinding");

    expect(classifyRevenueDepartment("Maliban Gold Marie 80g")).toBe("maliban");
    expect(classifyRevenueDepartment("Munchee Cream Cracker 190g")).toBe("munchee");
    expect(classifyRevenueDepartment("ED Tomato Sauce 400g")).toBe("edinburgh");
    expect(classifyRevenueDepartment("Edinborough Chilli Paste")).toBe("edinburgh");
    expect(classifyRevenueDepartment("Red Rice 1kg")).toBe("rice_dry");
    expect(classifyRevenueDepartment("Roasted Chilli Powder 100g")).toBe("spices");
    expect(classifyRevenueDepartment("Elephant House EGB 400ml")).toBe("beverages");
    expect(classifyRevenueDepartment("Sunquick Orange 330ml")).toBe("beverages");
    expect(classifyRevenueDepartment("Big Onion 1kg")).toBe("vegetables");
    expect(classifyRevenueDepartment("අර්තාපල් (Potato) 1kg")).toBe("vegetables");
    expect(classifyRevenueDepartment("Carrot 500g", makeProduct({ category: "Vegetables" }))).toBe("vegetables");
  });

  it("rolls up Chicken cuts and Grinding services into department revenue with proportional discounts", () => {
    const products: Product[] = [
      makeProduct({ id: "c1", name: "Broiler Chicken", buyPrice: 900, sellPrice: 1200 }),
      makeProduct({ id: "c2", name: "Chicken Drumsticks", buyPrice: 1100, sellPrice: 1400 }),
      makeProduct({
        id: "g1",
        name: "Red Dried Chillies Grinding",
        sku: "GRC-SVC-GRIND-RED_CHILLI",
        category: "Grinding Services",
        buyPrice: 0,
        sellPrice: 250,
        customFields: { serviceType: "grinding" },
      }),
      makeProduct({ id: "m1", name: "Maliban Marie 80g", buyPrice: 110, sellPrice: 140 }),
    ];

    const sales: Sale[] = [
      {
        id: "s1",
        date: "2026-12-06T09:00:00.000Z",
        lines: [
          { productId: "c1", productName: "Broiler Chicken", qty: 2, unitPrice: 1200, buyPrice: 900 },
          { productId: "c2", productName: "Chicken Drumsticks", qty: 1, unitPrice: 1400, buyPrice: 1100 },
          { productId: "g1", productName: "Red Dried Chillies Grinding", qty: 0.5, unitPrice: 250, buyPrice: 0 },
          { productId: "m1", productName: "Maliban Marie 80g", qty: 2, unitPrice: 140, buyPrice: 110 },
        ],
        total: 4205,
        profit: 1085,
        paymentMethod: "cash",
        creditAmount: 0,
      },
    ];

    const report = buildDepartmentRevenueReport(sales, products);
    const chicken = report.departments.find((d) => d.meta.id === "chicken");
    const grinding = report.departments.find((d) => d.meta.id === "grinding");
    const maliban = report.departments.find((d) => d.meta.id === "maliban");

    expect(chicken?.revenue).toBe(3800);
    expect(chicken?.items).toHaveLength(2);
    expect(grinding?.revenue).toBe(125);
    expect(grinding?.qty).toBe(0.5);
    expect(maliban?.revenue).toBe(280);
    expect(report.totalRevenue).toBe(4205);
  });
});

describe("historical grocery categories", () => {
  const changes = [
    { id: "a", productId: "p1", previousCategory: "Vegetables", recordedAt: "2026-12-03T10:00:00Z" },
    { id: "b", productId: "p1", previousCategory: "Milk & Dairy", recordedAt: "2026-12-05T10:00:00Z" },
  ];

  it("uses the category in effect at each sale, independent of input order", () => {
    expect(categoryAtSale("p1", "2026-12-02T10:00:00Z", "Stationery", [...changes].reverse())).toBe("Vegetables");
    expect(categoryAtSale("p1", "2026-12-04T10:00:00Z", "Stationery", changes)).toBe("Milk & Dairy");
    expect(categoryAtSale("p1", "2026-12-06T10:00:00Z", "Stationery", changes)).toBe("Stationery");
    expect(categoryAtSale("p2", "2026-12-02T10:00:00Z", "Other", changes)).toBe("Other");
  });

  it("keeps the same product in separate historical department rows", () => {
    const product = makeProduct({ id: "p1", name: "Item", category: "Stationery" });
    const sale = (id: string, date: string): Sale => ({
      id, date, lines: [{ productId: "p1", productName: "Item", qty: 1, unitPrice: 100, buyPrice: 50 }],
      total: 100, profit: 50, paymentMethod: "cash", creditAmount: 0,
    });
    const report = buildDepartmentRevenueReport([
      sale("s1", "2026-12-02T10:00:00Z"), sale("s2", "2026-12-06T10:00:00Z"),
    ], [product], changes);
    expect(report.items.map((item) => item.category).sort()).toEqual(["Stationery", "Vegetables"]);
    expect(report.totalRevenue).toBe(200);
  });
});
