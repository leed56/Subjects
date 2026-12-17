import { getPlan } from "./plans";
import { sectorAllowsFeature } from "@/lib/sector-features";
import type { SectorId } from "@/lib/types";
import type {
  AddonType,
  FeatureKey,
  PlanFeatures,
  SubscriptionState,
} from "./types";

function hasAddon(addons: AddonType[], addon: AddonType): boolean {
  if (addon === "ac_jobs" || addon === "vehicles") {
    return addons.includes(addon) || addons.includes("sector_pack");
  }
  return addons.includes(addon);
}

function effectiveFeatures(
  base: PlanFeatures,
  addons: AddonType[],
): PlanFeatures {
  return {
    ...base,
    ac_jobs: base.ac_jobs || hasAddon(addons, "ac_jobs"),
    vehicles: base.vehicles || hasAddon(addons, "vehicles"),
  };
}

const PLAN_MODULE_KEYS: (keyof PlanFeatures)[] = [
  "sales",
  "stock",
  "bills",
  "customers",
  "suppliers",
  "banking",
  "ac_jobs",
  "vehicles",
  "export",
  "offline",
  "bulk_messaging",
];

export function canAccess(
  subscription: SubscriptionState,
  feature: FeatureKey,
  sectorId?: SectorId | null,
): boolean {
  const { planId, addons } = subscription;
  const status = resolveSubscriptionStatus(subscription);

  if (
    sectorId &&
    feature !== "write" &&
    PLAN_MODULE_KEYS.includes(feature as keyof PlanFeatures) &&
    !sectorAllowsFeature(sectorId, feature as keyof PlanFeatures)
  ) {
    return false;
  }

  if (status === "canceled") {
    return feature === "bills"; // view-only billing/export path later
  }

  const readOnly = isReadOnlyStatus(status);
  if (readOnly && feature === "write") {
    return false;
  }

  const plan = getPlan(planId);
  const features = effectiveFeatures(plan.features, addons);

  if (feature === "write") {
    return status === "trialing" || status === "active";
  }

  return features[feature as keyof PlanFeatures] ?? false;
}

export function isReadOnlyStatus(status: SubscriptionState["status"]): boolean {
  return (
    status === "past_due" ||
    status === "read_only" ||
    status === "canceled"
  );
}

/** An expired or undated trial cannot authorize writes. Active access without
 * a period end remains valid for existing complimentary/platform accounts. */
export function resolveSubscriptionStatus(
  subscription: Pick<SubscriptionState, "status" | "trialEndsAt" | "currentPeriodEnd">,
  now = Date.now(),
): SubscriptionState["status"] {
  if (subscription.status !== "trialing" && subscription.status !== "active") return subscription.status;
  const end = subscription.status === "trialing" ? subscription.trialEndsAt : subscription.currentPeriodEnd;
  if (!end) return subscription.status === "trialing" ? "read_only" : "active";
  const timestamp = Date.parse(end);
  return !Number.isFinite(timestamp) || timestamp <= now ? "read_only" : subscription.status;
}

export function daysUntil(isoDate: string | null, now = Date.now()): number | null {
  if (!isoDate) return null;
  const end = new Date(isoDate).getTime();
  if (!Number.isFinite(end)) return null;
  return Math.max(0, Math.ceil((end - now) / (1000 * 60 * 60 * 24)));
}

/** Map app routes to required features */
export const ROUTE_FEATURES: Record<string, FeatureKey> = {
  "/customers": "customers",
  "/suppliers": "suppliers",
  "/banking": "banking",
  "/jobs": "ac_jobs",
  "/schedule": "ac_jobs",
  "/workforce": "ac_jobs",
  "/assets": "ac_jobs",
  "/teams": "ac_jobs",
  "/job-costing": "ac_jobs",
  "/vehicles": "vehicles",
};
