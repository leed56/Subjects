"use client";

import { useMemo, useState } from "react";
import { useAppStore } from "@/lib/store/use-app-store";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { formatLkrFixed } from "@/lib/format";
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
  type AttendanceLog,
  type CommissionBasis,
  type CommissionEntry,
  type CommissionRule,
  type EmployeeRecord,
  type LeaveRequest,
  type LoyaltyLedgerEntry,
  type LoyaltyProgramConfig,
  type StaffAdvance,
} from "@/lib/loyalty-hr-commissions";

type ActiveTab = "loyalty" | "hr" | "commissions";

const LABELS = {
  en: {
    title: "Loyalty, HR & Commissions",
    subtitle: "Customer loyalty points, staff attendance & payroll, and multi-sector sales commissions.",
    tabLoyalty: "Customer Loyalty",
    tabHr: "HR & Payroll",
    tabCommissions: "Commissions",
    salaryLocked: "Salary and payroll figures are restricted to Organization Owners.",
  },
  si: {
    title: "පාරිභෝගික පක්ෂපාතිත්වය, HR සහ කොමිස්",
    subtitle: "පාරිභෝගික ලකුණු, සේවක පැමිණීම සහ වැටුප්, සහ විකුණුම් කොමිස් කළමනාකරණය.",
    tabLoyalty: "පක්ෂපාතිත්වය",
    tabHr: "HR සහ වැටුප්",
    tabCommissions: "කොමිස්",
    salaryLocked: "වැටුප් සහ පේරෝල් තොරතුරු ආයතන හිමිකරුවන්ට පමණක් සීමා වේ.",
  },
  ta: {
    title: "வாடிக்கையாளர் விசுவாசம், HR & கமிஷன்",
    subtitle: "விசுவாசப் புள்ளிகள், ஊழியர் வருகை மற்றும் சம்பளம், விற்பனை கமிஷன் மேலாண்மை.",
    tabLoyalty: "விசுவாசப் புள்ளிகள்",
    tabHr: "HR & சம்பளம்",
    tabCommissions: "கமிஷன்",
    salaryLocked: "சம்பளம் மற்றும் ஊதிய விவரங்கள் உரிமையாளர்களுக்கு மட்டுமே.",
  },
} as const;

