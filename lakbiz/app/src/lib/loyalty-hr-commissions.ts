import { fromMinorUnits, toMinorUnits } from "@/lib/format";

// ---------------------------------------------------------------------------
// 1. CUSTOMER LOYALTY
// ---------------------------------------------------------------------------

export type LoyaltyTier = "bronze" | "silver" | "gold" | "platinum";

export type LoyaltyProgramConfig = {
  /** Spend in LKR required to earn 1 point (e.g. 100 = 1 pt per Rs. 100). */
  spendPerPointLkr: number;
  /** Value of 1 redeemed point in LKR (e.g. 1 = Rs. 1.00 per point). */
  pointValueLkr: number;
  /** Minimum points required for a single redemption. */
  minRedeemPoints: number;
  /** Number of days before earned points expire (0 = never). */
  expiryDays: number;
  tierThresholds: {
    silver: number;
    gold: number;
    platinum: number;
  };
};

export const DEFAULT_LOYALTY_CONFIG: LoyaltyProgramConfig = {
  spendPerPointLkr: 100,
  pointValueLkr: 1,
  minRedeemPoints: 50,
  expiryDays: 365,
  tierThresholds: {
    silver: 500,
    gold: 2000,
    platinum: 5000,
  },
};

export type LoyaltyLedgerEntryType = "earn" | "redeem" | "reverse" | "expire" | "adjust";

export type LoyaltyLedgerEntry = {
  id: string;
  customerId: string;
  type: LoyaltyLedgerEntryType;
  /** Positive for earn/credit adjustments, negative for redeem/reverse/expire. */
  points: number;
  /** Monetary equivalent in LKR (optional reference). */
  amountLkr: number;
  referenceId?: string;
  note: string;
  createdAt: string;
  expiresAt?: string;
};

export type LoyaltyMemberProfile = {
  customerId: string;
  customerName: string;
  phone?: string;
  membershipNo: string;
  joinedAt: string;
  /** Customer explicit consent for loyalty SMS / WhatsApp notifications. */
  marketingConsent: boolean;
  lifetimeEarnedPoints: number;
  availablePoints: number;
  tier: LoyaltyTier;
};

export function resolveLoyaltyTier(
  lifetimeEarnedPoints: number,
  config: LoyaltyProgramConfig = DEFAULT_LOYALTY_CONFIG,
): LoyaltyTier {
  const pts = Math.max(0, Math.floor(lifetimeEarnedPoints));
  if (pts >= config.tierThresholds.platinum) return "platinum";
  if (pts >= config.tierThresholds.gold) return "gold";
  if (pts >= config.tierThresholds.silver) return "silver";
  return "bronze";
}

export function calculateEarnedPoints(
  saleTotalLkr: number,
  config: LoyaltyProgramConfig = DEFAULT_LOYALTY_CONFIG,
): number {
  if (!Number.isFinite(saleTotalLkr) || saleTotalLkr <= 0) return 0;
  if (!Number.isFinite(config.spendPerPointLkr) || config.spendPerPointLkr <= 0) return 0;
  return Math.floor(saleTotalLkr / config.spendPerPointLkr);
}

export function calculateRedemptionValueLkr(
  pointsToRedeem: number,
  config: LoyaltyProgramConfig = DEFAULT_LOYALTY_CONFIG,
): number {
  const pts = Math.max(0, Math.floor(pointsToRedeem));
  return fromMinorUnits(Math.round(pts * toMinorUnits(config.pointValueLkr)));
}

export function buildLoyaltyEarnEntry(args: {
  id: string;
  customerId: string;
  saleId: string;
  saleTotalLkr: number;
  nowIso?: string;
  config?: LoyaltyProgramConfig;
}): LoyaltyLedgerEntry | null {
  const config = args.config ?? DEFAULT_LOYALTY_CONFIG;
  const points = calculateEarnedPoints(args.saleTotalLkr, config);
  if (points <= 0) return null;
  const now = args.nowIso ? new Date(args.nowIso) : new Date();
  const expiresAt =
    config.expiryDays > 0
      ? new Date(now.getTime() + config.expiryDays * 86_400_000).toISOString()
      : undefined;
  return {
    id: args.id,
    customerId: args.customerId,
    type: "earn",
    points,
    amountLkr: fromMinorUnits(toMinorUnits(args.saleTotalLkr)),
    referenceId: args.saleId,
    note: `Points earned on invoice ${args.saleId}`,
    createdAt: now.toISOString(),
    expiresAt,
  };
}

