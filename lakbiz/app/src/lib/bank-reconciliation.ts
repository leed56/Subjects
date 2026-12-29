import { fromMinorUnits, toMinorUnits } from "@/lib/format";

export type BankStatementLine = {
  id: string;
  date: string; // YYYY-MM-DD
  description: string;
  reference: string;
  /** Positive = deposit/credit into bank; Negative = withdrawal/debit from bank */
  amountLkr: number;
  runningBalanceLkr?: number;
  matchedBookEntryId?: string;
  matchStatus: "unmatched" | "auto_matched" | "manual_matched" | "excluded";
  note?: string;
};

export type BookLedgerEntry = {
  id: string;
  date: string;
  description: string;
  reference: string;
  amountLkr: number;
  source: "sale" | "customer_payment" | "cheque" | "expense" | "transfer";
};

export type BankReconciliationSummary = {
  statementLineCount: number;
  matchedCount: number;
  unmatchedCount: number;
  statementNetLkr: number;
  matchedTotalLkr: number;
  unmatchedStatementLkr: number;
  bookTotalLkr: number;
  reconciliationDifferenceLkr: number;
  isBalanced: boolean;
};

/**
 * Parses a standard bank statement CSV (headers: Date, Description, Reference, Debit, Credit, Amount, Balance).
 * Supports either separate Debit/Credit columns or a single signed Amount column.
 */
export function parseBankStatementCsv(csvText: string): BankStatementLine[] {
  const rawLines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (rawLines.length < 2) return [];

  const splitRow = (row: string): string[] => {
    const cells: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        cells.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  };

  const headers = splitRow(rawLines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const idxDate = headers.findIndex((h) => h.includes("date"));
  const idxDesc = headers.findIndex((h) => h.includes("desc") || h.includes("particular") || h.includes("narration"));
  const idxRef = headers.findIndex((h) => h.includes("ref") || h.includes("cheque") || h.includes("chq"));
  const idxDebit = headers.findIndex((h) => h.includes("debit") || h.includes("withdraw") || h === "dr");
  const idxCredit = headers.findIndex((h) => h.includes("credit") || h.includes("deposit") || h === "cr");
  const idxAmount = headers.findIndex((h) => h === "amount" || h.includes("amount"));
  const idxBalance = headers.findIndex((h) => h.includes("balance"));

  const parseNum = (raw: string | undefined): number => {
    if (!raw) return 0;
    const cleaned = raw.replace(/[^0-9.\-]/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? fromMinorUnits(toMinorUnits(n)) : 0;
  };

  const result: BankStatementLine[] = [];
  for (let i = 1; i < rawLines.length; i++) {
    const cols = splitRow(rawLines[i]);
    const date = (idxDate >= 0 ? cols[idxDate] : cols[0]) || "";
    const description = (idxDesc >= 0 ? cols[idxDesc] : cols[1]) || "Bank entry";
    const reference = (idxRef >= 0 ? cols[idxRef] : "") || "";

    let amountLkr = 0;
    if (idxDebit >= 0 || idxCredit >= 0) {
      const dr = idxDebit >= 0 ? Math.abs(parseNum(cols[idxDebit])) : 0;
      const cr = idxCredit >= 0 ? Math.abs(parseNum(cols[idxCredit])) : 0;
      amountLkr = fromMinorUnits(toMinorUnits(cr) - toMinorUnits(dr));
    } else if (idxAmount >= 0) {
      amountLkr = parseNum(cols[idxAmount]);
    }

    if (!date && amountLkr === 0) continue;
    const runningBalanceLkr = idxBalance >= 0 && cols[idxBalance] ? parseNum(cols[idxBalance]) : undefined;

    result.push({
      id: `stmt-${i}`,
      date,
      description,
      reference,
      amountLkr,
      runningBalanceLkr,
      matchStatus: "unmatched",
    });
  }
  return result;
}

function daysBetween(isoA: string, isoB: string): number {
  const a = Date.parse(isoA);
  const b = Date.parse(isoB);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999;
  return Math.abs(a - b) / 86_400_000;
}

/**
 * Deterministically auto-matches statement lines to LakBiz book entries using
 * exact minor-unit amount equality + reference match or date proximity (<= 5 days).
 */
export function autoMatchBankStatement(
  statementLines: BankStatementLine[],
  bookEntries: BookLedgerEntry[],
  maxDateDiffDays = 5,
): BankStatementLine[] {
  const usedBookIds = new Set<string>(
    statementLines
      .filter((s) => s.matchedBookEntryId)
      .map((s) => s.matchedBookEntryId!),
  );

  return statementLines.map((line) => {
    if (line.matchStatus !== "unmatched") return line;
    const lineMinor = toMinorUnits(line.amountLkr);
    const normRef = line.reference.trim().toLowerCase();

    // Priority 1: exact amount + matching non-empty reference
    let candidate = bookEntries.find(
      (b) =>
        !usedBookIds.has(b.id) &&
        toMinorUnits(b.amountLkr) === lineMinor &&
        normRef.length > 0 &&
        b.reference.trim().toLowerCase() === normRef,
    );

    // Priority 2: exact amount + within date window
    if (!candidate) {
      candidate = bookEntries.find(
        (b) =>
          !usedBookIds.has(b.id) &&
          toMinorUnits(b.amountLkr) === lineMinor &&
          daysBetween(line.date, b.date) <= maxDateDiffDays,
      );
    }

    if (!candidate) return line;
    usedBookIds.add(candidate.id);
    return {
      ...line,
      matchedBookEntryId: candidate.id,
      matchStatus: "auto_matched",
    };
  });
}

export function summarizeBankReconciliation(
  statementLines: BankStatementLine[],
  bookEntries: BookLedgerEntry[],
): BankReconciliationSummary {
  let stmtNetMinor = 0;
  let matchedMinor = 0;
  let unmatchedMinor = 0;
  let matchedCount = 0;
  let unmatchedCount = 0;

  for (const s of statementLines) {
    if (s.matchStatus === "excluded") continue;
    const m = toMinorUnits(s.amountLkr);
    stmtNetMinor += m;
    if (s.matchStatus === "auto_matched" || s.matchStatus === "manual_matched") {
      matchedCount++;
      matchedMinor += m;
    } else {
      unmatchedCount++;
      unmatchedMinor += m;
    }
  }

  const bookMinor = bookEntries.reduce((acc, b) => acc + toMinorUnits(b.amountLkr), 0);
  const diffMinor = stmtNetMinor - bookMinor;

  return {
    statementLineCount: statementLines.length,
    matchedCount,
    unmatchedCount,
    statementNetLkr: fromMinorUnits(stmtNetMinor),
    matchedTotalLkr: fromMinorUnits(matchedMinor),
    unmatchedStatementLkr: fromMinorUnits(unmatchedMinor),
    bookTotalLkr: fromMinorUnits(bookMinor),
    reconciliationDifferenceLkr: fromMinorUnits(diffMinor),
    isBalanced: diffMinor === 0 && unmatchedCount === 0,
  };
}
