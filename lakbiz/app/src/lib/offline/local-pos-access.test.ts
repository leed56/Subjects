import { describe, expect, it } from "vitest";
import type { SubscriptionState } from "@/lib/subscription/types";
import { canUseLocalGroceryPos } from "./local-pos-access";

const pro: SubscriptionState = { planId: "pro", status: "active", billingCycle: "monthly",
  trialEndsAt: null, currentPeriodEnd: null, addons: [], isDemo: false };
describe("local offline POS access", () => {
  it("allows Pro simple-inventory sectors and blocks tracked sectors or non-Pro plans", () => {
    expect(canUseLocalGroceryPos(pro, "grocery")).toBe(true);
    expect(canUseLocalGroceryPos(pro, "spare_parts")).toBe(true);
    expect(canUseLocalGroceryPos(pro, "electricals")).toBe(true);
    expect(canUseLocalGroceryPos(pro, "ac_hvac")).toBe(true);
    expect(canUseLocalGroceryPos(pro, "pharmacy")).toBe(false);
    expect(canUseLocalGroceryPos(pro, "electronics")).toBe(false);
    expect(canUseLocalGroceryPos(pro, "textile")).toBe(false);
    expect(canUseLocalGroceryPos({ ...pro, planId: "business" }, "grocery")).toBe(false);
    expect(canUseLocalGroceryPos({ ...pro, status: "read_only" }, "grocery")).toBe(false);
    expect(canUseLocalGroceryPos({ ...pro, status: "trialing", trialEndsAt: "2000-01-01T00:00:00Z" }, "grocery")).toBe(false);
    expect(canUseLocalGroceryPos({ ...pro, status: "trialing", trialEndsAt: "2099-01-01T00:00:00Z" }, "grocery")).toBe(true);
  });
});