export function validateAndBuildRedemption(args: {
  id: string;
  customerId: string;
  availablePoints: number;
  pointsToRedeem: number;
  invoiceTotalLkr: number;
  referenceId?: string;
  nowIso?: string;
  config?: LoyaltyProgramConfig;
}): { ok: true; entry: LoyaltyLedgerEntry; discountLkr: number } | { ok: false; error: string } {
  const config = args.config ?? DEFAULT_LOYALTY_CONFIG;
  const pts = Math.floor(args.pointsToRedeem);
  if (!Number.isFinite(pts) || pts <= 0) {
    return { ok: false, error: "Points to redeem must be greater than zero." };
  }
  if (pts < config.minRedeemPoints) {
    return { ok: false, error: `Minimum redemption is ${config.minRedeemPoints} points.` };
  }
  if (pts > args.availablePoints) {
    return { ok: false, error: `Insufficient balance (${args.availablePoints} pts available).` };
  }
  const discountLkr = calculateRedemptionValueLkr(pts, config);
  if (toMinorUnits(discountLkr) > toMinorUnits(args.invoiceTotalLkr)) {
    return { ok: false, error: "Redemption value cannot exceed the invoice total." };
  }
  const nowIso = args.nowIso ?? new Date().toISOString();
  return {
    ok: true,
    discountLkr,
    entry: {
      id: args.id,
      customerId: args.customerId,
      type: "redeem",
      points: -pts,
      amountLkr: discountLkr,
      referenceId: args.referenceId,
      note: args.referenceId
        ? `Redeemed ${pts} pts on ${args.referenceId}`
        : `Redeemed ${pts} loyalty points`,
      createdAt: nowIso,
    },
  };
}

/**
 * Reverses loyalty points proportional to a returned or cancelled sale amount.
 * Never reverses more points than were originally earned on the sale.
 */
export function buildReturnPointsReversal(args: {
  id: string;
  customerId: string;
  saleId: string;
  returnedAmountLkr: number;
  originalEarnedPoints: number;
  nowIso?: string;
  config?: LoyaltyProgramConfig;
}): LoyaltyLedgerEntry | null {
  const config = args.config ?? DEFAULT_LOYALTY_CONFIG;
  const calculated = calculateEarnedPoints(args.returnedAmountLkr, config);
  const pointsToReverse = Math.min(Math.max(0, Math.floor(args.originalEarnedPoints)), calculated);
  if (pointsToReverse <= 0) return null;
  return {
    id: args.id,
    customerId: args.customerId,
    type: "reverse",
    points: -pointsToReverse,
    amountLkr: fromMinorUnits(toMinorUnits(args.returnedAmountLkr)),
    referenceId: args.saleId,
    note: `Points reversed for return/void on ${args.saleId}`,
    createdAt: args.nowIso ?? new Date().toISOString(),
  };
}

export function summarizeMemberPoints(
  entries: LoyaltyLedgerEntry[],
  customerId: string,
  config: LoyaltyProgramConfig = DEFAULT_LOYALTY_CONFIG,
): { lifetimeEarned: number; available: number; tier: LoyaltyTier } {
  let lifetimeEarned = 0;
  let available = 0;
  for (const e of entries) {
    if (e.customerId !== customerId) continue;
    if (e.type === "earn" && e.points > 0) lifetimeEarned += e.points;
    if (e.type === "reverse" && e.points < 0) {
      lifetimeEarned = Math.max(0, lifetimeEarned + e.points);
    }
    available += e.points;
  }
  const safeAvailable = Math.max(0, available);
  return {
    lifetimeEarned,
    available: safeAvailable,
    tier: resolveLoyaltyTier(lifetimeEarned, config),
  };
}

