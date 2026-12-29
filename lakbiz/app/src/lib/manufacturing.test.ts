import { describe, expect, it } from "vitest";
import {
  calculateBomUnitCost,
  computeMaterialRequirements,
  computeProductionCostAndYield,
  type BillOfMaterials,
} from "./manufacturing";

describe("Manufacturing & BOM domain", () => {
  const bom: BillOfMaterials = {
    id: "bom-1",
    bomCode: "BOM-001",
    version: 1,
    finishedProductId: "fg-1",
    finishedProductName: "Spiced Chili Paste 250g",
    components: [
      { productId: "rm-1", productName: "Dried Chili", qtyPerUnit: 0.2, unitCostLkr: 1200, unitLabel: "kg" }, // 240
      { productId: "rm-2", productName: "Glass Jar 250g", qtyPerUnit: 1, unitCostLkr: 65, unitLabel: "pcs" }, // 65
    ],
    standardLabourCostPerUnitLkr: 45,
    standardOverheadCostPerUnitLkr: 20,
    active: true,
    createdAt: "2026-12-29T00:00:00Z",
  };

  it("computes BOM standard unit cost and flags MRP shortages accurately", () => {
    const unit = calculateBomUnitCost(bom);
    expect(unit.materialCostPerUnitLkr).toBe(305);
    expect(unit.totalStandardUnitCostLkr).toBe(370);

    const mrp = computeMaterialRequirements(bom, 100, { "rm-1": 15, "rm-2": 120 });
    expect(mrp.hasShortage).toBe(true);
    expect(mrp.lines[0].requiredQty).toBe(20);
    expect(mrp.lines[0].shortageQty).toBe(5);
    expect(mrp.lines[1].shortageQty).toBe(0);
    expect(mrp.totalMaterialCostLkr).toBe(30500);
  });

  it("calculates manufacturing cost per good unit, yield %, and scrap %", () => {
    const res = computeProductionCostAndYield({
      plannedQty: 100,
      goodOutputQty: 95,
      scrapQty: 5,
      materialCostLkr: 30500,
      labourCostLkr: 4500,
      overheadCostLkr: 2000,
    });
    expect(res.totalManufacturingCostLkr).toBe(37000);
    expect(res.unitManufacturingCostLkr).toBe(389.47);
    expect(res.yieldPercent).toBe(95);
    expect(res.scrapPercent).toBe(5);
  });
});
