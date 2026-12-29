"use client";

import { createBrowserClient } from "@/lib/supabase/client";

export type ShipmentCurrency = "LKR" | "USD" | "EUR" | "GBP" | "INR" | "AED" | "CNY";
export type ShipmentAllocationBasis = "value" | "quantity";
export type ShipmentStatus = "draft" | "in_transit" | "landed" | "received" | "cancelled" | "closed_short";

export interface PurchaseShipmentSummary {
  id: string;
  purchaseOrderId: string;
  reference: string;
  status: ShipmentStatus;
  version: number;
  currency: ShipmentCurrency;
  exchangeRate: number;
  allocationBasis: ShipmentAllocationBasis;
  chargesMinor: number;
  recoverableVatMinor: number;
  note: string;
  createdAt: string;
}

export interface PurchaseShipmentLineRow {
  shipmentId: string;
  lineId: string;
  productId: string;
  productName: string;
  qty: number;
  receivedQty: number;
  foreignUnitMinor: number;
  goodsMinor: number;
  allocatedMinor: number;
}

export async function fetchPurchaseShipments(
  organizationId: string,
): Promise<{ data: PurchaseShipmentSummary[]; lines: PurchaseShipmentLineRow[]; error: string | null }> {
  const supabase = createBrowserClient();
  if (!supabase) return { data: [], lines: [], error: "Supabase not configured" };

  const [shipRes, linesRes] = await Promise.all([
    supabase
      .from("purchase_shipments")
      .select(
        "id, purchase_order_id, reference, status, version, currency, exchange_rate, allocation_basis, charges_minor, recoverable_vat_minor, note, created_at",
      )
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("purchase_shipment_lines")
      .select(
        "shipment_id, line_id, product_id, product_name, qty, received_qty, foreign_unit_minor, goods_minor, allocated_minor",
      )
      .eq("organization_id", organizationId),
  ]);

  if (shipRes.error) return { data: [], lines: [], error: shipRes.error.message };
  if (linesRes.error) return { data: [], lines: [], error: linesRes.error.message };

  return {
    data: (shipRes.data ?? []).map((row) => ({
      id: String(row.id),
      purchaseOrderId: String(row.purchase_order_id),
      reference: String(row.reference),
      status: String(row.status) as ShipmentStatus,
      version: Number(row.version ?? 1),
      currency: String(row.currency) as ShipmentCurrency,
      exchangeRate: Number(row.exchange_rate ?? 1),
      allocationBasis: String(row.allocation_basis) as ShipmentAllocationBasis,
      chargesMinor: Number(row.charges_minor ?? 0),
      recoverableVatMinor: Number(row.recoverable_vat_minor ?? 0),
      note: String(row.note ?? ""),
      createdAt: String(row.created_at),
    })),
    lines: (linesRes.data ?? []).map((row) => ({
      shipmentId: String(row.shipment_id),
      lineId: String(row.line_id),
      productId: String(row.product_id),
      productName: String(row.product_name),
      qty: Number(row.qty ?? 0),
      receivedQty: Number(row.received_qty ?? 0),
      foreignUnitMinor: Number(row.foreign_unit_minor ?? 0),
      goodsMinor: Number(row.goods_minor ?? 0),
      allocatedMinor: Number(row.allocated_minor ?? 0),
    })),
    error: null,
  };
}

export async function runPurchaseShipmentCommandRpc(
  organizationId: string,
  input: {
    commandId: string;
    shipmentId: string;
    expectedVersion: number;
    action: "save" | "dispatch" | "land" | "receive" | "cancel" | "close_short";
    payload: Record<string, unknown>;
  },
): Promise<{ ok: boolean; error?: string }> {
  const supabase = createBrowserClient();
  if (!supabase) return { ok: false, error: "Supabase not configured" };
  const { error } = await supabase.rpc("purchase_shipment_command", {
    p_organization_id: organizationId,
    p_command_id: input.commandId,
    p_shipment_id: input.shipmentId,
    p_expected_version: input.expectedVersion,
    p_action: input.action,
    p_input: input.payload,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
