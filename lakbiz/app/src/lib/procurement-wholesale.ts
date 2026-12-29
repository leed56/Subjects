import { fromMinorUnits, toMinorUnits } from "@/lib/format";

// ---------------------------------------------------------------------------
// 1. UNIFIED PROCUREMENT LIFECYCLE (PR -> PO -> GRN -> INVOICE -> RETURN)
// ---------------------------------------------------------------------------

export type ProcurementStatus =
  | "pr_draft"
  | "pr_approved"
  | "po_issued"
  | "partially_received"
  | "received"
  | "invoiced"
  | "returned"
  | "cancelled";

export type ProcurementLine = {
  productId: string;
  productName: string;
  requestedQty: number;
  receivedQty: number;
  returnedQty: number;
  unitCostLkr: number;
};

export type ProcurementOrder = {
  id: string;
  docNo: string;
  supplierId: string;
  supplierName: string;
  status: ProcurementStatus;
  lines: ProcurementLine[];
  supplierInvoiceNo?: string;
  paidAmountLkr: number;
  createdAt: string;
  approvedBy?: string;
  /** Idempotency guard: tracks GRN receipt IDs already posted to inventory. */
  postedGrnIds: string[];
};

export function calculateProcurementTotals(order: ProcurementOrder): {
  orderedTotalLkr: number;
  receivedTotalLkr: number;
  returnedTotalLkr: number;
  netPayableLkr: number;
  outstandingSupplierBalanceLkr: number;
} {
  let orderedMinor = 0;
  let receivedMinor = 0;
  let returnedMinor = 0;
  for (const l of order.lines) {
    const unitMinor = toMinorUnits(Math.max(0, l.unitCostLkr));
    orderedMinor += Math.round(Math.max(0, l.requestedQty) * unitMinor);
    receivedMinor += Math.round(Math.max(0, l.receivedQty) * unitMinor);
    returnedMinor += Math.round(Math.max(0, l.returnedQty) * unitMinor);
  }
  const netPayableMinor = Math.max(0, receivedMinor - returnedMinor);
  const paidMinor = toMinorUnits(Math.max(0, order.paidAmountLkr));
  const outstandingMinor = Math.max(0, netPayableMinor - paidMinor);

  return {
    orderedTotalLkr: fromMinorUnits(orderedMinor),
    receivedTotalLkr: fromMinorUnits(receivedMinor),
    returnedTotalLkr: fromMinorUnits(returnedMinor),
    netPayableLkr: fromMinorUnits(netPayableMinor),
    outstandingSupplierBalanceLkr: fromMinorUnits(outstandingMinor),
  };
}

/**
 * Applies a Goods Received Note (GRN) idempotently.
 * Rejects duplicate grnId so inventory is never credited twice for the same delivery.
 */
export function applyGrnReceipt(
  order: ProcurementOrder,
  grnId: string,
  receivedByProductId: Record<string, number>,
): { ok: true; updated: ProcurementOrder; stockDeltas: Array<{ productId: string; qty: number }> } | { ok: false; error: string } {
  if (order.postedGrnIds.includes(grnId)) {
    return { ok: false, error: `GRN ${grnId} has already been posted to inventory.` };
  }
  if (order.status === "cancelled" || order.status === "pr_draft") {
    return { ok: false, error: "Order must be approved and issued before receiving goods." };
  }

  const stockDeltas: Array<{ productId: string; qty: number }> = [];
  const nextLines = order.lines.map((line) => {
    const incoming = Math.max(0, Number(receivedByProductId[line.productId] ?? 0));
    const remaining = Math.max(0, line.requestedQty - line.receivedQty);
    const accepted = Math.min(incoming, remaining);
    if (accepted > 0) {
      stockDeltas.push({ productId: line.productId, qty: accepted });
    }
    return { ...line, receivedQty: line.receivedQty + accepted };
  });

  if (stockDeltas.length === 0) {
    return { ok: false, error: "No positive receivable quantities entered." };
  }

  const allReceived = nextLines.every((l) => l.receivedQty >= l.requestedQty);
  return {
    ok: true,
    stockDeltas,
    updated: {
      ...order,
      lines: nextLines,
      status: allReceived ? "received" : "partially_received",
      postedGrnIds: [...order.postedGrnIds, grnId],
    },
  };
}

// ---------------------------------------------------------------------------
// 2. GENERAL WHOLESALE MANAGEMENT (PRICE TIERS, MOQ, PACK CONVERSIONS)
// ---------------------------------------------------------------------------

export type WholesalePriceTier = {
  id: string;
  productId: string;
  productName: string;
  /** Optional customer-specific override (null/empty = applies to all wholesale buyers). */
  customerId?: string;
  customerName?: string;
  minQty: number;
  unitPriceLkr: number;
  packLabel: string; // e.g., "Carton (24 pcs)" or "Box (12 pcs)"
  unitsPerPack: number;
  creditTermsDays: number;
  salesRepName?: string;
};

export function resolveWholesalePrice(args: {
  productId: string;
  retailPriceLkr: number;
  qty: number;
  customerId?: string;
  tiers: WholesalePriceTier[];
}): {
  unitPriceLkr: number;
  lineTotalLkr: number;
  appliedTier: WholesalePriceTier | null;
  savingsLkr: number;
} {
  const safeQty = Math.max(0, args.qty);
  const matching = args.tiers
    .filter((t) => {
      if (t.productId !== args.productId) return false;
      if (safeQty < t.minQty) return false;
      if (t.customerId && t.customerId !== args.customerId) return false;
      return true;
    })
    .sort((a, b) => {
      // Customer-specific tiers take priority over general tiers, then highest minQty
      const aSpec = a.customerId ? 1 : 0;
      const bSpec = b.customerId ? 1 : 0;
      if (aSpec !== bSpec) return bSpec - aSpec;
      return b.minQty - a.minQty;
    });

  const best = matching[0] ?? null;
  const effectiveUnit = best ? best.unitPriceLkr : args.retailPriceLkr;
  const lineMinor = Math.round(safeQty * toMinorUnits(effectiveUnit));
  const retailMinor = Math.round(safeQty * toMinorUnits(args.retailPriceLkr));
  const savingsMinor = Math.max(0, retailMinor - lineMinor);

  return {
    unitPriceLkr: fromMinorUnits(toMinorUnits(effectiveUnit)),
    lineTotalLkr: fromMinorUnits(lineMinor),
    appliedTier: best,
    savingsLkr: fromMinorUnits(savingsMinor),
  };
}

export function convertPacksToUnits(packCount: number, unitsPerPack: number): number {
  return Math.max(0, Math.round(packCount * Math.max(1, unitsPerPack) * 1000) / 1000);
}
