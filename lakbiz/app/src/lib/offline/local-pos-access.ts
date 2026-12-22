import type { SectorId } from "@/lib/types";
import type { SubscriptionState } from "@/lib/subscription/types";
import { resolveSubscriptionStatus } from "@/lib/subscription/can";

export const OFFLINE_CASH_POS_SECTORS: ReadonlySet<SectorId> = new Set<SectorId>([
  "grocery",
  "spare_parts",
  "electricals",
  "ac_hvac",
]);

/** Pro offline walk-in cash POS for simple-inventory sectors (tracked batch/IMEI/variant items stay online-only). */
export function canUseLocalGroceryPos(subscription: SubscriptionState, sector: SectorId, now = Date.now()): boolean {
  const status = resolveSubscriptionStatus(subscription, now);
  return OFFLINE_CASH_POS_SECTORS.has(sector) && subscription.planId === "pro" && (status === "active" || status === "trialing");
}

export const canUseLocalOfflinePos = canUseLocalGroceryPos;