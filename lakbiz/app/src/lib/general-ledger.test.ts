import { describe, expect, it } from "vitest";
import {
  buildFinancialStatements,
  validateJournalDraft,
  type TrialBalanceRow,
} from "./general-ledger";

describe("general ledger engine & financial statements", () => {
  it("validates balanced double-entry journal drafts and rejects unbalanced entries", () => {
    const unbalanced = validateJournalDraft("Cash deposit", "2026-12-29", [
      { accountCode: "1010", debitLkr: 1000, creditLkr: "" },
      { accountCode: "1000", debitLkr: "", creditLkr: 950 },
    ]);
    expect(unbalanced.ok).toBe(false);

    const bothSides = validateJournalDraft("Invalid line", "2026-12-29", [
      { accountCode: "1010", debitLkr: 100, creditLkr: 100 },
      { accountCode: "1000", debitLkr: 100, creditLkr: "" },
    ]);
    expect(bothSides.ok).toBe(false);

    const balanced = validateJournalDraft("Bank deposit", "2026-12-29", [
      { accountCode: "1010", debitLkr: 1500.5, creditLkr: "" },
      { accountCode: "1000", debitLkr: "", creditLkr: 1500.5 },
    ]);
    expect(balanced).toEqual({
      ok: true,
      totalMinor: 150050,
      lines: [
        { accountCode: "1010", debitMinor: 150050, creditMinor: 0 },
        { accountCode: "1000", debitMinor: 0, creditMinor: 150050 },
      ],
    });
  });

  it("derives balanced P&L (distinguishing Gross vs Net Profit) and Balance Sheet from Trial Balance", () => {
    // Opening equity 100,000 -> Cash 100,000
    // Cash sale 50,000 -> Cash +50,000, Revenue +50,000
    // COGS 30,000 -> COGS +30,000, Inventory -30,000 (assuming inventory bought for 40,000 cash -> Cash -40,000, Inv +40,000 -> net Inv 10,000, Cash 110,000)
    // Operating expense 5,000 -> Expense +5,000, Cash -5,000 -> net Cash 105,000
    const rows: TrialBalanceRow[] = [
      { accountId: "1", code: "1000", name: "Cash", kind: "asset", debitMinor: 10500000, creditMinor: 0 },
      { accountId: "2", code: "1200", name: "Inventory", kind: "asset", debitMinor: 1000000, creditMinor: 0 },
      { accountId: "3", code: "3000", name: "Opening equity", kind: "equity", debitMinor: 0, creditMinor: 10000000 },
      { accountId: "4", code: "4000", name: "Sales revenue", kind: "income", debitMinor: 0, creditMinor: 5000000 },
      { accountId: "5", code: "5000", name: "Cost of goods sold", kind: "expense", debitMinor: 3000000, creditMinor: 0 },
      { accountId: "6", code: "5200", name: "Operating expenses", kind: "expense", debitMinor: 500000, creditMinor: 0 },
    ];

    const statements = buildFinancialStatements(rows);
    expect(statements.trialBalance.balanced).toBe(true);
    expect(statements.trialBalance.totalDebitMinor).toBe(15000000);
    expect(statements.profitAndLoss.revenueMinor).toBe(5000000);
    expect(statements.profitAndLoss.cogsMinor).toBe(3000000);
    expect(statements.profitAndLoss.grossProfitMinor).toBe(2000000); // Rs. 20,000.00
    expect(statements.profitAndLoss.operatingExpensesMinor).toBe(500000); // Rs. 5,000.00
    expect(statements.profitAndLoss.netProfitMinor).toBe(1500000); // Rs. 15,000.00 (distinct from Gross Profit!)
    expect(statements.balanceSheet.totalAssetsMinor).toBe(11500000); // Rs. 115,000.00
    expect(statements.balanceSheet.totalLiabilitiesAndEquityMinor).toBe(11500000);
    expect(statements.balanceSheet.balanced).toBe(true);
  });
});
