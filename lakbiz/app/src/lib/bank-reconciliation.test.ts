import { describe, expect, it } from "vitest";
import {
  autoMatchBankStatement,
  parseBankStatementCsv,
  summarizeBankReconciliation,
  type BookLedgerEntry,
} from "./bank-reconciliation";

describe("Bank Statement CSV Import & Reconciliation", () => {
  it("parses debit/credit CSV statements, auto-matches by reference and date, and calculates reconciliation balance", () => {
    const csv = [
      "Date,Description,Reference,Debit,Credit,Balance",
      "2026-12-20,POS Card Settlement,SET-9001,,12500.50,112500.50",
      "2026-12-21,Supplier Cheque Cleared,CHQ-441,5000.00,,107500.50",
      "2026-12-22,Bank Monthly Fee,FEE-12,250.00,,107250.50",
    ].join("\n");

    const parsed = parseBankStatementCsv(csv);
    expect(parsed).toHaveLength(3);
    expect(parsed[0].amountLkr).toBe(12500.5);
    expect(parsed[1].amountLkr).toBe(-5000);
    expect(parsed[2].amountLkr).toBe(-250);

    const bookEntries: BookLedgerEntry[] = [
      { id: "bk-1", date: "2026-12-20", description: "Card Sale", reference: "SET-9001", amountLkr: 12500.5, source: "sale" },
      { id: "bk-2", date: "2026-12-20", description: "Supplier Cheque", reference: "CHQ-441", amountLkr: -5000, source: "cheque" },
    ];

    const matched = autoMatchBankStatement(parsed, bookEntries);
    expect(matched[0].matchStatus).toBe("auto_matched");
    expect(matched[0].matchedBookEntryId).toBe("bk-1");
    expect(matched[1].matchStatus).toBe("auto_matched");
    expect(matched[1].matchedBookEntryId).toBe("bk-2");
    expect(matched[2].matchStatus).toBe("unmatched");

    const summary = summarizeBankReconciliation(matched, bookEntries);
    expect(summary.matchedCount).toBe(2);
    expect(summary.unmatchedCount).toBe(1);
    expect(summary.unmatchedStatementLkr).toBe(-250);
    expect(summary.reconciliationDifferenceLkr).toBe(-250);
    expect(summary.isBalanced).toBe(false);
  });
});
