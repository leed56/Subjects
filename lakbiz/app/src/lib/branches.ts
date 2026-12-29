import { fromMinorUnits, toMinorUnits } from "@/lib/format";

export type BranchRecord = {
  id: string;
  code: string;
  name: string;
  isHeadOffice: boolean;
  address?: string;
  phone?: string;
  invoicePrefix: string;
  managerName?: string;
  active: boolean;
};

export type BranchSalesSnapshot = {
  branchId: string;
  branchName: string;
  salesCount: number;
  revenueLkr: number;
  expensesLkr: number;
  netContributionLkr: number;
};

export function createDefaultHeadOffice(orgName: string): BranchRecord {
  return {
    id: "head-office",
    code: "HO",
    name: `${orgName || "Main Shop"} (Head Office)`,
    isHeadOffice: true,
    invoicePrefix: "INV",
    active: true,
  };
}

export function formatBranchInvoiceNumber(prefix: string, sequence: number): string {
  const clean = (prefix || "INV").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
  return `${clean}-${String(Math.max(1, Math.floor(sequence))).padStart(5, "0")}`;
}

export function canAccessBranch(
  orgRole: string | null | undefined,
  assignedBranchIds: string[],
  targetBranchId: string,
): boolean {
  // Owners have consolidated access across head office and all branches.
  if (orgRole === "owner") return true;
  if (assignedBranchIds.length === 0) return targetBranchId === "head-office";
  return assignedBranchIds.includes(targetBranchId);
}

export function consolidateBranchSnapshots(
  snapshots: BranchSalesSnapshot[],
): {
  totalSalesCount: number;
  totalRevenueLkr: number;
  totalExpensesLkr: number;
  totalNetContributionLkr: number;
} {
  let salesCount = 0;
  let revMinor = 0;
  let expMinor = 0;
  for (const s of snapshots) {
    salesCount += s.salesCount;
    revMinor += toMinorUnits(s.revenueLkr);
    expMinor += toMinorUnits(s.expensesLkr);
  }
  return {
    totalSalesCount: salesCount,
    totalRevenueLkr: fromMinorUnits(revMinor),
    totalExpensesLkr: fromMinorUnits(expMinor),
    totalNetContributionLkr: fromMinorUnits(revMinor - expMinor),
  };
}
