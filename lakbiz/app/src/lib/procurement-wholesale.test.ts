import { describe, expect, it } from "vitest";
import {
  applyGrnReceipt,
  calculateProcurementTotals,
  convertPacksToUnits,
  resolveWholesalePrice,
  type ProcurementOrder,
  type WholesalePriceTier,
} from "./procurement-wholesale";

describe("Procurement Lifecycle (PR -> PO -> GRN -> Invoice)", () => {
  it("receives partial GRNs idempotently, rejects duplicate GRN IDs, and tracks supplier balance", () => {
    const po: ProcurementOrder = {
      id: "po-1",
      docNo: "PO-0001",
      supplierId: "sup-1",
      supplierName: "Ceylon Distributors",
      status: "po_issued",
      lines: [
        { productId: "p1", productName: "Sugar 1kg", requestedQty: 100, receivedQty: 0, returnedQty: 0, unitCostLkr: 210 },
      ],
      paidAmountLkr: 5000,
      createdAt: "2026-12-29T00:00:00Z",
      postedGrnIds: [],
    };

    const first = applyGrnReceipt(po, "GRN-01", { p1: 60 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.stockDeltas).toEqual([{ productId: "p1", qty: 60 }]);
    expect(first.updated.status).toBe("partially_received");

    // Duplicate GRN ID is rejected to prevent double stock credit
    const dup = applyGrnReceipt(first.updated, "GRN-01", { p1: 40 });
    expect(dup.ok).toBe(false);

    // Second GRN completes the order
    const second = applyGrnReceipt(first.updated, "GRN-02", { p1: 40 });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.updated.status).toBe("received");

    const totals = calculateProcurementTotals(second.updated);
    expect(totals.orderedTotalLkr).toBe(21000);
    expect(totals.receivedTotalLkr).toBe(21000);
    expect(totals.outstandingSupplierBalanceLkr).toBe(16000);
  });
});

describe("General Wholesale Pricing & Pack Conversions", () => {
  it("applies customer-specific overrides before general quantity tiers and converts cartons", () => {
    const tiers: WholesalePriceTier[] = [
      { id: "t1", productId: "p1", productName: "Biscuit Pack", minQty: 12, unitPriceLkr: 140, packLabel: "Box (12)", unitsPerPack: 12, creditTermsDays: 14 },
      { id: "t2", productId: "p1", productName: "Biscuit Pack", minQty: 48, unitPriceLkr: 130, packLabel: "Carton (48)", unitsPerPack: 48, creditTermsDays: 30 },
      { id: "t3", productId: "p1", productName: "Biscuit Pack", customerId: "vip-1", minQty: 12, unitPriceLkr: 125, packLabel: "VIP Box", unitsPerPack: 12, creditTermsDays: 30 },
    ];

    // Regular buyer buying 2 cartons (96 pcs) gets Carton tier (130)
    const units = convertPacksToUnits(2, 48);
    expect(units).toBe(96);
    const general = resolveWholesalePrice({ productId: "p1", retailPriceLkr: 160, qty: units, tiers });
    expect(general.unitPriceLkr).toBe(130);
    expect(general.savingsLkr).toBe(2880);

    // VIP buyer buying 12 pcs gets customer-specific override (125)
    const vip = resolveWholesalePrice({ productId: "p1", retailPriceLkr: 160, qty: 12, customerId: "vip-1", tiers });
    expect(vip.unitPriceLkr).toBe(125);
    expect(vip.appliedTier?.id).toBe("t3");
  });
});
