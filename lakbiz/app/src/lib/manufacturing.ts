import { fromMinorUnits, toMinorUnits } from "@/lib/format";

export type BomComponentLine = {
  productId: string;
  productName: string;
  qtyPerUnit: number;
  unitCostLkr: number;
  unitLabel: string;
};

export type BillOfMaterials = {
  id: string;
  bomCode: string;
  version: number;
  finishedProductId: string;
  finishedProductName: string;
  components: BomComponentLine[];
  standardLabourCostPerUnitLkr: number;
  standardOverheadCostPerUnitLkr: number;
  active: boolean;
  createdAt: string;
};

export type ProductionOrderStatus = "draft" | "in_progress" | "completed" | "cancelled";

export type ProductionOrder = {
  id: string;
  orderNo: string;
  bomId: string;
  bomVersion: number;
  finishedProductId: string;
  finishedProductName: string;
  plannedQty: number;
  goodOutputQty: number;
  scrapQty: number;
  labourCostLkr: number;
  overheadCostLkr: number;
  materialCostLkr: number;
  status: ProductionOrderStatus;
  stage: "Materials Ready" | "In Assembly" | "Quality Check" | "Finished";
  stockPosted: boolean;
  createdAt: string;
  completedAt?: string;
};

export type MaterialRequirement = {
  productId: string;
  productName: string;
  requiredQty: number;
  availableQty: number;
  shortageQty: number;
  estimatedCostLkr: number;
};

export function calculateBomUnitCost(bom: BillOfMaterials): {
  materialCostPerUnitLkr: number;
  totalStandardUnitCostLkr: number;
} {
  let matMinor = 0;
  for (const c of bom.components) {
    matMinor += Math.round(Math.max(0, c.qtyPerUnit) * toMinorUnits(Math.max(0, c.unitCostLkr)));
  }
  const labourMinor = toMinorUnits(Math.max(0, bom.standardLabourCostPerUnitLkr));
  const overheadMinor = toMinorUnits(Math.max(0, bom.standardOverheadCostPerUnitLkr));
  return {
    materialCostPerUnitLkr: fromMinorUnits(matMinor),
    totalStandardUnitCostLkr: fromMinorUnits(matMinor + labourMinor + overheadMinor),
  };
}

export function computeMaterialRequirements(
  bom: BillOfMaterials,
  plannedQty: number,
  stockByProductId: Record<string, number>,
): { lines: MaterialRequirement[]; hasShortage: boolean; totalMaterialCostLkr: number } {
  const qty = Math.max(0, plannedQty);
  let totalCostMinor = 0;
  let hasShortage = false;
  const lines: MaterialRequirement[] = bom.components.map((c) => {
    const requiredQty = Math.round(c.qtyPerUnit * qty * 1000) / 1000;
    const availableQty = Math.max(0, Number(stockByProductId[c.productId] ?? 0));
    const shortageQty = Math.max(0, Math.round((requiredQty - availableQty) * 1000) / 1000);
    if (shortageQty > 0) hasShortage = true;
    const lineCostMinor = Math.round(requiredQty * toMinorUnits(Math.max(0, c.unitCostLkr)));
    totalCostMinor += lineCostMinor;
    return {
      productId: c.productId,
      productName: c.productName,
      requiredQty,
      availableQty,
      shortageQty,
      estimatedCostLkr: fromMinorUnits(lineCostMinor),
    };
  });
  return {
    lines,
    hasShortage,
    totalMaterialCostLkr: fromMinorUnits(totalCostMinor),
  };
}

export function computeProductionCostAndYield(order: {
  plannedQty: number;
  goodOutputQty: number;
  scrapQty: number;
  materialCostLkr: number;
  labourCostLkr: number;
  overheadCostLkr: number;
}): {
  totalManufacturingCostLkr: number;
  unitManufacturingCostLkr: number;
  yieldPercent: number;
  scrapPercent: number;
} {
  const totalMinor =
    toMinorUnits(Math.max(0, order.materialCostLkr)) +
    toMinorUnits(Math.max(0, order.labourCostLkr)) +
    toMinorUnits(Math.max(0, order.overheadCostLkr));
  const good = Math.max(0, order.goodOutputQty);
  const planned = Math.max(0, order.plannedQty);
  const scrap = Math.max(0, order.scrapQty);
  const unitMinor = good > 0 ? Math.round(totalMinor / good) : 0;
  const yieldPercent = planned > 0 ? Math.round((good / planned) * 1000) / 10 : 0;
  const scrapPercent = planned > 0 ? Math.round((scrap / planned) * 1000) / 10 : 0;

  return {
    totalManufacturingCostLkr: fromMinorUnits(totalMinor),
    unitManufacturingCostLkr: fromMinorUnits(unitMinor),
    yieldPercent,
    scrapPercent,
  };
}
