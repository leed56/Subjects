import { describe, expect, it } from "vitest";
import {
  applyInstalmentPayment,
  buildInstalmentSchedule,
  canRestockReturnedCod,
  summarizeCodOrders,
  summarizeInstalmentPlan,
  type CodOrderRecord,
  type InstalmentPlan,
} from "./instalments-cod";

describe("instalments & COD domain engine", () => {
  it("splits financed amount across instalments with exact cent reconciliation", () => {
    // Rs. 1,000.00 invoice, Rs. 100.00 deposit -> Rs. 900.00? Let's test non-divisible Rs. 100.00 / 3 = 33.33, 33.33, 33.34
    const res = buildInstalmentSchedule({
      invoiceTotal: 150,
      depositAmount: 50,
      count: 3,
      firstDueDate: "2026-12-01",
      frequency: "monthly",
    });
    expect(res.financedAmount).toBe(100);
    expect(res.schedule.map((s) => s.amountDue)).toEqual([33.33, 33.33, 33.34]);
    expect(res.schedule.map((s) => s.dueDate)).toEqual(["2026-12-01", "2027-01-01", "2027-02-01"]);
  });

  it("applies FIFO payments, tracks overdue amounts, and distinguishes invoiced vs collected cash", () => {
    const built = buildInstalmentSchedule({
      invoiceTotal: 1000,
      depositAmount: 200,
      count: 4,
      firstDueDate: "2026-11-01",
      frequency: "monthly",
    });
    const plan: InstalmentPlan = {
      id: "ins-1",
      planNo: "INS-20261101-101",
      orgId: "org-1",
      customerName: "Nimal",
      invoiceTotal: 1000,
      depositAmount: 200,
      financedAmount: 800,
      instalmentCount: 4,
      frequency: "monthly",
      schedule: built.schedule,
      status: "active",
      createdAt: "2026-11-01T00:00:00Z",
      updatedAt: "2026-11-01T00:00:00Z",
    };

    const { plan: afterPay, appliedAmount } = applyInstalmentPayment(plan, 300, "2026-12-15T10:00:00Z", "cash");
    expect(appliedAmount).toBe(300);
    expect(afterPay.schedule[0].amountPaid).toBe(200);
    expect(afterPay.schedule[1].amountPaid).toBe(100);
    expect(afterPay.status).toBe("active");

    const summary = summarizeInstalmentPlan(afterPay, "2026-12-29");
    expect(summary.invoicedTotal).toBe(1000);
    expect(summary.collectedCash).toBe(500); // 200 deposit + 300 instalments
    expect(summary.remainingBalance).toBe(500);
    expect(summary.overdueCount).toBe(1); // 2026-12-01 has 100 unpaid
    expect(summary.overdueAmount).toBe(100);
  });

  it("summarizes COD courier settlement and prevents double-restock on returned shipments", () => {
    const orders: CodOrderRecord[] = [
      {
        id: "c1",
        orderNo: "COD-1",
        orgId: "org-1",
        channel: "whatsapp",
        customerName: "Kamal",
        customerPhone: "0771112223",
        deliveryAddress: "Kandy",
        courierName: "PromptX",
        trackingRef: "PX100",
        itemsTotal: 2500,
        deliveryCharge: 350,
        codAmount: 2850,
        status: "delivered",
        courierSettled: false,
        items: [{ productId: "p1", productName: "Item A", qty: 1, unitPrice: 2500 }],
        restockedOnReturn: false,
        createdAt: "2026-12-28T00:00:00Z",
        updatedAt: "2026-12-28T00:00:00Z",
      },
      {
        id: "c2",
        orderNo: "COD-2",
        orgId: "org-1",
        channel: "website",
        customerName: "Saman",
        customerPhone: "0779998887",
        deliveryAddress: "Galle",
        courierName: "PromptX",
        trackingRef: "PX101",
        itemsTotal: 1200,
        deliveryCharge: 350,
        codAmount: 1550,
        status: "returned",
        courierSettled: false,
        items: [{ productId: "p1", productName: "Item A", qty: 1, unitPrice: 1200 }],
        restockedOnReturn: false,
        createdAt: "2026-12-28T00:00:00Z",
        updatedAt: "2026-12-28T00:00:00Z",
      },
    ];
    const summary = summarizeCodOrders(orders);
    expect(summary.deliveredUnsettledCod).toBe(2850);
    expect(summary.returnedCount).toBe(1);
    expect(canRestockReturnedCod(orders[1])).toBe(true);
    expect(canRestockReturnedCod({ ...orders[1], restockedOnReturn: true })).toBe(false);
  });
});
