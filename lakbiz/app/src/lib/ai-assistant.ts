import { formatLkrFixed, fromMinorUnits, toMinorUnits } from "@/lib/format";
import type { Customer, Sale } from "@/lib/store/types";
import type { Product } from "@/lib/types";

export type AssistantExpense = {
  id: string;
  date: string;
  amount: number;
  category?: string;
};

export type AssistantQueryContext = {
  orgRole: string | null | undefined;
  products: Product[];
  sales: Sale[];
  customers: Customer[];
  expenses: AssistantExpense[];
  now?: Date;
};

export type AssistantAnswer = {
  intent:
    | "sales_today"
    | "net_profit_last_month"
    | "fast_movers"
    | "reorder"
    | "overdue_debts"
    | "expiring_stock"
    | "slow_movers"
    | "unusual_transactions"
    | "summary";
  title: string;
  summary: string;
  metrics: Array<{ label: string; value: string }>;
  rows: Array<{ col1: string; col2: string; col3: string }>;
  restricted?: boolean;
};

function canViewProfit(role: string | null | undefined): boolean {
  return role === "owner";
}

export function answerBusinessQuestion(
  rawQuery: string,
  ctx: AssistantQueryContext,
): AssistantAnswer {
  const q = rawQuery.trim().toLowerCase();
  const now = ctx.now ?? new Date();
  const todayPrefix = now.toISOString().slice(0, 10);
  const completedSales = ctx.sales.filter((s) => Number(s.total ?? 0) >= 0);

  // 1. Net profit last month (strictly owner-only)
  if (q.includes("profit") || q.includes("net") || q.includes("margin") || q.includes("ලාභ") || q.includes("லாபம்")) {
    if (!canViewProfit(ctx.orgRole)) {
      return {
        intent: "net_profit_last_month",
        title: "Net Profit — Restricted",
        summary: "Cost of goods sold and net profit figures are restricted to Organization Owners.",
        metrics: [],
        rows: [],
        restricted: true,
      };
    }
    const prevMonthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const prevPrefix = prevMonthDate.toISOString().slice(0, 7);
    const monthSales = completedSales.filter((s) => (s.date ?? "").startsWith(prevPrefix));
    const monthExpenses = ctx.expenses.filter((e) => (e.date ?? "").startsWith(prevPrefix));

    let revenueMinor = 0;
    let cogsMinor = 0;
    for (const s of monthSales) {
      revenueMinor += toMinorUnits(Number(s.total ?? 0));
      for (const line of s.lines ?? []) {
        const buy = Number(line.buyPrice ?? 0);
        cogsMinor += Math.round(Number(line.qty ?? 0) * toMinorUnits(buy));
      }
    }
    const expenseMinor = monthExpenses.reduce((acc, e) => acc + toMinorUnits(Number(e.amount ?? 0)), 0);
    const grossProfitMinor = revenueMinor - cogsMinor;
    const netProfitMinor = grossProfitMinor - expenseMinor;

    return {
      intent: "net_profit_last_month",
      title: `Net Profit Breakdown (${prevPrefix})`,
      summary: `Deterministic calculation from ${monthSales.length} completed sale(s) and ${monthExpenses.length} expense record(s). Gross profit and net profit are strictly separated.`,
      metrics: [
        { label: "Sales Revenue", value: formatLkrFixed(fromMinorUnits(revenueMinor)) },
        { label: "Cost of Goods Sold", value: formatLkrFixed(fromMinorUnits(cogsMinor)) },
        { label: "Gross Profit", value: formatLkrFixed(fromMinorUnits(grossProfitMinor)) },
        { label: "Operating Expenses", value: formatLkrFixed(fromMinorUnits(expenseMinor)) },
        { label: "Actual Net Profit", value: formatLkrFixed(fromMinorUnits(netProfitMinor)) },
      ],
      rows: [],
    };
  }

  // 2. Sales today
  if (q.includes("today") || q.includes("sell") || q.includes("අද") || q.includes("இன்று")) {
    const todaySales = completedSales.filter((s) => (s.date ?? "").startsWith(todayPrefix));
    const totalMinor = todaySales.reduce((acc, s) => acc + toMinorUnits(Number(s.total ?? 0)), 0);
    const avgMinor = todaySales.length > 0 ? Math.round(totalMinor / todaySales.length) : 0;
    return {
      intent: "sales_today",
      title: `Today's Sales (${todayPrefix})`,
      summary: `Recorded ${todaySales.length} completed sale(s) totalling ${formatLkrFixed(fromMinorUnits(totalMinor))}.`,
      metrics: [
        { label: "Total Sales", value: formatLkrFixed(fromMinorUnits(totalMinor)) },
        { label: "Completed Bills", value: String(todaySales.length) },
        { label: "Average Bill", value: formatLkrFixed(fromMinorUnits(avgMinor)) },
      ],
      rows: todaySales.slice(0, 8).map((s) => ({
        col1: s.billNo ?? s.id,
        col2: s.paymentMethod,
        col3: formatLkrFixed(Number(s.total ?? 0)),
      })),
    };
  }

  // 3. Reorder recommendations
  if (q.includes("reorder") || q.includes("low stock") || q.includes("shortage") || q.includes("අඩු තොග") || q.includes("குறைந்த")) {
    const lowStock = ctx.products
      .filter((p) => p.active !== false && Number(p.stockQty ?? 0) <= Number(p.reorderLevel ?? 5))
      .sort((a, b) => Number(a.stockQty ?? 0) - Number(b.stockQty ?? 0));

    return {
      intent: "reorder",
      title: "Reorder Recommendations",
      summary: `${lowStock.length} active product(s) are at or below their reorder threshold.`,
      metrics: [
        { label: "Items to Reorder", value: String(lowStock.length) },
        {
          label: "Out of Stock",
          value: String(lowStock.filter((p) => Number(p.stockQty ?? 0) <= 0).length),
        },
      ],
      rows: lowStock.slice(0, 12).map((p) => {
        const thresh = Number(p.reorderLevel ?? 5);
        const suggested = Math.max(1, Math.ceil(thresh * 2 - Number(p.stockQty ?? 0)));
        return {
          col1: p.name,
          col2: `Stock: ${p.stockQty} (Min ${thresh})`,
          col3: `Order ${suggested}`,
        };
      }),
    };
  }

  // 4. Overdue / outstanding customer debts
  if (q.includes("debt") || q.includes("overdue") || q.includes("credit") || q.includes("owe") || q.includes("ණය") || q.includes("கடன்")) {
    const debtors = ctx.customers
      .filter((c) => Number(c.creditBalance ?? 0) > 0)
      .sort((a, b) => Number(b.creditBalance ?? 0) - Number(a.creditBalance ?? 0));
    const totalMinor = debtors.reduce((acc, c) => acc + toMinorUnits(Number(c.creditBalance ?? 0)), 0);

    return {
      intent: "overdue_debts",
      title: "Customer Outstanding & Credit Debts",
      summary: `${debtors.length} customer(s) carry an outstanding balance totalling ${formatLkrFixed(fromMinorUnits(totalMinor))}.`,
      metrics: [
        { label: "Total Receivable", value: formatLkrFixed(fromMinorUnits(totalMinor)) },
        { label: "Customers with Due", value: String(debtors.length) },
      ],
      rows: debtors.slice(0, 12).map((c) => ({
        col1: c.name,
        col2: c.phone || "No phone",
        col3: formatLkrFixed(Number(c.creditBalance ?? 0)),
      })),
    };
  }

  // 5. Expiring stock
  if (q.includes("expir") || q.includes("කල් ඉකුත්") || q.includes("காலாவதி")) {
    const cutoffMs = now.getTime() + 60 * 86_400_000;
    const expiring = ctx.products
      .filter((p) => {
        const raw = p.customFields?.expiryDate;
        if (typeof raw !== "string" || !raw) return false;
        const ts = Date.parse(raw);
        return Number.isFinite(ts) && ts <= cutoffMs;
      })
      .sort((a, b) => Date.parse(String(a.customFields?.expiryDate)) - Date.parse(String(b.customFields?.expiryDate)));

    return {
      intent: "expiring_stock",
      title: "Products Approaching Expiry (Next 60 Days)",
      summary: `Found ${expiring.length} product(s) expired or expiring within 60 days.`,
      metrics: [{ label: "At-Risk SKUs", value: String(expiring.length) }],
      rows: expiring.slice(0, 12).map((p) => ({
        col1: p.name,
        col2: `Exp: ${String(p.customFields?.expiryDate)}`,
        col3: `Qty: ${p.stockQty}`,
      })),
    };
  }

  // 6. Fast movers
  if (q.includes("fast") || q.includes("top") || q.includes("best") || q.includes("වැඩිපුර") || q.includes("வேகமாக")) {
    const qtyByProd = new Map<string, { name: string; qty: number; revMinor: number }>();
    for (const s of completedSales) {
      for (const line of s.lines ?? []) {
        const prev = qtyByProd.get(line.productId) ?? { name: line.productName, qty: 0, revMinor: 0 };
        prev.qty += Number(line.qty ?? 0);
        prev.revMinor += Math.round(Number(line.qty ?? 0) * toMinorUnits(Number(line.unitPrice ?? 0)));
        qtyByProd.set(line.productId, prev);
      }
    }
    const ranked = Array.from(qtyByProd.values()).sort((a, b) => b.revMinor - a.revMinor);
    return {
      intent: "fast_movers",
      title: "Fastest-Selling Products",
      summary: `Top ${Math.min(10, ranked.length)} products ranked by completed sales revenue.`,
      metrics: [{ label: "Unique Products Sold", value: String(ranked.length) }],
      rows: ranked.slice(0, 10).map((r) => ({
        col1: r.name,
        col2: `${r.qty} sold`,
        col3: formatLkrFixed(fromMinorUnits(r.revMinor)),
      })),
    };
  }

  // 7. Unusual transactions (outlier > 3x average bill)
  if (q.includes("unusual") || q.includes("anomaly") || q.includes("outlier")) {
    const totalMinor = completedSales.reduce((acc, s) => acc + toMinorUnits(Number(s.total ?? 0)), 0);
    const avgMinor = completedSales.length > 0 ? totalMinor / completedSales.length : 0;
    const threshold = avgMinor * 3;
    const outliers = completedSales.filter(
      (s) => threshold > 0 && toMinorUnits(Number(s.total ?? 0)) >= threshold,
    );
    return {
      intent: "unusual_transactions",
      title: "Unusual Transaction Detection",
      summary: `Flagged ${outliers.length} bill(s) exceeding 3× your average bill value (${formatLkrFixed(fromMinorUnits(Math.round(avgMinor)))}).`,
      metrics: [{ label: "Flagged Bills", value: String(outliers.length) }],
      rows: outliers.slice(0, 10).map((s) => ({
        col1: s.billNo ?? s.id,
        col2: (s.date ?? "").slice(0, 10),
        col3: formatLkrFixed(Number(s.total ?? 0)),
      })),
    };
  }

  // Default: Business Performance Summary
  const allRevMinor = completedSales.reduce((acc, s) => acc + toMinorUnits(Number(s.total ?? 0)), 0);
  const lowCount = ctx.products.filter(
    (p) => p.active !== false && Number(p.stockQty ?? 0) <= Number(p.reorderLevel ?? 5),
  ).length;
  const dueMinor = ctx.customers.reduce((acc, c) => acc + toMinorUnits(Number(c.creditBalance ?? 0)), 0);

  return {
    intent: "summary",
    title: "Business Performance Summary",
    summary:
      "Deterministic snapshot from your active organization records. Ask about today's sales, last month's net profit, fast movers, reorder items, overdue debts, or expiring stock.",
    metrics: [
      { label: "Total Completed Sales", value: formatLkrFixed(fromMinorUnits(allRevMinor)) },
      { label: "Active Products", value: String(ctx.products.filter((p) => p.active !== false).length) },
      { label: "Low-Stock Alerts", value: String(lowCount) },
      { label: "Customer Receivables", value: formatLkrFixed(fromMinorUnits(dueMinor)) },
    ],
    rows: [],
  };
}
