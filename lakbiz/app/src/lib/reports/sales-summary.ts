import { computePaymentSplit, type PaymentSplitSummary } from "@/lib/dashboard/payment-split";
import type { Sale } from "@/lib/store/types";

export type SummarySale = Pick<
  Sale,
  "id" | "date" | "total" | "profit" | "paymentMethod" | "creditAmount" | "tenders"
>;

export type PaymentKind = "cash" | "digital" | "cheque" | "credit";

export interface PaymentMixRow {
  kind: PaymentKind;
  amount: number;
  /** Share of total tendered amount, 0-100 (one decimal). */
  pct: number;
  /** Bills that include at least one tender of this kind (split bills count in each). */
  bills: number;
}

export interface SalesSummary {
  total: number;
  profit: number;
  bills: number;
  avgBill: number;
  mix: PaymentMixRow[];
}

export interface DailyRow extends PaymentSplitSummary {
  /** Sri Lanka calendar day, YYYY-MM-DD. */
  day: string;
  total: number;
  profit: number;
  bills: number;
}

const SL_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const KINDS: PaymentKind[] = ["cash", "digital", "cheque", "credit"];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Calendar day in Sri Lanka time (UTC+5:30) so late-night sales land on the right day. */
export function slDayKey(iso: string): string {
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return String(iso).slice(0, 10);
  return new Date(ms + SL_OFFSET_MS).toISOString().slice(0, 10);
}

function amountFor(split: PaymentSplitSummary, kind: PaymentKind): number {
  switch (kind) {
    case "cash": return split.cashTotal;
    case "digital": return split.digitalTotal;
    case "cheque": return split.chequeTotal;
    case "credit": return split.creditTotal;
  }
}

export function summarizeSales(
  sales: SummarySale[],
  mixedCashMap?: Record<string, number>,
): SalesSummary {
  const split = computePaymentSplit(sales, mixedCashMap);
  const billCounts: Record<PaymentKind, number> = { cash: 0, digital: 0, cheque: 0, credit: 0 };
  for (const sale of sales) {
    const one = computePaymentSplit([sale], mixedCashMap);
    for (const kind of KINDS) if (amountFor(one, kind) > 0) billCounts[kind] += 1;
  }
  const tendered = KINDS.reduce((sum, kind) => sum + amountFor(split, kind), 0);
  const total = round2(sales.reduce((sum, sale) => sum + sale.total, 0));
  const profit = round2(sales.reduce((sum, sale) => sum + sale.profit, 0));
  return {
    total,
    profit,
    bills: sales.length,
    avgBill: sales.length ? round2(total / sales.length) : 0,
    mix: KINDS.map((kind) => {
      const amount = amountFor(split, kind);
      return {
        kind,
        amount,
        pct: tendered > 0 ? Math.round((amount / tendered) * 1000) / 10 : 0,
        bills: billCounts[kind],
      };
    }),
  };
}

/** One row per Sri Lanka day, newest first, each with its own payment split. */
export function groupSalesByDay(
  sales: SummarySale[],
  mixedCashMap?: Record<string, number>,
): DailyRow[] {
  const byDay = new Map<string, SummarySale[]>();
  for (const sale of sales) {
    const key = slDayKey(sale.date);
    const list = byDay.get(key);
    if (list) list.push(sale);
    else byDay.set(key, [sale]);
  }
  return [...byDay.entries()]
    .map(([day, list]) => ({
      day,
      ...computePaymentSplit(list, mixedCashMap),
      total: round2(list.reduce((sum, sale) => sum + sale.total, 0)),
      profit: round2(list.reduce((sum, sale) => sum + sale.profit, 0)),
      bills: list.length,
    }))
    .sort((a, b) => b.day.localeCompare(a.day));
}
