"use client";

import { createBrowserClient } from "@/lib/supabase/client";
import type {
  InventoryLocation,
  InventoryLocationBalance,
  InventoryLocationKind,
  InventoryReconciliationRow,
  InventoryTransfer,
  InventoryTransferLine,
  InventoryTransferStatus,
  TransferDraftLineInput,
} from "@/lib/inventory-transfers";

export async function fetchInventoryLocations(
  organizationId: string,
): Promise<{ data: InventoryLocation[]; error: string | null }> {
  const supabase = createBrowserClient();
  if (!supabase) return { data: [], error: "Supabase not configured" };
  const { data, error } = await supabase
    .from("inventory_locations")
    .select("id, organization_id, code, name, kind, address, is_default, active, created_at")
    .eq("organization_id", organizationId)
    .order("is_default", { ascending: false })
    .order("name", { ascending: true });
  if (error) return { data: [], error: error.message };
  return {
    data: (data ?? []).map((row) => ({
      id: String(row.id),
      organizationId: String(row.organization_id),
      code: String(row.code),
      name: String(row.name),
      kind: String(row.kind),
      address: row.address ? String(row.address) : null,
      isDefault: Boolean(row.is_default),
      active: Boolean(row.active),
      createdAt: String(row.created_at),
    })),
    error: null,
  };
}

export async function createInventoryLocation(
  organizationId: string,
  input: { code: string; name: string; kind: InventoryLocationKind; address?: string },
): Promise<{ ok: boolean; error?: string }> {
  const supabase = createBrowserClient();
  if (!supabase) return { ok: false, error: "Supabase not configured" };
  const { error } = await supabase.from("inventory_locations").insert({
    organization_id: organizationId,
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    kind: input.kind,
    address: input.address?.trim() || null,
    is_default: false,
    active: true,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function fetchInventoryLocationBalances(
  organizationId: string,
): Promise<{ data: InventoryLocationBalance[]; error: string | null }> {
  const supabase = createBrowserClient();
  if (!supabase) return { data: [], error: "Supabase not configured" };
  const { data, error } = await supabase
    .from("inventory_location_balances")
    .select("id, organization_id, location_id, product_id, variant_id, lot_id, qty_on_hand, qty_reserved")
    .eq("organization_id", organizationId);
  if (error) return { data: [], error: error.message };
  return {
    data: (data ?? []).map((row) => ({
      id: String(row.id),
      organizationId: String(row.organization_id),
      locationId: String(row.location_id),
      productId: String(row.product_id),
      variantId: row.variant_id ? String(row.variant_id) : null,
      lotId: row.lot_id ? String(row.lot_id) : null,
      qtyOnHand: Number(row.qty_on_hand ?? 0),
      qtyReserved: Number(row.qty_reserved ?? 0),
    })),
    error: null,
  };
}

export async function fetchInventoryTransfers(
  organizationId: string,
): Promise<{ data: InventoryTransfer[]; error: string | null }> {
  const supabase = createBrowserClient();
  if (!supabase) return { data: [], error: "Supabase not configured" };
  const [transfersRes, linesRes] = await Promise.all([
    supabase
      .from("inventory_transfers")
      .select("id, organization_id, transfer_no, from_location_id, to_location_id, status, note, dispatched_at, received_at, created_at")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("inventory_transfer_lines")
      .select("id, transfer_id, product_id, variant_id, lot_id, unit_id, qty, dispatched_qty, received_qty")
      .eq("organization_id", organizationId),
  ]);
  if (transfersRes.error) return { data: [], error: transfersRes.error.message };
  if (linesRes.error) return { data: [], error: linesRes.error.message };

  const linesByTransfer = new Map<string, InventoryTransferLine[]>();
  for (const row of linesRes.data ?? []) {
    const tid = String(row.transfer_id);
    const list = linesByTransfer.get(tid) ?? [];
    list.push({
      id: String(row.id),
      transferId: tid,
      productId: String(row.product_id),
      variantId: row.variant_id ? String(row.variant_id) : null,
      lotId: row.lot_id ? String(row.lot_id) : null,
      unitId: row.unit_id ? String(row.unit_id) : null,
      qty: Number(row.qty ?? 0),
      dispatchedQty: Number(row.dispatched_qty ?? 0),
      receivedQty: Number(row.received_qty ?? 0),
    });
    linesByTransfer.set(tid, list);
  }

  return {
    data: (transfersRes.data ?? []).map((row) => ({
      id: String(row.id),
      organizationId: String(row.organization_id),
      transferNo: String(row.transfer_no),
      fromLocationId: String(row.from_location_id),
      toLocationId: String(row.to_location_id),
      status: String(row.status) as InventoryTransferStatus,
      note: row.note ? String(row.note) : null,
      dispatchedAt: row.dispatched_at ? String(row.dispatched_at) : null,
      receivedAt: row.received_at ? String(row.received_at) : null,
      createdAt: String(row.created_at),
      lines: linesByTransfer.get(String(row.id)) ?? [],
    })),
    error: null,
  };
}

export async function createInventoryTransferDraftRpc(
  organizationId: string,
  input: {
    transferId: string;
    fromLocationId: string;
    toLocationId: string;
    lines: TransferDraftLineInput[];
    note?: string;
  },
): Promise<{ ok: boolean; error?: string }> {
  const supabase = createBrowserClient();
  if (!supabase) return { ok: false, error: "Supabase not configured" };
  const { error } = await supabase.rpc("create_inventory_transfer_draft", {
    p_organization_id: organizationId,
    p_transfer_id: input.transferId,
    p_from_location_id: input.fromLocationId,
    p_to_location_id: input.toLocationId,
    p_lines: input.lines.map((l) => ({
      product_id: l.productId,
      qty: l.qty,
      ...(l.variantId ? { variant_id: l.variantId } : {}),
      ...(l.lotId ? { lot_id: l.lotId } : {}),
      ...(l.unitId ? { unit_id: l.unitId } : {}),
    })),
    p_note: input.note?.trim() || null,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function advanceInventoryTransferRpc(
  transferId: string,
  action: "dispatch" | "in_transit" | "receive" | "cancel",
): Promise<{ ok: boolean; error?: string }> {
  const supabase = createBrowserClient();
  if (!supabase) return { ok: false, error: "Supabase not configured" };
  const rpcName =
    action === "dispatch"
      ? "dispatch_inventory_transfer"
      : action === "in_transit"
        ? "mark_inventory_transfer_in_transit"
        : action === "receive"
          ? "receive_inventory_transfer"
          : "cancel_inventory_transfer";
  const { error } = await supabase.rpc(rpcName, { p_transfer_id: transferId });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function fetchInventoryLocationReconciliation(
  organizationId: string,
  productId?: string,
): Promise<{ data: InventoryReconciliationRow[]; error: string | null }> {
  const supabase = createBrowserClient();
  if (!supabase) return { data: [], error: "Supabase not configured" };
  const { data, error } = await supabase.rpc("get_inventory_location_reconciliation", {
    p_organization_id: organizationId,
    ...(productId ? { p_product_id: productId } : {}),
  });
  if (error) return { data: [], error: error.message };
  return {
    data: ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      productId: String(row.product_id),
      identityKind: String(row.identity_kind),
      sourceQty: Number(row.source_qty ?? 0),
      locatedQty: Number(row.located_qty ?? 0),
      transitQty: Number(row.transit_qty ?? 0),
      difference: Number(row.difference ?? 0),
    })),
    error: null,
  };
}