// ---------------------------------------------------------------------------
// 2. HUMAN RESOURCE MANAGEMENT & PAYROLL (SALARY PRIVACY ENFORCED)
// ---------------------------------------------------------------------------

export type EmployeeRecord = {
  id: string;
  employeeCode: string;
  fullName: string;
  department: string;
  position: string;
  branchName: string;
  phone?: string;
  joinedDate: string;
  basicSalaryLkr: number;
  fixedAllowancesLkr: number;
  overtimeHourlyRateLkr: number;
  /** Configurable statutory rates (Sri Lanka defaults: 8% EE EPF, 12% ER EPF, 3% ER ETF). */
  epfEmployeePercent: number;
  epfEmployerPercent: number;
  etfEmployerPercent: number;
  active: boolean;
};

export type AttendanceLog = {
  id: string;
  employeeId: string;
  date: string; // YYYY-MM-DD
  checkIn: string; // HH:mm
  checkOut?: string; // HH:mm
  overtimeHours: number;
  status: "present" | "half_day" | "absent" | "leave";
};

export type LeaveRequestStatus = "pending" | "approved" | "rejected";

export type LeaveRequest = {
  id: string;
  employeeId: string;
  leaveType: "annual" | "casual" | "medical" | "unpaid";
  fromDate: string;
  toDate: string;
  days: number;
  reason: string;
  status: LeaveRequestStatus;
  reviewedBy?: string;
  createdAt: string;
};

export type StaffAdvance = {
  id: string;
  employeeId: string;
  amountLkr: number;
  repaidLkr: number;
  issuedDate: string;
  note: string;
};

export type PayslipCalculation = {
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  periodLabel: string;
  basicSalaryLkr: number;
  fixedAllowancesLkr: number;
  overtimeHours: number;
  overtimePayLkr: number;
  grossPayLkr: number;
  epfEmployeeLkr: number;
  advanceDeductionLkr: number;
  otherDeductionsLkr: number;
  totalDeductionsLkr: number;
  netPayLkr: number;
  epfEmployerLkr: number;
  etfEmployerLkr: number;
  totalEmployerCostLkr: number;
};

/**
 * Strict salary privacy guard: only organization owners may view or process
 * employee salaries, payslips, and payroll totals.
 */
export function canAccessPayrollSalary(role: string | null | undefined): boolean {
  return role === "owner";
}

export function computePayslip(args: {
  employee: EmployeeRecord;
  periodLabel: string;
  overtimeHours?: number;
  advanceDeductionLkr?: number;
  otherDeductionsLkr?: number;
}): PayslipCalculation {
  const emp = args.employee;
  const otHours = Math.max(0, Number(args.overtimeHours ?? 0));
  const basicMinor = toMinorUnits(Math.max(0, emp.basicSalaryLkr));
  const allowMinor = toMinorUnits(Math.max(0, emp.fixedAllowancesLkr));
  const otPayMinor = Math.round(otHours * toMinorUnits(Math.max(0, emp.overtimeHourlyRateLkr)));
  const grossMinor = basicMinor + allowMinor + otPayMinor;

  // EPF/ETF in Sri Lanka are calculated on basic salary (configurable percentages).
  const epfEeMinor = Math.round((basicMinor * Math.max(0, emp.epfEmployeePercent)) / 100);
  const epfErMinor = Math.round((basicMinor * Math.max(0, emp.epfEmployerPercent)) / 100);
  const etfErMinor = Math.round((basicMinor * Math.max(0, emp.etfEmployerPercent)) / 100);

  const advMinor = toMinorUnits(Math.max(0, args.advanceDeductionLkr ?? 0));
  const otherMinor = toMinorUnits(Math.max(0, args.otherDeductionsLkr ?? 0));
  const totalDedMinor = epfEeMinor + advMinor + otherMinor;
  const netMinor = Math.max(0, grossMinor - totalDedMinor);
  const employerCostMinor = grossMinor + epfErMinor + etfErMinor;

  return {
    employeeId: emp.id,
    employeeName: emp.fullName,
    employeeCode: emp.employeeCode,
    periodLabel: args.periodLabel,
    basicSalaryLkr: fromMinorUnits(basicMinor),
    fixedAllowancesLkr: fromMinorUnits(allowMinor),
    overtimeHours: otHours,
    overtimePayLkr: fromMinorUnits(otPayMinor),
    grossPayLkr: fromMinorUnits(grossMinor),
    epfEmployeeLkr: fromMinorUnits(epfEeMinor),
    advanceDeductionLkr: fromMinorUnits(advMinor),
    otherDeductionsLkr: fromMinorUnits(otherMinor),
    totalDeductionsLkr: fromMinorUnits(totalDedMinor),
    netPayLkr: fromMinorUnits(netMinor),
    epfEmployerLkr: fromMinorUnits(epfErMinor),
    etfEmployerLkr: fromMinorUnits(etfErMinor),
    totalEmployerCostLkr: fromMinorUnits(employerCostMinor),
  };
}

