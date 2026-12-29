import { describe, expect, it } from "vitest";
import {
  computeStocktakeLineMetrics,
  computeStocktakeSummary,
  exportStocktakeCsv,
  planStocktakeAdjustments,
  type StocktakeLine,
  type StocktakeSession,
} from "./stocktake";

const baseLine: StocktakeLine = {
  productId: "p1",
  productName: "Samba Rice",
  sku: "GRC-RIC-001",
  barcode: "4792024002503",
  unit: "kg",
  baselineQty: 50,
  countedQty: null,
  damagedQty: 0,
  unitCost: 200,
  unitPrice: 250,
};

describe("stocktake domain engine", () => {
  it("computes missing, excess, damaged and financial variance accurately", () => {
    const missingAndDamaged = computeStocktakeLineMetrics(
      { ...baseLine, countedQty: 45, damagedQty: 2 },
      50,
    );
    expect(missingAndDamaged.varianceQty).toBe(-5);
    expect(missingAndDamaged.damagedQty).toBe(2);
    expect(missingAndDamaged.missingQty).toBe(3);
    expect(missingAndDamaged.excessQty).toBe(0);
    expect(missingAndDamaged.varianceCostValue).toBe(-1000);
    expect(missingAndDamaged.varianceRetailValue).toBe(-1250);

    const excess = computeStocktakeLineMetrics({ ...baseLine, countedQty: 53.5 }, 50);
    expect(excess.excessQty).toBe(3.5);
    expect(excess.missingQty).toBe(0);
    expect(excess.varianceCostValue).toBe(700);
  });

  it("detects live sales occurring during a count and generates safe delta adjustments", () => {
    // Baseline was 50; during the count 4 units were sold so live stock is 46.
    // Physical shelf count relative to baseline found 2 missing and 1 damaged (counted 47).
    const line: StocktakeLine = { ...baseLine, countedQty: 47, damagedQty: 1 };
    const metrics = computeStocktakeLineMetrics(line, 46);
    expect(metrics.movedDuringCount).toBe(true);
    expect(metrics.movementDuringCount).toBe(-4);

    // Delta plan deducts only the 1 damaged + 2 missing (leaving 46 - 3 = 43, preserving the 4 sold!).
    const plan = planStocktakeAdjustments("STK-20261228-101", [line], { p1: 46 });
    expect(plan).toEqual([
      {
        productId: "p1",
        productName: "Samba Rice",
        action: "write_off",
        qty: 1,
        note: "Stocktake STK-20261228-101: damaged -1 kg",
      },
      {
        productId: "p1",
        productName: "Samba Rice",
        action: "stock_out",
        qty: 2,
        note: "Stocktake STK-20261228-101: missing -2 kg",
      },
    ]);
  });

  it("clamps outbound deltas so live stock never drops below zero and skips uncounted lines", () => {
    const uncounted: StocktakeLine = { ...baseLine, productId: "p2", countedQty: null };
    const heavyMissing: StocktakeLine = { ...baseLine, productId: "p3", baselineQty: 10, countedQty: 2 };
    const plan = planStocktakeAdjustments("STK-20261228-102", [uncounted, heavyMissing], {
      p2: 10,
      p3: 5, // live stock dropped to 5 from concurrent sales
    });
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ productId: "p3", action: "stock_out", qty: 5 });
  });

  it("summarizes session totals and hides cost columns in CSV for non-financial roles", () => {
    const lines: StocktakeLine[] = [
      { ...baseLine, productId: "p1", countedQty: 48, damagedQty: 1 },
      { ...baseLine, productId: "p2", productName: "Sugar", countedQty: 52 },
      { ...baseLine, productId: "p3", productName: "Flour", countedQty: null },
    ];
    const summary = computeStocktakeSummary(lines, { p1: 50, p2: 50, p3: 50 });
    expect(summary.totalLines).toBe(3);
    expect(summary.countedLines).toBe(2);
    expect(summary.uncountedLines).toBe(1);
    expect(summary.totalMissingQty).toBe(1);
    expect(summary.totalDamagedQty).toBe(1);
    expect(summary.totalExcessQty).toBe(2);

    const session: StocktakeSession = {
      id: "s1",
      sessionNo: "STK-20261228-103",
      orgId: "org-1",
      title: "Monthly Count",
      locationName: "Main Store",
      scope: "all",
      categoryFilter: "all",
      status: "draft",
      createdAt: "2026-12-28T09:00:00Z",
      updatedAt: "2026-12-28T09:10:00Z",
      lines,
    };
    const staffCsv = exportStocktakeCsv(session, { p1: 50, p2: 50, p3: 50 }, false);
    expect(staffCsv).not.toContain("Variance Cost (LKR)");
    const ownerCsv = exportStocktakeCsv(session, { p1: 50, p2: 50, p3: 50 }, true);
    expect(ownerCsv).toContain("Variance Cost (LKR)");
  });
});
