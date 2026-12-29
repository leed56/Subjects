import { describe, expect, it } from "vitest";
import { answerBusinessQuestion, type AssistantExpense } from "./ai-assistant";
import type { Customer, Sale } from "@/lib/store/types";
import type { Product } from "@/lib/types";

const sampleProducts: Product[] = [
  {
    id: "p1",
    name: "Red Rice 1kg",
    category: "Grocery",
    sectorId: "grocery",
    condition: "new",
    buyPrice: 180,
    sellPrice: 220,
    stockQty: 2,
    reorderLevel: 10,
    active: true,
    customFields: { expiryDate: "2027-01-15" },
  },
  {
    id: "p2",
    name: "Milk Powder 400g",
    category: "Grocery",
    sectorId: "grocery",
    condition: "new",
    buyPrice: 900,
    sellPrice: 1050,
    stockQty: 25,
    reorderLevel: 5,
    active: true,
    customFields: { expiryDate: "2027-08-01" },
  },
];

const sampleSales: Sale[] = [
  {
    id: "INV-1",
    date: "2026-12-29T09:00:00Z",
    total: 440,
    profit: 80,
    creditAmount: 0,
    paymentMethod: "cash",
    lines: [{ productId: "p1", productName: "Red Rice 1kg", qty: 2, buyPrice: 180, unitPrice: 220 }],
  },
  {
    id: "INV-2",
    date: "2026-11-15T11:00:00Z",
    total: 10500,
    profit: 1500,
    creditAmount: 0,
    paymentMethod: "cash",
    lines: [{ productId: "p2", productName: "Milk Powder 400g", qty: 10, buyPrice: 900, unitPrice: 1050 }],
  },
];

const sampleExpenses: AssistantExpense[] = [
  { id: "e1", date: "2026-11-20", amount: 500, category: "Electricity" },
];

const sampleCustomers: Customer[] = [
  { id: "c1", name: "Jami", contactType: "individual", phone: "0771234567", creditBalance: 175 },
];

describe("AI Business Assistant deterministic engine", () => {
  const now = new Date("2026-12-29T12:00:00Z");

  it("answers today's sales, reorder, debts, and expiring stock deterministically", () => {
    const today = answerBusinessQuestion("How much did we sell today?", {
      orgRole: "cashier",
      products: sampleProducts,
      sales: sampleSales,
      customers: sampleCustomers,
      expenses: sampleExpenses,
      now,
    });
    expect(today.intent).toBe("sales_today");
    expect(today.metrics[0].value).toBe("Rs. 440.00");

    const reorder = answerBusinessQuestion("Which items should we reorder?", {
      orgRole: "cashier",
      products: sampleProducts,
      sales: sampleSales,
      customers: sampleCustomers,
      expenses: sampleExpenses,
      now,
    });
    expect(reorder.rows).toHaveLength(1);
    expect(reorder.rows[0].col1).toBe("Red Rice 1kg");

    const debts = answerBusinessQuestion("Which customers have overdue debts?", {
      orgRole: "cashier",
      products: sampleProducts,
      sales: sampleSales,
      customers: sampleCustomers,
      expenses: sampleExpenses,
      now,
    });
    expect(debts.metrics[0].value).toBe("Rs. 175.00");

    const exp = answerBusinessQuestion("Which products are approaching expiry?", {
      orgRole: "cashier",
      products: sampleProducts,
      sales: sampleSales,
      customers: sampleCustomers,
      expenses: sampleExpenses,
      now,
    });
    expect(exp.rows).toHaveLength(1);
    expect(exp.rows[0].col1).toBe("Red Rice 1kg");
  });

  it("blocks cashiers from viewing net profit and computes exact Gross vs Net Profit for owners", () => {
    const denied = answerBusinessQuestion("What was our actual net profit last month?", {
      orgRole: "cashier",
      products: sampleProducts,
      sales: sampleSales,
      customers: sampleCustomers,
      expenses: sampleExpenses,
      now,
    });
    expect(denied.restricted).toBe(true);
    expect(denied.metrics).toHaveLength(0);

    const allowed = answerBusinessQuestion("What was our actual net profit last month?", {
      orgRole: "owner",
      products: sampleProducts,
      sales: sampleSales,
      customers: sampleCustomers,
      expenses: sampleExpenses,
      now,
    });
    expect(allowed.restricted).toBeFalsy();
    // Revenue = 10,500; COGS = 9,000; Gross = 1,500; Expenses = 500; Net = 1,000
    expect(allowed.metrics.find((m) => m.label === "Gross Profit")?.value).toBe("Rs. 1,500.00");
    expect(allowed.metrics.find((m) => m.label === "Actual Net Profit")?.value).toBe("Rs. 1,000.00");
  });
});
