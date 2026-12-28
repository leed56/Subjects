"use client";

import { fetchUserOrg } from "@/lib/supabase/auth-actions";
import { createBrowserClient } from "@/lib/supabase/client";
import { fetchAllPages } from "@/lib/supabase/pagination";
import { groceryProductLabel } from "@/lib/grocery-localization";
import { canAccessShopRoute } from "@/lib/org-role/permissions";
import { computeOfflineLicenseExpiry, getConfiguredOfflineLicenseHours } from "@/lib/offline/workspace-db";
import { resolveSubscriptionStatus } from "@/lib/subscription/can";
import { OFFLINE_CASH_POS_SECTORS } from "@/lib/offline/local-pos-access";
import { readSnapshotRevision, saveSnapshot, type PosSnapshot } from "../../../public/pos-offline-db.js";

export const POS_CHANGED = "lakbiz-local-pos-changed";

export function notifyLocalPosChanged() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(POS_CHANGED));
  try { localStorage.setItem(POS_CHANGED, String(Date.now()) + Math.random()); } catch {}
}

/** A fresh server membership and subscription check is required before granting offline access. */
export async function verifyLocalPosAccess(userId: string, orgId: string) {
  const verified = await fetchUserOrg();
  const sub = verified?.subscription;
  if (!verified?.user || verified.user.id !== userId || verified.org?.id !== orgId ||
      !OFFLINE_CASH_POS_SECTORS.has(verified.org.sector) || !verified.role ||
      !canAccessShopRoute(verified.role, "/sales") || !sub || sub.planId !== "pro" ||
      (sub.status !== "active" && sub.status !== "trialing")) return null;
  const status = resolveSubscriptionStatus({
    status: sub.status, trialEndsAt: sub.trialEndsAt, currentPeriodEnd: sub.currentPeriodEnd,
  });
  if (status !== "active" && status !== "trialing") return null;
  const expiresAt = computeOfflineLicenseExpiry({ status, trialEndsAt: sub.trialEndsAt, currentPeriodEnd: sub.currentPeriodEnd }, getConfiguredOfflineLicenseHours(orgId));
  if (!expiresAt) return null;
  return {
    shopName: verified.org.name,
    shopPhone: verified.org.phone,
    expiresAt,
  };
}

type ProfileRow = { product_id: string; tracking_mode: string };

type ProductRow = {
  id: string; name: string; sku: string | null; category: string | null; unit: string | null;
  sell_price: number | string; stock_qty: number | string; active: boolean;
  custom_fields: Record<string, unknown> | null;
};

export async function refreshLocalPosSnapshot(userId: string, orgId: string) {
  const revision = await readSnapshotRevision();
  const access = await verifyLocalPosAccess(userId, orgId);
  const client = createBrowserClient();
  if (!access || !client) return false;
  const { data: orgMeta } = await client
    .from("organizations")
    .select("address, phone")
    .eq("id", orgId)
    .maybeSingle();
  const rows = await fetchAllPages<ProductRow>((from, to) => client.from("products")
    .select("id,name,sku,category,unit,sell_price,stock_qty,active,custom_fields")
    .eq("organization_id", orgId).eq("active", true).order("id").range(from, to));
  if (rows.error || !rows.data) throw new Error(rows.error?.message || "Catalogue could not be saved.");
  const profiles = await fetchAllPages<ProfileRow>((from, to) => client.from("product_inventory_profiles")
    .select("product_id,tracking_mode").eq("organization_id", orgId).order("product_id").range(from, to));
  if (profiles.error || !profiles.data) throw new Error(profiles.error?.message || "Inventory profiles could not be checked.");
  const tracked = new Set(profiles.data.filter(profile => profile.tracking_mode !== "simple").map(profile => profile.product_id));
  const snapshot: PosSnapshot = {
    userId, orgId, ...access,
    shopAddress: typeof orgMeta?.address === "string" && orgMeta.address.trim() ? orgMeta.address.trim() : undefined,
    shopPhone: (typeof orgMeta?.phone === "string" && orgMeta.phone.trim() ? orgMeta.phone.trim() : access.shopPhone) || undefined,
    products: rows.data.filter(row => !tracked.has(row.id) && Number.isFinite(Number(row.sell_price)) && Number(row.sell_price) > 0 &&
      Number.isFinite(Number(row.stock_qty)) && Number(row.stock_qty) >= 0).map(row => {
      const label = { name: row.name, sku: row.sku, category: row.category, customFields: row.custom_fields ?? {} };
      const rawMrp = Number(row.custom_fields?.mrp ?? row.custom_fields?.retailPrice ?? 0);
      return {
        id: row.id, name: row.name, nameSi: groceryProductLabel(label, "si"),
        nameTa: groceryProductLabel(label, "ta"), sku: row.sku ?? undefined,
        barcode: typeof row.custom_fields?.barcode === "string" ? row.custom_fields.barcode : undefined,
        category: row.category ?? undefined,
        unit: row.unit ?? undefined,
        mrp: Number.isFinite(rawMrp) && rawMrp > Number(row.sell_price) ? rawMrp : undefined,
        sellPrice: Number(row.sell_price), stockQty: Number(row.stock_qty),
      };
    }),
  };
  // Reject a response fetched before a local sale, acknowledgement or lock.
  const saved = await saveSnapshot(snapshot, revision);
  if (saved) notifyLocalPosChanged();
  return saved;
}