// ---------------------------------------------------------------------------
// 3. MULTI-SECTOR COMMISSION MANAGEMENT
// ---------------------------------------------------------------------------

export type CommissionBasis = "sales_value" | "approved_profit" | "collected_cash" | "product_fixed";
export type CommissionEntryStatus = "pending" | "approved" | "paid" | "reversed";

export type CommissionRule = {
  id: string;
  salespersonName: string;
  basis: CommissionBasis;
  /** Percentage rate for sales_value / approved_profit / collected_cash, or flat LKR per unit for product_fixed. */
  rate: number;
  productId?: string;
  productName?: string;
  active: boolean;
};

export type CommissionEntry = {
  id: string;
  ruleId: string;
  salespersonName: string;
  saleId: string;
  basis: CommissionBasis;
  eligibleBaseLkr: number;
  rate: number;
  commissionAmountLkr: number;
  status: CommissionEntryStatus;
  createdAt: string;
  approvedAt?: string;
  paidAt?: string;
  note?: string;
};

export function calculateCommissionAmountLkr(
  basis: CommissionBasis,
  eligibleBaseOrQty: number,
  rate: number,
): number {
  if (!Number.isFinite(eligibleBaseOrQty) || eligibleBaseOrQty <= 0) return 0;
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  if (basis === "product_fixed") {
    return fromMinorUnits(Math.round(eligibleBaseOrQty * toMinorUnits(rate)));
  }
  const baseMinor = toMinorUnits(eligibleBaseOrQty);
  return fromMinorUnits(Math.round((baseMinor * rate) / 100));
}

export function buildCommissionReturnAdjustment(args: {
  id: string;
  originalEntry: CommissionEntry;
  returnedBaseLkr: number;
  nowIso?: string;
}): CommissionEntry | null {
  const clawback = calculateCommissionAmountLkr(
    args.originalEntry.basis,
    args.returnedBaseLkr,
    args.originalEntry.rate,
  );
  const cappedMinor = Math.min(
    toMinorUnits(args.originalEntry.commissionAmountLkr),
    toMinorUnits(clawback),
  );
  if (cappedMinor <= 0) return null;
  return {
    id: args.id,
    ruleId: args.originalEntry.ruleId,
    salespersonName: args.originalEntry.salespersonName,
    saleId: args.originalEntry.saleId,
    basis: args.originalEntry.basis,
    eligibleBaseLkr: -fromMinorUnits(toMinorUnits(args.returnedBaseLkr)),
    rate: args.originalEntry.rate,
    commissionAmountLkr: -fromMinorUnits(cappedMinor),
    status: "reversed",
    createdAt: args.nowIso ?? new Date().toISOString(),
    note: `Commission adjustment for return/cancel on ${args.originalEntry.saleId}`,
  };
}
