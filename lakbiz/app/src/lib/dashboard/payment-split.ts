import type { Sale } from "@/lib/store/types";

export interface PaymentSplitSummary {
  cashTotal: number;
  digitalTotal: number;
  chequeTotal: number;
  creditTotal: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Computes exact Cash vs Bank/Card (digital) totals across a list of sales,
 * properly splitting mixed/split-payment bills using authoritative `sale.tenders`
 * (or local `mixedCashMap` fallback for freshly recorded bills).
 * Never alters total sales revenue.
 */
export function computePaymentSplit(
  sales: Pick<Sale, "id" | "paymentMethod" | "total" | "creditAmount" | "tenders">[],
  mixedCashMap?: Record<string, number>,
): PaymentSplitSummary {
  let cashTotal = 0;
  let digitalTotal = 0;
  let chequeTotal = 0;
  let creditTotal = 0;

  for (const sale of sales) {
    if (Array.isArray(sale.tenders) && sale.tenders.length > 0) {
      for (const tender of sale.tenders) {
        const amt = Number(tender.amount) || 0;
        if (amt <= 0) continue;
        if (tender.kind === "cash") cashTotal += amt;
        else if (tender.kind === "card" || tender.kind === "bank_transfer") digitalTotal += amt;
        else if (tender.kind === "cheque") chequeTotal += amt;
        else if (tender.kind === "credit") creditTotal += amt;
      }
      continue;
    }

    if (sale.paymentMethod === "cash") {
      cashTotal += sale.total;
    } else if (sale.paymentMethod === "card" || sale.paymentMethod === "bank_transfer") {
      digitalTotal += sale.total;
    } else if (sale.paymentMethod === "cheque") {
      chequeTotal += sale.total;
    } else if (sale.paymentMethod === "credit") {
      creditTotal += sale.total;
    } else if (sale.paymentMethod === "mixed") {
      const creditPart = Math.max(0, Math.min(sale.total, Number(sale.creditAmount) || 0));
      const paidPart = Math.max(0, sale.total - creditPart);
      const recordedCash = Math.min(
        paidPart,
        Math.max(0, Number(mixedCashMap?.[sale.id]) || 0),
      );
      const digitalPart = Math.max(0, paidPart - recordedCash);
      cashTotal += recordedCash;
      digitalTotal += digitalPart;
      creditTotal += creditPart;
    }
  }

  return {
    cashTotal: round2(cashTotal),
    digitalTotal: round2(digitalTotal),
    chequeTotal: round2(chequeTotal),
    creditTotal: round2(creditTotal),
  };
}
