import { describe, expect, it } from "vitest";
import { daysUntil, resolveSubscriptionStatus } from "./can";

const now = Date.parse("2026-12-17T00:00:00Z");
describe("subscription expiry", () => {
  const trial = { status: "trialing" as const, trialEndsAt: "2026-12-17T00:00:01Z", currentPeriodEnd: null };
  it("expires exactly at the recorded instant", () => {
    expect(resolveSubscriptionStatus(trial, now)).toBe("trialing");
    expect(resolveSubscriptionStatus(trial, now + 1000)).toBe("read_only");
    expect(daysUntil(trial.trialEndsAt, now)).toBe(1);
    expect(daysUntil(trial.trialEndsAt, now + 1000)).toBe(0);
  });
  it("fails closed for missing or invalid trial dates", () => {
    expect(resolveSubscriptionStatus({ ...trial, trialEndsAt: null }, now)).toBe("read_only");
    expect(resolveSubscriptionStatus({ ...trial, trialEndsAt: "invalid" }, now)).toBe("read_only");
    expect(daysUntil("invalid", now)).toBeNull();
  });
  it("honors active periods and preserves existing non-expiring active accounts", () => {
    expect(resolveSubscriptionStatus({ ...trial, status: "active" }, now)).toBe("active");
    expect(resolveSubscriptionStatus({ ...trial, status: "active", currentPeriodEnd: "2026-12-16T23:59:59Z" }, now)).toBe("read_only");
    expect(resolveSubscriptionStatus({ ...trial, status: "past_due" }, now)).toBe("past_due");
  });
});
