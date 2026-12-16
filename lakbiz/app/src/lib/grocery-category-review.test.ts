import { describe, expect, it } from "vitest";
import { suggestGroceryCategory } from "./grocery-category-review";
import type { Product } from "@/lib/types";

function product(name: string, category = "Rice, Flour & Dry Goods", overrides: Partial<Product> = {}): Product {
  return { id: "p1", name, category, sectorId: "grocery", active: true, condition: "new", buyPrice: 12, sellPrice: 20, stockQty: 3, customFields: {}, ...overrides };
}

describe("grocery category review", () => {
  it.each([
    ["MD Tomato Sauce 200g", "Sauces & Condiments"],
    ["Fanta 1050ml", "Water & Soft Drinks"],
    ["Kotmale Milky Pop", "Milk & Dairy"],
    ["Little Lion Milky Cookies", "Biscuits & Crackers"],
    ["Laxapana Day Light 18W", "Household Electrical"],
    ["ED Dark Sauce", "Sauces & Condiments"],
    ["Sharpener Metal", "Stationery"],
    ["Cuttlefish Flavour Soya Meat", "Soya & Dry Foods"],
  ])("suggests a review for %s", (name, category) => {
    const original = product(name);
    expect(suggestGroceryCategory(original)?.suggestedCategory).toBe(category);
    expect(original.category).toBe("Rice, Flour & Dry Goods");
  });

  it.each(["Tomato Sauce Flavour Chips", "Chicken Curry Powder", "Fanta Biscuits", "Cuttlefish", "Metal Tool"])("abstains for %s", (name) => {
    expect(suggestGroceryCategory(product(name))).toBeNull();
  });

  it("skips inactive, non-grocery and already correctly classified products", () => {
    expect(suggestGroceryCategory(product("Fanta", "Other", { active: false }))).toBeNull();
    expect(suggestGroceryCategory(product("Fanta", "Other", { sectorId: "pharmacy" }))).toBeNull();
    expect(suggestGroceryCategory(product("Fanta", "Beverages"))).toBeNull();
  });
});
