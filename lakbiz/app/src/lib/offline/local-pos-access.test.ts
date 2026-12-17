import { describe, expect, it } from "vitest";
import type { SubscriptionState } from "@/lib/subscription/types";
import { canUseLocalGroceryPos } from "./local-pos-access";

const pro: SubscriptionState = { planId: "pro", status: "active", billingCycle: "monthly",
  trialEndsAt: null, currentPeriodEnd: null, addons: [], isDemo: false };
describe("local grocery POS access", () => {
  it("requires a current Pro grocery subscription", () => {
    expect(canUseLocalGroceryPos(pro, "grocery")).toBe(true);
    expect(canUseLocalGroceryPos(pro, "pharmacy")).toBe(false);
    expect(canUseLocalGroceryPos({ ...pro, planId: "business" }, "grocery")).toBe(false);
    expect(canUseLocalGroceryPos({ ...pro, status: "read_only" }, "grocery")).toBe(false);
    expect(canUseLocalGroceryPos({ ...pro, status: "trialing", trialEndsAt: "2000-01-01T00:00:00Z" }, "grocery")).toBe(false);
    expect(canUseLocalGroceryPos({ ...pro, status: "trialing", trialEndsAt: "2099-01-01T00:00:00Z" }, "grocery")).toBe(true);
  });
});