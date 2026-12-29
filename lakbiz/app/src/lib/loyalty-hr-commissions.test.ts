import { describe, expect, it } from "vitest";
import {
  buildCommissionReturnAdjustment,
  buildLoyaltyEarnEntry,
  buildReturnPointsReversal,
  calculateCommissionAmountLkr,
  canAccessPayrollSalary,
  computePayslip,
  DEFAULT_LOYALTY_CONFIG,
  summarizeMemberPoints,
  validateAndBuildRedemption,
  type CommissionEntry,
  type EmployeeRecord,
  type LoyaltyLedgerEntry,
} from "./loyalty-hr-commissions";

describe("Customer Loyalty domain", () => {
  it("earns points, upgrades tiers, validates redemptions, and reverses points on return", () => {
    const entries: LoyaltyLedgerEntry[] = [];
    const earn = buildLoyaltyEarnEntry({
      id: "l-1",
      customerId: "c-1",
      saleId: "INV-1001",
      saleTotalLkr: 60000, // 600 pts -> silver tier (>= 500)
      nowIso: "2026-12-29T10:00:00Z",
    });
    expect(earn).not.toBeNull();
    expect(earn?.points).toBe(600);
    entries.push(earn!);

    const afterEarn = summarizeMemberPoints(entries, "c-1");
    expect(afterEarn).toEqual({ lifetimeEarned: 600, available: 600, tier: "silver" });

    // Below minimum redemption fails
    const tooSmall = validateAndBuildRedemption({
      id: "l-2",
      customerId: "c-1",
      availablePoints: afterEarn.available,
      pointsToRedeem: 20,
      invoiceTotalLkr: 500,
    });
    expect(tooSmall.ok).toBe(false);

    // Valid redemption
    const redeemed = validateAndBuildRedemption({
      id: "l-3",
      customerId: "c-1",
      availablePoints: afterEarn.available,
      pointsToRedeem: 150,
      invoiceTotalLkr: 500,
    });
    expect(redeemed.ok).toBe(true);
    if (redeemed.ok) {
      expect(redeemed.discountLkr).toBe(150);
      entries.push(redeemed.entry);
    }

    // Partial return reverses proportional points
    const reversal = buildReturnPointsReversal({
      id: "l-4",
      customerId: "c-1",
      saleId: "INV-1001",
      returnedAmountLkr: 15000, // 150 pts reversed
      originalEarnedPoints: 600,
    });
    expect(reversal?.points).toBe(-150);
    entries.push(reversal!);

    const finalSummary = summarizeMemberPoints(entries, "c-1", DEFAULT_LOYALTY_CONFIG);
    // Lifetime earned drops from 600 -> 450 (back to bronze), available = 600 - 150 - 150 = 300
    expect(finalSummary).toEqual({ lifetimeEarned: 450, available: 300, tier: "bronze" });
  });
});

describe("HR & Payroll domain", () => {
  it("computes Sri Lankan EPF/ETF payslips with minor-unit precision and enforces salary privacy", () => {
    expect(canAccessPayrollSalary("owner")).toBe(true);
    expect(canAccessPayrollSalary("manager")).toBe(false);
    expect(canAccessPayrollSalary("cashier")).toBe(false);
    expect(canAccessPayrollSalary(undefined)).toBe(false);

    const emp: EmployeeRecord = {
      id: "emp-1",
      employeeCode: "EMP-001",
      fullName: "Nimal Perera",
      department: "Retail",
      position: "Senior Cashier",
      branchName: "Main Branch",
      joinedDate: "2025-01-15",
      basicSalaryLkr: 65000,
      fixedAllowancesLkr: 10000,
      overtimeHourlyRateLkr: 450,
      epfEmployeePercent: 8,
      epfEmployerPercent: 12,
      etfEmployerPercent: 3,
      active: true,
    };

    const slip = computePayslip({
      employee: emp,
      periodLabel: "2026-12",
      overtimeHours: 10,
      advanceDeductionLkr: 5000,
      otherDeductionsLkr: 500,
    });

    expect(slip.overtimePayLkr).toBe(4500);
    expect(slip.grossPayLkr).toBe(79500);
    expect(slip.epfEmployeeLkr).toBe(5200); // 8% of 65,000
    expect(slip.totalDeductionsLkr).toBe(10700); // 5200 + 5000 + 500
    expect(slip.netPayLkr).toBe(68800);
    expect(slip.epfEmployerLkr).toBe(7800); // 12% of 65,000
    expect(slip.etfEmployerLkr).toBe(1950); // 3% of 65,000
    expect(slip.totalEmployerCostLkr).toBe(89250);
  });
});

describe("Multi-sector Commissions domain", () => {
  it("calculates percentage & fixed commissions and claws back on returns", () => {
    expect(calculateCommissionAmountLkr("sales_value", 25000, 2.5)).toBe(625);
    expect(calculateCommissionAmountLkr("approved_profit", 8000, 10)).toBe(800);
    expect(calculateCommissionAmountLkr("product_fixed", 4, 125.5)).toBe(502);

    const original: CommissionEntry = {
      id: "com-1",
      ruleId: "rule-1",
      salespersonName: "Kamal",
      saleId: "INV-2022",
      basis: "sales_value",
      eligibleBaseLkr: 25000,
      rate: 2.5,
      commissionAmountLkr: 625,
      status: "approved",
      createdAt: "2026-12-29T10:00:00Z",
    };

    const clawback = buildCommissionReturnAdjustment({
      id: "com-2",
      originalEntry: original,
      returnedBaseLkr: 10000,
    });
    expect(clawback).not.toBeNull();
    expect(clawback?.commissionAmountLkr).toBe(-250);
    expect(clawback?.status).toBe("reversed");
  });
});
