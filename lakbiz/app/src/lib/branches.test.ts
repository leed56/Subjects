import { describe, expect, it } from "vitest";
import {
  canAccessBranch,
  consolidateBranchSnapshots,
  createDefaultHeadOffice,
  formatBranchInvoiceNumber,
} from "./branches";

describe("Multi-Branch Architecture domain", () => {
  it("preserves single-shop head office default, formats branch invoice prefixes, and enforces branch access", () => {
    const ho = createDefaultHeadOffice("Sample Store");
    expect(ho.isHeadOffice).toBe(true);
    expect(formatBranchInvoiceNumber("KSL", 42)).toBe("KSL-00042");

    expect(canAccessBranch("owner", [], "branch-2")).toBe(true);
    expect(canAccessBranch("manager", ["branch-1"], "branch-1")).toBe(true);
    expect(canAccessBranch("manager", ["branch-1"], "branch-2")).toBe(false);
    expect(canAccessBranch("cashier", [], "head-office")).toBe(true);

    const consolidated = consolidateBranchSnapshots([
      { branchId: "ho", branchName: "Head Office", salesCount: 20, revenueLkr: 45000.5, expensesLkr: 5000, netContributionLkr: 40000.5 },
      { branchId: "b2", branchName: "Keselwatta", salesCount: 15, revenueLkr: 30000.25, expensesLkr: 3000, netContributionLkr: 27000.25 },
    ]);
    expect(consolidated).toEqual({
      totalSalesCount: 35,
      totalRevenueLkr: 75000.75,
      totalExpensesLkr: 8000,
      totalNetContributionLkr: 67000.75,
    });
  });
});
