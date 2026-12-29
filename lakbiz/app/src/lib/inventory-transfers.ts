export type InventoryLocationKind = "store" | "warehouse" | "branch";

export type InventoryTransferStatus =
  | "draft"
  | "dispatched"
  | "in_transit"
  | "received"
  | "cancelled";

export interface InventoryLocation {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  kind: InventoryLocationKind | string;
  address?: string | null;
  isDefault: boolean;
  active: boolean;
  createdAt: string;
}

export interface InventoryLocationBalance {
  id: string;
  organizationId: string;
  locationId: string;
  productId: string;
  variantId?: string | null;
  lotId?: string | null;
  qtyOnHand: number;
  qtyReserved: number;
}

export interface InventoryTransferLine {
  id: string;
  transferId: string;
  productId: string;
  variantId?: string | null;
  lotId?: string | null;
  unitId?: string | null;
  qty: number;
  dispatchedQty: number;
  receivedQty: number;
}

export interface InventoryTransfer {
  id: string;
  organizationId: string;
  transferNo: string;
  fromLocationId: string;
  toLocationId: string;
  status: InventoryTransferStatus;
  note?: string | null;
  dispatchedAt?: string | null;
  receivedAt?: string | null;
  createdAt: string;
  lines: InventoryTransferLine[];
}

export interface InventoryReconciliationRow {
  productId: string;
  identityKind: string;
  sourceQty: number;
  locatedQty: number;
  transitQty: number;
  difference: number;
}

export interface TransferDraftLineInput {
  productId: string;
  qty: number;
  variantId?: string;
  lotId?: string;
  unitId?: string;
}

export function availableLocationQty(balance: Pick<InventoryLocationBalance, "qtyOnHand" | "qtyReserved">): number {
  const onHand = Number.isFinite(balance.qtyOnHand) ? balance.qtyOnHand : 0;
  const reserved = Number.isFinite(balance.qtyReserved) ? balance.qtyReserved : 0;
  return Math.max(0, Math.round((onHand - reserved) * 1000) / 1000);
}

export function nextTransferActions(
  status: InventoryTransferStatus,
): Array<"dispatch" | "in_transit" | "receive" | "cancel"> {
  switch (status) {
    case "draft":
      return ["dispatch", "cancel"];
    case "dispatched":
      return ["in_transit"];
    case "in_transit":
      return ["receive"];
    case "received":
    case "cancelled":
      return [];
  }
}

export function validateTransferDraft(input: {
  fromLocationId: string;
  toLocationId: string;
  lines: TransferDraftLineInput[];
  availableByProductId?: Record<string, number>;
}): string | null {
  if (!input.fromLocationId || !input.toLocationId) {
    return "Select both a source location and a destination location.";
  }
  if (input.fromLocationId === input.toLocationId) {
    return "Source and destination locations must be different.";
  }
  if (input.lines.length === 0) {
    return "Add at least one product line to transfer.";
  }
  const seen = new Set<string>();
  for (const line of input.lines) {
    if (!line.productId) return "Every transfer line must select a product.";
    const key = `${line.productId}:${line.variantId ?? ""}:${line.lotId ?? ""}:${line.unitId ?? ""}`;
    if (seen.has(key)) return "Duplicate product line in transfer draft.";
    seen.add(key);
    if (!Number.isFinite(line.qty) || line.qty <= 0) {
      return "Transfer quantity must be greater than zero.";
    }
    if (input.availableByProductId && line.productId in input.availableByProductId) {
      const avail = input.availableByProductId[line.productId];
      if (line.qty > avail + 0.0005) {
        return `Transfer quantity (${line.qty}) exceeds available stock (${avail}) at the source location.`;
      }
    }
  }
  return null;
}

export function isCustodyBalanced(row: Pick<InventoryReconciliationRow, "difference">): boolean {
  return Math.abs(row.difference) <= 0.0005;
}
