import { toMinorUnits } from "@/lib/format";

export type LedgerAccountKind = "asset" | "liability" | "equity" | "income" | "expense";

export interface LedgerAccount {
  id: string;
  code: string;
  name: string;
  kind: LedgerAccountKind;
}

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  kind: LedgerAccountKind;
  debitMinor: number;
  creditMinor: number;
}

export interface JournalLineDraft {
  accountCode: string;
  debitLkr: number | "";
  creditLkr: number | "";
}

export interface NormalizedJournalLine {
  accountCode: string;
  debitMinor: number;
  creditMinor: number;
}

export interface JournalBatchSummary {
  id: string;
  sourceKey: string;
  journalDate: string;
  memo: string;
  currency: string;
  status: string;
  createdAt: string;
}

export interface FinancialStatements {
  trialBalance: {
    rows: TrialBalanceRow[];
    totalDebitMinor: number;
    totalCreditMinor: number;
    balanced: boolean;
  };
  profitAndLoss: {
    revenueMinor: number;
    cogsMinor: number;
    grossProfitMinor: number;
    operatingExpensesMinor: number;
    netProfitMinor: number;
    incomeRows: Array<{ code: string; name: string; amountMinor: number }>;
    expenseRows: Array<{ code: string; name: string; amountMinor: number }>;
  };
  balanceSheet: {
    assetRows: Array<{ code: string; name: string; amountMinor: number }>;
    liabilityRows: Array<{ code: string; name: string; amountMinor: number }>;
    equityRows: Array<{ code: string; name: string; amountMinor: number }>;
    totalAssetsMinor: number;
    totalLiabilitiesMinor: number;
    totalEquityMinor: number;
    retainedNetProfitMinor: number;
    totalLiabilitiesAndEquityMinor: number;
    balanced: boolean;
  };
}

export function validateJournalDraft(
  memo: string,
  date: string,
  lines: JournalLineDraft[],
): { ok: true; lines: NormalizedJournalLine[]; totalMinor: number } | { ok: false; error: string } {
  const cleanMemo = memo.trim();
  if (!cleanMemo || cleanMemo.length > 500) {
    return { ok: false, error: "Enter a journal memo (1 to 500 characters)." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false, error: "Select a valid journal date." };
  }
  if (lines.length < 2 || lines.length > 200) {
    return { ok: false, error: "A journal entry requires between 2 and 200 lines." };
  }

  const normalized: NormalizedJournalLine[] = [];
  let totalDebit = 0;
  let totalCredit = 0;

  for (const line of lines) {
    if (!line.accountCode.trim()) {
      return { ok: false, error: "Select an account for every journal line." };
    }
    const dVal = line.debitLkr === "" ? 0 : Number(line.debitLkr);
    const cVal = line.creditLkr === "" ? 0 : Number(line.creditLkr);
    if (!Number.isFinite(dVal) || !Number.isFinite(cVal) || dVal < 0 || cVal < 0) {
      return { ok: false, error: "Debit and credit amounts must be non-negative numbers." };
    }
    const debitMinor = toMinorUnits(dVal);
    const creditMinor = toMinorUnits(cVal);
    if (debitMinor === 0 && creditMinor === 0) {
      return { ok: false, error: "Each journal line must have a debit or credit amount." };
    }
    if (debitMinor > 0 && creditMinor > 0) {
      return { ok: false, error: "A single journal line cannot have both a debit and a credit." };
    }
    totalDebit += debitMinor;
    totalCredit += creditMinor;
    normalized.push({ accountCode: line.accountCode.trim(), debitMinor, creditMinor });
  }

  if (totalDebit <= 0 || totalDebit !== totalCredit) {
    return { ok: false, error: "Journal entry is not balanced: total debits must equal total credits." };
  }

  return { ok: true, lines: normalized, totalMinor: totalDebit };
}

/**
 * Deterministically derives Trial Balance, Profit & Loss (distinguishing Gross
 * Profit vs Net Profit), and Balance Sheet from posted general ledger balances.
 */
export function buildFinancialStatements(rows: TrialBalanceRow[]): FinancialStatements {
  const totalDebitMinor = rows.reduce((sum, r) => sum + Math.round(r.debitMinor), 0);
  const totalCreditMinor = rows.reduce((sum, r) => sum + Math.round(r.creditMinor), 0);

  const incomeRows: Array<{ code: string; name: string; amountMinor: number }> = [];
  const expenseRows: Array<{ code: string; name: string; amountMinor: number }> = [];
  const assetRows: Array<{ code: string; name: string; amountMinor: number }> = [];
  const liabilityRows: Array<{ code: string; name: string; amountMinor: number }> = [];
  const equityRows: Array<{ code: string; name: string; amountMinor: number }> = [];

  let revenueMinor = 0;
  let cogsMinor = 0;
  let operatingExpensesMinor = 0;
  let totalAssetsMinor = 0;
  let totalLiabilitiesMinor = 0;
  let totalEquityMinor = 0;

  for (const row of rows) {
    const debit = Math.round(row.debitMinor);
    const credit = Math.round(row.creditMinor);

    switch (row.kind) {
      case "income": {
        const net = credit - debit;
        revenueMinor += net;
        incomeRows.push({ code: row.code, name: row.name, amountMinor: net });
        break;
      }
      case "expense": {
        const net = debit - credit;
        if (row.code === "5000") {
          cogsMinor += net;
        } else {
          operatingExpensesMinor += net;
        }
        expenseRows.push({ code: row.code, name: row.name, amountMinor: net });
        break;
      }
      case "asset": {
        const net = debit - credit;
        totalAssetsMinor += net;
        assetRows.push({ code: row.code, name: row.name, amountMinor: net });
        break;
      }
      case "liability": {
        const net = credit - debit;
        totalLiabilitiesMinor += net;
        liabilityRows.push({ code: row.code, name: row.name, amountMinor: net });
        break;
      }
      case "equity": {
        const net = credit - debit;
        totalEquityMinor += net;
        equityRows.push({ code: row.code, name: row.name, amountMinor: net });
        break;
      }
    }
  }

  const grossProfitMinor = revenueMinor - cogsMinor;
  const netProfitMinor = grossProfitMinor - operatingExpensesMinor;
  const totalLiabilitiesAndEquityMinor = totalLiabilitiesMinor + totalEquityMinor + netProfitMinor;

  return {
    trialBalance: {
      rows,
      totalDebitMinor,
      totalCreditMinor,
      balanced: totalDebitMinor === totalCreditMinor,
    },
    profitAndLoss: {
      revenueMinor,
      cogsMinor,
      grossProfitMinor,
      operatingExpensesMinor,
      netProfitMinor,
      incomeRows,
      expenseRows,
    },
    balanceSheet: {
      assetRows,
      liabilityRows,
      equityRows,
      totalAssetsMinor,
      totalLiabilitiesMinor,
      totalEquityMinor,
      retainedNetProfitMinor: netProfitMinor,
      totalLiabilitiesAndEquityMinor,
      balanced: totalAssetsMinor === totalLiabilitiesAndEquityMinor,
    },
  };
}
