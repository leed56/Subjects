import { fromMinorUnits, toMinorUnits } from "@/lib/format";
import { normalizeBarcode } from "@/lib/barcode";
import { productSellingUnit } from "@/lib/product-units";
import type { Product } from "@/lib/types";

export type StocktakeStatus = "draft" | "recount_requested" | "approved" | "cancelled";
export type StocktakeScope = "all" | "category" | "selected";

export interface StocktakeLine {
  productId: string;
  productName: string;
  sku?: string;
  barcode?: string;
  unit: string;
  /** Product stockQty snapshot when the count started (or was last re-baselined). */
  baselineQty: number;
  /** Physical sellable quantity counted. Null means not counted yet. */
  countedQty: number | null;
  /** Physical damaged/unsellable quantity found during count. */
  damagedQty: number;
  unitCost: number;
  unitPrice: number;
  recountRequested?: boolean;
  recountNote?: string;
  countedAt?: string;
}

export interface StocktakeAdjustmentRecord {
  productId: string;
  productName: string;
  action: "stock_in" | "stock_out" | "write_off";
  qty: number;
  note: string;
}

export interface StocktakeSession {
  id: string;
  sessionNo: string;
  orgId: string;
  title: string;
  locationName: string;
  scope: StocktakeScope;
  categoryFilter: string;
  status: StocktakeStatus;
  createdAt: string;
  updatedAt: string;
  approvedAt?: string;
  approvedBy?: string;
  lines: StocktakeLine[];
  appliedAdjustments?: StocktakeAdjustmentRecord[];
}

export interface StocktakeLineMetrics {
  baselineQty: number;
  liveQty: number;
  movementDuringCount: number;
  movedDuringCount: boolean;
  counted: boolean;
  countedQty: number;
  damagedQty: number;
  /** Net sellable variance relative to baseline (countedQty - baselineQty). */
  varianceQty: number;
  /** Positive excess units found above baseline. */
  excessQty: number;
  /** Positive unexplained missing units (excluding explicitly recorded damaged units). */
  missingQty: number;
  /** Cost value of net variance (negative for shrinkage/damage, positive for excess). */
  varianceCostValue: number;
  /** Retail value of net variance. */
  varianceRetailValue: number;
}

export interface StocktakeSummary {
  totalLines: number;
  countedLines: number;
  uncountedLines: number;
  movedDuringCountLines: number;
  recountLines: number;
  totalMissingQty: number;
  totalExcessQty: number;
  totalDamagedQty: number;
  netVarianceQty: number;
  totalVarianceCostValue: number;
  totalVarianceRetailValue: number;
}

function roundQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1000) / 1000;
}

export function createStocktakeSessionNo(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const suffix = String(Math.floor(100 + Math.random() * 900));
  return `STK-${y}${m}${d}-${suffix}`;
}

export function buildStocktakeLinesFromProducts(products: Product[]): StocktakeLine[] {
  return products.map((p) => ({
    productId: p.id,
    productName: p.name,
    sku: p.sku || undefined,
    barcode: normalizeBarcode(p.customFields.barcode) || undefined,
    unit: productSellingUnit(p),
    baselineQty: roundQty(p.stockQty),
    countedQty: null,
    damagedQty: 0,
    unitCost: p.buyPrice,
    unitPrice: p.sellPrice,
  }));
}

export function computeStocktakeLineMetrics(
  line: StocktakeLine,
  currentLiveQty?: number,
): StocktakeLineMetrics {
  const baselineQty = roundQty(line.baselineQty);
  const liveQty = roundQty(currentLiveQty ?? baselineQty);
  const movementDuringCount = roundQty(liveQty - baselineQty);
  const movedDuringCount = Math.abs(movementDuringCount) > 0.0005;
  const damagedQty = Math.max(0, roundQty(line.damagedQty || 0));

  if (line.countedQty === null || !Number.isFinite(line.countedQty)) {
    return {
      baselineQty,
      liveQty,
      movementDuringCount,
      movedDuringCount,
      counted: false,
      countedQty: 0,
      damagedQty,
      varianceQty: 0,
      excessQty: 0,
      missingQty: 0,
      varianceCostValue: 0,
      varianceRetailValue: 0,
    };
  }

  const countedQty = Math.max(0, roundQty(line.countedQty));
  const varianceQty = roundQty(countedQty - baselineQty);
  const excessQty = varianceQty > 0 ? varianceQty : 0;
  const totalShortfall = varianceQty < 0 ? roundQty(-varianceQty) : 0;
  // Damaged units account for part (or all) of a shortfall; remaining shortfall is missing.
  const missingQty = roundQty(Math.max(0, totalShortfall - damagedQty));
  // If damaged units were found even when sellable count matched baseline, they still represent shrinkage.
  const financialDeltaQty =
    varianceQty < 0 ? varianceQty : roundQty(excessQty - damagedQty);

  const varianceCostValue = fromMinorUnits(toMinorUnits(financialDeltaQty * line.unitCost));
  const varianceRetailValue = fromMinorUnits(toMinorUnits(financialDeltaQty * line.unitPrice));

  return {
    baselineQty,
    liveQty,
    movementDuringCount,
    movedDuringCount,
    counted: true,
    countedQty,
    damagedQty,
    varianceQty,
    excessQty,
    missingQty,
    varianceCostValue,
    varianceRetailValue,
  };
}

