import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { clearOfflineWorkspaceLicense, computeOfflineLicenseExpiry, loadValidOfflineWorkspaceLicense, saveOfflineWorkspaceLicense, type OfflineWorkspaceLicense } from "./workspace-db";
import type { SectorId } from "@/lib/types";
const sectors: SectorId[] = ["grocery","pharmacy","electronics","mobile_shop","electricals","spare_parts","footwear","textile","ac_hvac","car_sales"];
function grant(sector: SectorId = "grocery"): OfflineWorkspaceLicense {
  const issuedAt = Date.now();
  return { userId: "qa-owner", org: { id: "qa-shop", name: sector === "grocery" ? "Ammar Farm Shop (QA)" : sector+" QA", sector, isAuthenticated: true, role:"owner" }, subscription: { planId:"pro", status:"active", billingCycle:"monthly", trialEndsAt:null, currentPeriodEnd:null, addons:[], isDemo:false }, issuedAt, expiresAt: issuedAt + 24*3600_000, durationHours:24, isPlatformAdmin:false };
}
afterEach(async () => { await clearOfflineWorkspaceLicense(); });
describe("verified offline owner licence", () => {
  it.each(sectors)("restores the same owner and shop on %s restart", async sector => {
    const license = grant(sector);
    expect(await saveOfflineWorkspaceLicense(license)).toBe(true);
    expect(await loadValidOfflineWorkspaceLicense("qa-owner")).toEqual(license);
    expect(await loadValidOfflineWorkspaceLicense("different-owner")).toBeNull();
  });
  it("does not resurrect an explicitly signed-out session", async () => {
    await saveOfflineWorkspaceLicense(grant());
    await clearOfflineWorkspaceLicense();
    expect(await loadValidOfflineWorkspaceLicense("qa-owner")).toBeNull();
  });
  it("removes the previous owner's grant after switching users", async () => {
    await saveOfflineWorkspaceLicense(grant());
    await saveOfflineWorkspaceLicense({...grant(), userId:"owner-b"});
    expect(await loadValidOfflineWorkspaceLicense("qa-owner")).toBeNull();
    expect(await loadValidOfflineWorkspaceLicense("owner-b")).not.toBeNull();
  });
  it("rejects an expired or subscription-exceeding grant", async () => {
    const license = grant();
    await saveOfflineWorkspaceLicense(license);
    expect(await loadValidOfflineWorkspaceLicense("qa-owner", license.expiresAt+1)).toBeNull();
    license.subscription.currentPeriodEnd = new Date(license.issuedAt+3600_000).toISOString();
    expect(computeOfflineLicenseExpiry(license.subscription, 24, license.issuedAt)).toBe(license.issuedAt+3600_000);
    await saveOfflineWorkspaceLicense(license);
    expect(await loadValidOfflineWorkspaceLicense("qa-owner")).toBeNull();
  });
  it("rejects online-only plans, platform administration, and removed membership", async () => {
    for (const license of [
      { ...grant(), subscription: {...grant().subscription, planId:"starter" as const } },
      { ...grant(), subscription: {...grant().subscription, status:"read_only" as const } },
      { ...grant(), isPlatformAdmin:true },
      { ...grant(), org: {...grant().org, isAuthenticated:false} },
    ]) {
      await saveOfflineWorkspaceLicense(license);
      expect(await loadValidOfflineWorkspaceLicense("qa-owner")).toBeNull();
    }
  });
});
