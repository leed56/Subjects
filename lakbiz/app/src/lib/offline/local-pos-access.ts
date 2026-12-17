import type { SectorId } from "@/lib/types";
import type { SubscriptionState } from "@/lib/subscription/types";
import { resolveSubscriptionStatus } from "@/lib/subscription/can";

/** Grocery POS offline access is a Pro-only capability. Other modules keep their own rules. */
export function canUseLocalGroceryPos(subscription: SubscriptionState, sector: SectorId, now = Date.now()): boolean {
  const status = resolveSubscriptionStatus(subscription, now);
  return sector === "grocery" && subscription.planId === "pro" && (status === "active" || status === "trialing");
}