function nextLocalId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function readStorage<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function LoyaltyHrWorkspace() {
  const { data } = useAppStore();
  const customers = useMemo(() => data?.customers ?? [], [data?.customers]);
  const sales = useMemo(() => data?.sales ?? [], [data?.sales]);
  const { locale } = useLocale();
  const { org } = useSubscription();
  const orgRole = org.role;
  const lang: keyof typeof LABELS = locale === "si" || locale === "ta" ? locale : "en";
  const t = LABELS[lang];
  const scopeKey = org.id ?? "local";
  const canViewSalary = canAccessPayrollSalary(orgRole);

  const [activeTab, setActiveTab] = useState<ActiveTab>("loyalty");
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // --- Loyalty state ---
  const [loyaltyConfig, setLoyaltyConfig] = useState<LoyaltyProgramConfig>(() =>
    readStorage(`lakbiz_loyalty_cfg_${scopeKey}`, DEFAULT_LOYALTY_CONFIG),
  );
  const [loyaltyLedger, setLoyaltyLedger] = useState<LoyaltyLedgerEntry[]>(() =>
    readStorage(`lakbiz_loyalty_ledger_${scopeKey}`, []),
  );
  const [loyaltyConsent, setLoyaltyConsent] = useState<Record<string, boolean>>(() =>
    readStorage(`lakbiz_loyalty_consent_${scopeKey}`, {}),
  );
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [redeemPointsInput, setRedeemPointsInput] = useState("50");
  const [redeemInvoiceLkr, setRedeemInvoiceLkr] = useState("1000");

  // --- HR & Payroll state ---
  const [employees, setEmployees] = useState<EmployeeRecord[]>(() =>
    readStorage(`lakbiz_hr_employees_${scopeKey}`, []),
  );
  const [attendance, setAttendance] = useState<AttendanceLog[]>(() =>
    readStorage(`lakbiz_hr_attendance_${scopeKey}`, []),
  );
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>(() =>
    readStorage(`lakbiz_hr_leaves_${scopeKey}`, []),
  );
  const [advances, setAdvances] = useState<StaffAdvance[]>(() =>
    readStorage(`lakbiz_hr_advances_${scopeKey}`, []),
  );

  // New employee form
  const [empName, setEmpName] = useState("");
  const [empDept, setEmpDept] = useState("Operations");
  const [empPosition, setEmpPosition] = useState("Cashier");
  const [empBranch, setEmpBranch] = useState("Main Branch");
  const [empBasic, setEmpBasic] = useState("55000");
  const [empAllow, setEmpAllow] = useState("5000");
  const [empOtRate, setEmpOtRate] = useState("350");
  const [payrollPeriod, setPayrollPeriod] = useState(() => new Date().toISOString().slice(0, 7));

  // Leave form
  const [leaveEmpId, setLeaveEmpId] = useState("");
  const [leaveType, setLeaveType] = useState<LeaveRequest["leaveType"]>("casual");
  const [leaveDays, setLeaveDays] = useState("1");
  const [leaveReason, setLeaveReason] = useState("");

  // --- Commissions state ---
  const [rules, setRules] = useState<CommissionRule[]>(() =>
    readStorage(`lakbiz_comm_rules_${scopeKey}`, []),
  );
  const [commEntries, setCommEntries] = useState<CommissionEntry[]>(() =>
    readStorage(`lakbiz_comm_entries_${scopeKey}`, []),
  );
  const [ruleSalesperson, setRuleSalesperson] = useState("");
  const [ruleBasis, setRuleBasis] = useState<CommissionBasis>("sales_value");
  const [ruleRate, setRuleRate] = useState("2.5");
  const [entryRuleId, setEntryRuleId] = useState("");
  const [entrySaleId, setEntrySaleId] = useState("");
  const [entryBaseLkr, setEntryBaseLkr] = useState("");

  // Persist helpers
  const saveLedger = (next: LoyaltyLedgerEntry[]) => {
    setLoyaltyLedger(next);
    writeStorage(`lakbiz_loyalty_ledger_${scopeKey}`, next);
  };
  const saveConsent = (next: Record<string, boolean>) => {
    setLoyaltyConsent(next);
    writeStorage(`lakbiz_loyalty_consent_${scopeKey}`, next);
  };
  const saveEmployees = (next: EmployeeRecord[]) => {
    setEmployees(next);
    writeStorage(`lakbiz_hr_employees_${scopeKey}`, next);
  };
  const saveAttendance = (next: AttendanceLog[]) => {
    setAttendance(next);
    writeStorage(`lakbiz_hr_attendance_${scopeKey}`, next);
  };
  const saveLeaves = (next: LeaveRequest[]) => {
    setLeaveRequests(next);
    writeStorage(`lakbiz_hr_leaves_${scopeKey}`, next);
  };
  const saveAdvances = (next: StaffAdvance[]) => {
    setAdvances(next);
    writeStorage(`lakbiz_hr_advances_${scopeKey}`, next);
  };
  const saveRules = (next: CommissionRule[]) => {
    setRules(next);
    writeStorage(`lakbiz_comm_rules_${scopeKey}`, next);
  };
  const saveCommEntries = (next: CommissionEntry[]) => {
    setCommEntries(next);
    writeStorage(`lakbiz_comm_entries_${scopeKey}`, next);
  };

  // Loyalty computed member summaries
  const memberSummaries = useMemo(() => {
    return customers.map((c) => {
      const summary = summarizeMemberPoints(loyaltyLedger, c.id, loyaltyConfig);
      return {
        customer: c,
        label: c.name,
        consent: loyaltyConsent[c.id] ?? false,
        ...summary,
      };
    });
  }, [customers, loyaltyLedger, loyaltyConfig, loyaltyConsent]);

  const handleSyncLoyaltyFromSales = () => {
    const existingRefs = new Set(
      loyaltyLedger.filter((e) => e.type === "earn" && e.referenceId).map((e) => e.referenceId!),
    );
    const created: LoyaltyLedgerEntry[] = [];
    for (const s of sales) {
      if (!s.customerId || Number(s.total ?? 0) <= 0) continue;
      if (existingRefs.has(s.id)) continue;
      const entry = buildLoyaltyEarnEntry({
        id: `ly-${s.id}`,
        customerId: s.customerId,
        saleId: s.id,
        saleTotalLkr: Number(s.total ?? 0),
        nowIso: s.date,
        config: loyaltyConfig,
      });
      if (entry) created.push(entry);
    }
    if (created.length === 0) {
      setNotice({ kind: "ok", text: "All completed customer sales are already synced to loyalty points." });
      return;
    }
    saveLedger([...created, ...loyaltyLedger]);
    setNotice({ kind: "ok", text: `Awarded loyalty points for ${created.length} completed sale(s).` });
  };

  const handleRedeem = () => {
    if (!selectedCustomerId) {
      setNotice({ kind: "err", text: "Select a customer first." });
      return;
    }
    const summary = summarizeMemberPoints(loyaltyLedger, selectedCustomerId, loyaltyConfig);
    const res = validateAndBuildRedemption({
      id: nextLocalId("red"),
      customerId: selectedCustomerId,
      availablePoints: summary.available,
      pointsToRedeem: Number(redeemPointsInput),
      invoiceTotalLkr: Number(redeemInvoiceLkr),
      config: loyaltyConfig,
    });
    if (!res.ok) {
      setNotice({ kind: "err", text: res.error });
      return;
    }
    saveLedger([res.entry, ...loyaltyLedger]);
    setNotice({
      kind: "ok",
      text: `Redeemed ${Math.abs(res.entry.points)} pts (${formatLkrFixed(res.discountLkr)} reward credit).`,
    });
  };

  const handleReverseEarn = (entry: LoyaltyLedgerEntry) => {
    const rev = buildReturnPointsReversal({
      id: nextLocalId("rev"),
      customerId: entry.customerId,
      saleId: entry.referenceId ?? entry.id,
      returnedAmountLkr: entry.amountLkr,
      originalEarnedPoints: entry.points,
      config: loyaltyConfig,
    });
    if (!rev) return;
    saveLedger([rev, ...loyaltyLedger]);
    setNotice({ kind: "ok", text: `Reversed ${Math.abs(rev.points)} points for return/cancellation.` });
  };

  const handleAddEmployee = () => {
    if (!empName.trim()) {
      setNotice({ kind: "err", text: "Employee name is required." });
      return;
    }
    const nextCode = `EMP-${String(employees.length + 1).padStart(3, "0")}`;
    const rec: EmployeeRecord = {
      id: nextLocalId("emp"),
      employeeCode: nextCode,
      fullName: empName.trim(),
      department: empDept.trim() || "Operations",
      position: empPosition.trim() || "Staff",
      branchName: empBranch.trim() || "Main Branch",
      joinedDate: new Date().toISOString().slice(0, 10),
      basicSalaryLkr: Number(empBasic) || 0,
      fixedAllowancesLkr: Number(empAllow) || 0,
      overtimeHourlyRateLkr: Number(empOtRate) || 0,
      epfEmployeePercent: 8,
      epfEmployerPercent: 12,
      etfEmployerPercent: 3,
      active: true,
    };
    saveEmployees([rec, ...employees]);
    setEmpName("");
    setNotice({ kind: "ok", text: `Added employee ${rec.fullName} (${rec.employeeCode}).` });
  };

  const handleQuickCheckIn = (emp: EmployeeRecord) => {
    const today = new Date().toISOString().slice(0, 10);
    const nowTime = new Date().toTimeString().slice(0, 5);
    const existing = attendance.find((a) => a.employeeId === emp.id && a.date === today);
    if (existing && !existing.checkOut) {
      const updated = attendance.map((a) =>
        a.id === existing.id ? { ...a, checkOut: nowTime } : a,
      );
      saveAttendance(updated);
      setNotice({ kind: "ok", text: `${emp.fullName} checked out at ${nowTime}.` });
      return;
    }
    const log: AttendanceLog = {
      id: nextLocalId("att"),
      employeeId: emp.id,
      date: today,
      checkIn: nowTime,
      overtimeHours: 0,
      status: "present",
    };
    saveAttendance([log, ...attendance]);
    setNotice({ kind: "ok", text: `${emp.fullName} checked in at ${nowTime}.` });
  };

  const handleCreateLeave = () => {
    if (!leaveEmpId) {
      setNotice({ kind: "err", text: "Select an employee for the leave request." });
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const req: LeaveRequest = {
      id: nextLocalId("lv"),
      employeeId: leaveEmpId,
      leaveType,
      fromDate: today,
      toDate: today,
      days: Math.max(0.5, Number(leaveDays) || 1),
      reason: leaveReason.trim() || "Requested leave",
      status: "pending",
      createdAt: new Date().toISOString(),
    };
    saveLeaves([req, ...leaveRequests]);
    setLeaveReason("");
    setNotice({ kind: "ok", text: "Leave request submitted." });
  };

  const handleLeaveDecision = (id: string, status: "approved" | "rejected") => {
    saveLeaves(
      leaveRequests.map((l) =>
        l.id === id ? { ...l, status, reviewedBy: orgRole ?? "manager" } : l,
      ),
    );
  };

  const handlePrintPayslip = (emp: EmployeeRecord) => {
    if (!canViewSalary) return;
    const empOt = attendance
      .filter((a) => a.employeeId === emp.id && a.date.startsWith(payrollPeriod))
      .reduce((acc, a) => acc + a.overtimeHours, 0);
    const pendingAdv = advances
      .filter((a) => a.employeeId === emp.id && a.amountLkr > a.repaidLkr)
      .reduce((acc, a) => acc + (a.amountLkr - a.repaidLkr), 0);
    const slip = computePayslip({
      employee: emp,
      periodLabel: payrollPeriod,
      overtimeHours: empOt,
      advanceDeductionLkr: Math.min(pendingAdv, emp.basicSalaryLkr * 0.25),
    });
    const w = window.open("", "_blank", "width=720,height=780");
    if (!w) return;
    w.document.write(`<!doctype html><html><head><title>Payslip ${slip.employeeCode} ${slip.periodLabel}</title>
      <style>body{font-family:system-ui,sans-serif;padding:28px;color:#0f172a}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{border:1px solid #cbd5e1;padding:8px;text-align:left}th{background:#f8fafc}</style>
      </head><body>
      <h2>Payslip — ${slip.periodLabel}</h2>
      <p><strong>${slip.employeeName}</strong> (${slip.employeeCode}) · ${emp.department} / ${emp.position} · ${emp.branchName}</p>
      <table>
        <tr><th>Component</th><th>Amount (LKR)</th></tr>
        <tr><td>Basic Salary</td><td>${formatLkrFixed(slip.basicSalaryLkr)}</td></tr>
        <tr><td>Fixed Allowances</td><td>${formatLkrFixed(slip.fixedAllowancesLkr)}</td></tr>
        <tr><td>Overtime (${slip.overtimeHours} hrs)</td><td>${formatLkrFixed(slip.overtimePayLkr)}</td></tr>
        <tr><th>Gross Pay</th><th>${formatLkrFixed(slip.grossPayLkr)}</th></tr>
        <tr><td>Employee EPF (${emp.epfEmployeePercent}%)</td><td>-${formatLkrFixed(slip.epfEmployeeLkr)}</td></tr>
        <tr><td>Staff Advance Deduction</td><td>-${formatLkrFixed(slip.advanceDeductionLkr)}</td></tr>
        <tr><th>Net Pay</th><th>${formatLkrFixed(slip.netPayLkr)}</th></tr>
      </table>
      <p style="margin-top:14px;font-size:12px;color:#475569">Employer Statutory Contributions: EPF (${emp.epfEmployerPercent}%) ${formatLkrFixed(slip.epfEmployerLkr)} · ETF (${emp.etfEmployerPercent}%) ${formatLkrFixed(slip.etfEmployerLkr)}</p>
      <script>window.print();</script></body></html>`);
    w.document.close();
  };

  const handleAddRule = () => {
    if (!ruleSalesperson.trim()) {
      setNotice({ kind: "err", text: "Salesperson name is required." });
      return;
    }
    const r: CommissionRule = {
      id: nextLocalId("cr"),
      salespersonName: ruleSalesperson.trim(),
      basis: ruleBasis,
      rate: Math.max(0, Number(ruleRate) || 0),
      active: true,
    };
    saveRules([r, ...rules]);
    setRuleSalesperson("");
    setNotice({ kind: "ok", text: `Created commission rule for ${r.salespersonName}.` });
  };

  const handleRecordCommission = () => {
    const rule = rules.find((r) => r.id === entryRuleId);
    if (!rule) {
      setNotice({ kind: "err", text: "Select a commission rule." });
      return;
    }
    const base = Number(entryBaseLkr);
    const amount = calculateCommissionAmountLkr(rule.basis, base, rule.rate);
    if (amount <= 0) {
      setNotice({ kind: "err", text: "Enter a valid positive base value or quantity." });
      return;
    }
    const entry: CommissionEntry = {
      id: nextLocalId("ce"),
      ruleId: rule.id,
      salespersonName: rule.salespersonName,
      saleId: entrySaleId.trim() || nextLocalId("SALE"),
      basis: rule.basis,
      eligibleBaseLkr: base,
      rate: rule.rate,
      commissionAmountLkr: amount,
      status: "pending",
      createdAt: new Date().toISOString(),
    };
    saveCommEntries([entry, ...commEntries]);
    setEntrySaleId("");
    setEntryBaseLkr("");
    setNotice({ kind: "ok", text: `Commission ${formatLkrFixed(amount)} queued for approval.` });
  };

  const handleAdvanceCommission = (id: string, nextStatus: "approved" | "paid") => {
    const now = new Date().toISOString();
    saveCommEntries(
      commEntries.map((c) =>
        c.id === id
          ? {
              ...c,
              status: nextStatus,
              approvedAt: nextStatus === "approved" ? now : c.approvedAt,
              paidAt: nextStatus === "paid" ? now : c.paidAt,
            }
          : c,
      ),
    );
  };

  const handleReverseCommission = (entry: CommissionEntry) => {
    const adj = buildCommissionReturnAdjustment({
      id: nextLocalId("crev"),
      originalEntry: entry,
      returnedBaseLkr: entry.eligibleBaseLkr,
    });
    if (!adj) return;
    saveCommEntries([adj, ...commEntries]);
    setNotice({ kind: "ok", text: `Posted commission return reversal of ${formatLkrFixed(adj.commissionAmountLkr)}.` });
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t.title}</h1>
          <p className="text-sm text-slate-500">{t.subtitle}</p>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-xs">
          {(
            [
              { id: "loyalty", label: t.tabLoyalty },
              { id: "hr", label: t.tabHr },
              { id: "commissions", label: t.tabCommissions },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  active
                    ? "bg-teal-600 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-sm ${
            notice.kind === "ok"
              ? "border-teal-200 bg-teal-50 text-teal-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ---------------- TAB 1: CUSTOMER LOYALTY ---------------- */}
      {activeTab === "loyalty" && (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">Program Rules</div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <label className="space-y-1">
                  <span className="text-xs text-slate-500">LKR per 1 pt</span>
                  <input
                    type="number"
                    min={1}
                    value={loyaltyConfig.spendPerPointLkr}
                    onChange={(e) => {
                      const next = { ...loyaltyConfig, spendPerPointLkr: Number(e.target.value) || 100 };
                      setLoyaltyConfig(next);
                      writeStorage(`lakbiz_loyalty_cfg_${scopeKey}`, next);
                    }}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-slate-500">Value / pt (LKR)</span>
                  <input
                    type="number"
                    min={0.1}
                    step={0.5}
                    value={loyaltyConfig.pointValueLkr}
                    onChange={(e) => {
                      const next = { ...loyaltyConfig, pointValueLkr: Number(e.target.value) || 1 };
                      setLoyaltyConfig(next);
                      writeStorage(`lakbiz_loyalty_cfg_${scopeKey}`, next);
                    }}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={handleSyncLoyaltyFromSales}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-700"
              >
                Sync Points from Completed Sales
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 md:col-span-2">
              <div className="text-xs font-semibold uppercase text-slate-500">Redeem Points</div>
              <div className="mt-3 grid gap-2 sm:grid-cols-4">
                <select
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm sm:col-span-2"
                >
                  <option value="">Select customer...</option>
                  {memberSummaries.map((m) => (
                    <option key={m.customer.id} value={m.customer.id}>
                      {m.label} — {m.available} pts ({m.tier.toUpperCase()})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  placeholder="Points"
                  value={redeemPointsInput}
                  onChange={(e) => setRedeemPointsInput(e.target.value)}
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                />
                <input
                  type="number"
                  min={1}
                  placeholder="Invoice LKR"
                  value={redeemInvoiceLkr}
                  onChange={(e) => setRedeemInvoiceLkr(e.target.value)}
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                <span>Min redemption: {loyaltyConfig.minRedeemPoints} pts · Expiry: {loyaltyConfig.expiryDays} days</span>
                <button
                  type="button"
                  onClick={handleRedeem}
                  className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Apply Redemption
                </button>
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">
                Loyalty Members ({memberSummaries.length})
              </div>
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Customer</th>
                    <th className="px-4 py-2">Tier</th>
                    <th className="px-4 py-2 text-right">Available</th>
                    <th className="px-4 py-2 text-center">Consent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {memberSummaries.slice(0, 25).map((m) => (
                    <tr key={m.customer.id}>
                      <td className="px-4 py-2 font-medium text-slate-900">{m.label}</td>
                      <td className="px-4 py-2">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold uppercase text-slate-700">
                          {m.tier}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-semibold text-teal-700">
                        {m.available} pts
                      </td>
                      <td className="px-4 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={m.consent}
                          onChange={(e) =>
                            saveConsent({ ...loyaltyConsent, [m.customer.id]: e.target.checked })
                          }
                          aria-label={`Notification consent for ${m.label}`}
                        />
                      </td>
                    </tr>
                  ))}
                  {memberSummaries.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                        No customers registered yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">
                Points Transaction History ({loyaltyLedger.length})
              </div>
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Type</th>
                    <th className="px-4 py-2">Note</th>
                    <th className="px-4 py-2 text-right">Points</th>
                    <th className="px-4 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loyaltyLedger.slice(0, 20).map((entry) => (
                    <tr key={entry.id}>
                      <td className="px-4 py-2 uppercase text-xs font-semibold text-slate-600">
                        {entry.type}
                      </td>
                      <td className="px-4 py-2 text-slate-700">{entry.note}</td>
                      <td
                        className={`px-4 py-2 text-right font-mono font-semibold ${
                          entry.points >= 0 ? "text-teal-700" : "text-rose-700"
                        }`}
                      >
                        {entry.points >= 0 ? `+${entry.points}` : entry.points}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {entry.type === "earn" && (
                          <button
                            type="button"
                            onClick={() => handleReverseEarn(entry)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-50"
                          >
                            Reverse
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {loyaltyLedger.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                        Click &ldquo;Sync Points from Completed Sales&rdquo; to populate loyalty history.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- TAB 2: HR & PAYROLL ---------------- */}
      {activeTab === "hr" && (
        <div className="space-y-4">
          {!canViewSalary && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <span>{t.salaryLocked}</span>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase text-slate-500">
                Add Employee Profile
              </div>
              <div className="mt-3 space-y-2 text-sm">
                <input
                  placeholder="Full name"
                  value={empName}
                  onChange={(e) => setEmpName(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    placeholder="Department"
                    value={empDept}
                    onChange={(e) => setEmpDept(e.target.value)}
                    className="rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                  <input
                    placeholder="Position"
                    value={empPosition}
                    onChange={(e) => setEmpPosition(e.target.value)}
                    className="rounded-md border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <input
                  placeholder="Branch"
                  value={empBranch}
                  onChange={(e) => setEmpBranch(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5"
                />
                {canViewSalary && (
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="number"
                      placeholder="Basic LKR"
                      value={empBasic}
                      onChange={(e) => setEmpBasic(e.target.value)}
                      className="rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                    />
                    <input
                      type="number"
                      placeholder="Allow. LKR"
                      value={empAllow}
                      onChange={(e) => setEmpAllow(e.target.value)}
                      className="rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                    />
                    <input
                      type="number"
                      placeholder="OT/hr LKR"
                      value={empOtRate}
                      onChange={(e) => setEmpOtRate(e.target.value)}
                      className="rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleAddEmployee}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-700"
                >
                  + Save Employee
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase text-slate-500">
                  Staff Roster, Attendance &amp; Payroll ({employees.length})
                </div>
                {canViewSalary && (
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <span>Payroll Period</span>
                    <input
                      type="month"
                      value={payrollPeriod}
                      onChange={(e) => setPayrollPeriod(e.target.value)}
                      className="rounded border border-slate-300 px-2 py-1 text-xs"
                    />
                  </label>
                )}
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Employee</th>
                      <th className="px-3 py-2">Dept / Branch</th>
                      {canViewSalary && <th className="px-3 py-2 text-right">Net Pay (Est.)</th>}
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {employees.map((emp) => {
                      const slip = canViewSalary
                        ? computePayslip({ employee: emp, periodLabel: payrollPeriod })
                        : null;
                      return (
                        <tr key={emp.id}>
                          <td className="px-3 py-2">
                            <div className="font-medium text-slate-900">{emp.fullName}</div>
                            <div className="text-xs text-slate-500">
                              {emp.employeeCode} · {emp.position}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-xs text-slate-600">
                            {emp.department} · {emp.branchName}
                          </td>
                          {canViewSalary && slip && (
                            <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">
                              {formatLkrFixed(slip.netPayLkr)}
                            </td>
                          )}
                          <td className="px-3 py-2 text-right space-x-1.5">
                            <button
                              type="button"
                              onClick={() => handleQuickCheckIn(emp)}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
                            >
                              In/Out
                            </button>
                            {canViewSalary && (
                              <button
                                type="button"
                                onClick={() => handlePrintPayslip(emp)}
                                className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100"
                              >
                                Payslip
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {employees.length === 0 && (
                      <tr>
                        <td colSpan={canViewSalary ? 4 : 3} className="px-3 py-6 text-center text-slate-400">
                          No employees added yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">Leave Requests</div>
              <div className="mt-3 grid gap-2 sm:grid-cols-4">
                <select
                  value={leaveEmpId}
                  onChange={(e) => setLeaveEmpId(e.target.value)}
                  className="rounded-md border border-slate-300 px-2 py-1.5 text-xs sm:col-span-2"
                >
                  <option value="">Employee...</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.fullName}
                    </option>
                  ))}
                </select>
                <select
                  value={leaveType}
                  onChange={(e) => setLeaveType(e.target.value as LeaveRequest["leaveType"])}
                  className="rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                >
                  <option value="casual">Casual</option>
                  <option value="annual">Annual</option>
                  <option value="medical">Medical</option>
                  <option value="unpaid">Unpaid</option>
                </select>
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={leaveDays}
                  onChange={(e) => setLeaveDays(e.target.value)}
                  className="rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                  placeholder="Days"
                />
              </div>
              <div className="mt-2 flex gap-2">
                <input
                  placeholder="Reason"
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  className="flex-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={handleCreateLeave}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Submit
                </button>
              </div>
              <div className="mt-3 space-y-2">
                {leaveRequests.slice(0, 8).map((lv) => {
                  const emp = employees.find((e) => e.id === lv.employeeId);
                  return (
                    <div
                      key={lv.id}
                      className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-slate-800">{emp?.fullName ?? "Staff"}</span>{" "}
                        · {lv.leaveType} ({lv.days}d) — {lv.reason}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {lv.status === "pending" && (orgRole === "owner" || orgRole === "manager") ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleLeaveDecision(lv.id, "approved")}
                              className="rounded bg-teal-600 px-2 py-0.5 text-white"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleLeaveDecision(lv.id, "rejected")}
                              className="rounded bg-rose-600 px-2 py-0.5 text-white"
                            >
                              Reject
                            </button>
                          </>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 uppercase font-semibold text-slate-600">
                            {lv.status}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">
                Recent Attendance Logs ({attendance.length})
              </div>
              <div className="mt-3 space-y-1.5 text-xs">
                {attendance.slice(0, 10).map((a) => {
                  const emp = employees.find((e) => e.id === a.employeeId);
                  return (
                    <div
                      key={a.id}
                      className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2"
                    >
                      <span className="font-medium text-slate-800">{emp?.fullName ?? a.employeeId}</span>
                      <span className="font-mono text-slate-600">
                        {a.date} · In {a.checkIn} {a.checkOut ? `· Out ${a.checkOut}` : ""}
                      </span>
                    </div>
                  );
                })}
                {attendance.length === 0 && (
                  <p className="py-6 text-center text-slate-400">No attendance logs yet.</p>
                )}
              </div>
              {canViewSalary && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (!employees[0]) return;
                      const adv: StaffAdvance = {
                        id: nextLocalId("adv"),
                        employeeId: employees[0].id,
                        amountLkr: 5000,
                        repaidLkr: 0,
                        issuedDate: new Date().toISOString().slice(0, 10),
                        note: "Salary advance",
                      };
                      saveAdvances([adv, ...advances]);
                      setNotice({ kind: "ok", text: `Recorded Rs. 5,000.00 advance for ${employees[0].fullName}.` });
                    }}
                    disabled={employees.length === 0}
                    className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    + Quick Rs. 5,000 Advance (First Staff)
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- TAB 3: MULTI-SECTOR COMMISSIONS ---------------- */}
      {activeTab === "commissions" && (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">Commission Rule</div>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <input
                  placeholder="Salesperson name"
                  value={ruleSalesperson}
                  onChange={(e) => setRuleSalesperson(e.target.value)}
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                />
                <select
                  value={ruleBasis}
                  onChange={(e) => setRuleBasis(e.target.value as CommissionBasis)}
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                >
                  <option value="sales_value">% of Sales Value</option>
                  <option value="approved_profit">% of Approved Profit</option>
                  <option value="collected_cash">% of Collected Cash</option>
                  <option value="product_fixed">Fixed LKR / Unit</option>
                </select>
                <input
                  type="number"
                  step={0.1}
                  placeholder="Rate"
                  value={ruleRate}
                  onChange={(e) => setRuleRate(e.target.value)}
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
              <button
                type="button"
                onClick={handleAddRule}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-teal-700"
              >
                + Add Rule
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">Record Commission Entry</div>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <select
                  value={entryRuleId}
                  onChange={(e) => setEntryRuleId(e.target.value)}
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                >
                  <option value="">Select rule...</option>
                  {rules.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.salespersonName} ({r.basis} · {r.rate})
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Invoice / Sale ID"
                  value={entrySaleId}
                  onChange={(e) => setEntrySaleId(e.target.value)}
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                />
                <input
                  type="number"
                  placeholder="Eligible base / qty"
                  value={entryBaseLkr}
                  onChange={(e) => setEntryBaseLkr(e.target.value)}
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
              <button
                type="button"
                onClick={handleRecordCommission}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Queue Commission
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">
              Commission Ledger ({commEntries.length})
            </div>
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Salesperson</th>
                  <th className="px-4 py-2">Sale Ref</th>
                  <th className="px-4 py-2">Basis</th>
                  <th className="px-4 py-2 text-right">Commission</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {commEntries.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2 font-medium text-slate-900">{c.salespersonName}</td>
                    <td className="px-4 py-2 font-mono text-xs text-slate-600">{c.saleId}</td>
                    <td className="px-4 py-2 text-xs text-slate-600">
                      {c.basis} ({c.rate})
                    </td>
                    <td
                      className={`px-4 py-2 text-right font-mono font-semibold ${
                        c.commissionAmountLkr >= 0 ? "text-teal-700" : "text-rose-700"
                      }`}
                    >
                      {formatLkrFixed(c.commissionAmountLkr)}
                    </td>
                    <td className="px-4 py-2 uppercase text-xs font-semibold text-slate-600">
                      {c.status}
                    </td>
                    <td className="px-4 py-2 text-right space-x-1">
                      {c.status === "pending" && orgRole === "owner" && (
                        <button
                          type="button"
                          onClick={() => handleAdvanceCommission(c.id, "approved")}
                          className="rounded bg-teal-600 px-2 py-0.5 text-xs text-white"
                        >
                          Approve
                        </button>
                      )}
                      {c.status === "approved" && orgRole === "owner" && (
                        <button
                          type="button"
                          onClick={() => handleAdvanceCommission(c.id, "paid")}
                          className="rounded bg-slate-900 px-2 py-0.5 text-xs text-white"
                        >
                          Mark Paid
                        </button>
                      )}
                      {c.status !== "reversed" && c.commissionAmountLkr > 0 && orgRole === "owner" && (
                        <button
                          type="button"
                          onClick={() => handleReverseCommission(c)}
                          className="rounded border border-slate-200 px-2 py-0.5 text-xs text-slate-600"
                        >
                          Return Adj.
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {commEntries.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                      No commission entries yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