export function computeStocktakeSummary(
  lines: StocktakeLine[],
  liveStockByProductId: Record<string, number>,
): StocktakeSummary {
  let countedLines = 0;
  let movedDuringCountLines = 0;
  let recountLines = 0;
  let totalMissingQty = 0;
  let totalExcessQty = 0;
  let totalDamagedQty = 0;
  let netVarianceQty = 0;
  let costCents = 0;
  let retailCents = 0;

  for (const line of lines) {
    const m = computeStocktakeLineMetrics(line, liveStockByProductId[line.productId]);
    if (m.movedDuringCount) movedDuringCountLines += 1;
    if (line.recountRequested) recountLines += 1;
    if (!m.counted) continue;
    countedLines += 1;
    totalMissingQty = roundQty(totalMissingQty + m.missingQty);
    totalExcessQty = roundQty(totalExcessQty + m.excessQty);
    totalDamagedQty = roundQty(totalDamagedQty + m.damagedQty);
    netVarianceQty = roundQty(netVarianceQty + m.varianceQty);
    costCents += toMinorUnits(m.varianceCostValue);
    retailCents += toMinorUnits(m.varianceRetailValue);
  }

  return {
    totalLines: lines.length,
    countedLines,
    uncountedLines: lines.length - countedLines,
    movedDuringCountLines,
    recountLines,
    totalMissingQty,
    totalExcessQty,
    totalDamagedQty,
    netVarianceQty,
    totalVarianceCostValue: fromMinorUnits(costCents),
    totalVarianceRetailValue: fromMinorUnits(retailCents),
  };
}

/**
 * Generates safe, delta-based stock adjustment commands for approved stocktakes.
 * Never blindly overwrites live stock quantities so sales occurring during the
 * count are preserved; clamps outbound deltas to current live stock so stock
 * cannot drop below zero.
 */
export function planStocktakeAdjustments(
  sessionNo: string,
  lines: StocktakeLine[],
  liveStockByProductId: Record<string, number>,
): StocktakeAdjustmentRecord[] {
  const plan: StocktakeAdjustmentRecord[] = [];
  for (const line of lines) {
    const m = computeStocktakeLineMetrics(line, liveStockByProductId[line.productId]);
    if (!m.counted) continue;

    let availableLive = Math.max(0, m.liveQty);

    if (m.excessQty > 0) {
      plan.push({
        productId: line.productId,
        productName: line.productName,
        action: "stock_in",
        qty: m.excessQty,
        note: `Stocktake ${sessionNo}: excess +${m.excessQty} ${line.unit}`,
      });
      availableLive = roundQty(availableLive + m.excessQty);
    }

    if (m.damagedQty > 0) {
      const safeDamaged = roundQty(Math.min(availableLive, m.damagedQty));
      if (safeDamaged > 0) {
        plan.push({
          productId: line.productId,
          productName: line.productName,
          action: "write_off",
          qty: safeDamaged,
          note: `Stocktake ${sessionNo}: damaged -${safeDamaged} ${line.unit}`,
        });
        availableLive = roundQty(availableLive - safeDamaged);
      }
    }

    if (m.missingQty > 0) {
      const safeMissing = roundQty(Math.min(availableLive, m.missingQty));
      if (safeMissing > 0) {
        plan.push({
          productId: line.productId,
          productName: line.productName,
          action: "stock_out",
          qty: safeMissing,
          note: `Stocktake ${sessionNo}: missing -${safeMissing} ${line.unit}`,
        });
      }
    }
  }
  return plan;
}

function csvCell(value: string | number): string {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportStocktakeCsv(
  session: StocktakeSession,
  liveStockByProductId: Record<string, number>,
  includeCostValues: boolean,
): string {
  const headers = [
    "Session",
    "Location",
    "Status",
    "Product",
    "SKU",
    "Barcode",
    "Unit",
    "Expected Qty",
    "Counted Qty",
    "Damaged Qty",
    "Missing Qty",
    "Excess Qty",
    "Variance Qty",
    ...(includeCostValues ? ["Variance Cost (LKR)"] : []),
    "Variance Retail (LKR)",
  ];
  const rows = [headers.map(csvCell).join(",")];
  for (const line of session.lines) {
    const m = computeStocktakeLineMetrics(line, liveStockByProductId[line.productId]);
    const cells: Array<string | number> = [
      session.sessionNo,
      session.locationName,
      session.status,
      line.productName,
      line.sku ?? "",
      line.barcode ?? "",
      line.unit,
      m.baselineQty,
      m.counted ? m.countedQty : "",
      m.damagedQty,
      m.missingQty,
      m.excessQty,
      m.counted ? m.varianceQty : "",
      ...(includeCostValues ? [m.varianceCostValue.toFixed(2)] : []),
      m.varianceRetailValue.toFixed(2),
    ];
    rows.push(cells.map(csvCell).join(","));
  }
  return rows.join("\r\n");
}

function storageKey(orgId: string): string {
  return `lakbiz-stocktake-sessions:${orgId || "default"}`;
}

export function readStocktakeSessions(orgId: string): StocktakeSession[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(storageKey(orgId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StocktakeSession[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeStocktakeSessions(orgId: string, sessions: StocktakeSession[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(orgId), JSON.stringify(sessions.slice(0, 40)));
  } catch {
    // ignore storage quota errors
  }
}
