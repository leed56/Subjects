import { describe, expect, it } from "vitest";
import { sectorAllowsRoute } from "./sector-features";
import {
  calculateMenuItemMargin,
  calculateRestaurantOrderTotals,
  calculateWastageLossLkr,
  mergeRestaurantOrders,
  splitRestaurantBillEqual,
  type RestaurantMenuItem,
  type RestaurantOrder,
} from "./restaurant";

describe("Restaurant & Café domain", () => {
  it("calculates recipe costing, food cost %, dine-in service charge, and exact split bills", () => {
    const kottu: RestaurantMenuItem = {
      id: "m-1",
      name: "Chicken Cheese Kottu",
      category: "Kottu & Short Eats",
      sellPriceLkr: 1450,
      station: "Grill",
      modifiers: [{ name: "Extra Cheese", priceDeltaLkr: 200 }],
      recipe: [
        { ingredientName: "Godamba Roti", qty: 0.35, unit: "kg", unitCostLkr: 600 }, // 210
        { ingredientName: "Chicken Curry", qty: 0.15, unit: "kg", unitCostLkr: 1800 }, // 270
        { ingredientName: "Cheese Portion", qty: 1, unit: "pack", unitCostLkr: 180 }, // 180
      ],
      active: true,
    };

    const margin = calculateMenuItemMargin(kottu);
    expect(margin.recipeCostLkr).toBe(660);
    expect(margin.grossProfitLkr).toBe(790);
    expect(margin.foodCostPercent).toBe(45.5);

    const order: RestaurantOrder = {
      id: "ord-1",
      orderNo: "KOT-101",
      channel: "dine_in",
      tableId: "T1",
      tableLabel: "Table 1",
      guestCount: 3,
      serviceChargePercent: 10,
      status: "open",
      openedAt: "2026-12-29T12:00:00Z",
      lines: [
        {
          id: "ln-1",
          menuItemId: "m-1",
          name: "Chicken Cheese Kottu",
          qty: 2,
          basePriceLkr: 1450,
          selectedModifiers: [{ name: "Extra Cheese", priceDeltaLkr: 200 }],
          kotStatus: "preparing",
          station: "Grill",
        },
      ],
    };

    const totals = calculateRestaurantOrderTotals(order);
    // (1450 + 200) * 2 = 3300 subtotal; 10% service charge = 330; grand total = 3630
    expect(totals).toEqual({ subtotalLkr: 3300, serviceChargeLkr: 330, grandTotalLkr: 3630 });

    // Split Rs. 100.00 across 3 guests -> [33.34, 33.33, 33.33] summing to exactly 100.00
    const shares = splitRestaurantBillEqual(100, 3);
    expect(shares).toEqual([33.34, 33.33, 33.33]);
    expect(Math.round(shares.reduce((a, b) => a + b, 0) * 100)).toBe(10000);
  });

  it("merges table orders, calculates wastage cost, and enforces strict sector route isolation", () => {
    const t1: RestaurantOrder = {
      id: "o1",
      orderNo: "KOT-1",
      channel: "dine_in",
      guestCount: 2,
      serviceChargePercent: 10,
      status: "open",
      openedAt: "2026-12-29T12:00:00Z",
      lines: [],
    };
    const t2: RestaurantOrder = {
      ...t1,
      id: "o2",
      orderNo: "KOT-2",
      guestCount: 3,
      lines: [
        {
          id: "l1",
          menuItemId: "m2",
          name: "Iced Milo",
          qty: 2,
          basePriceLkr: 450,
          selectedModifiers: [],
          kotStatus: "queued",
          station: "Beverage Bar",
        },
      ],
    };

    const merged = mergeRestaurantOrders(t1, t2);
    expect(merged.guestCount).toBe(5);
    expect(merged.lines).toHaveLength(1);
    expect(calculateWastageLossLkr(2.5, 420)).toBe(1050);

    // Isolation: restaurant route is accessible ONLY to restaurant sector
    expect(sectorAllowsRoute("restaurant", "/restaurant")).toBe(true);
    expect(sectorAllowsRoute("grocery", "/restaurant")).toBe(false);
    expect(sectorAllowsRoute("pharmacy", "/restaurant")).toBe(false);
    expect(sectorAllowsRoute("textile", "/restaurant")).toBe(false);
  });
});
