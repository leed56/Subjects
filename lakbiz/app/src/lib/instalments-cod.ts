import { fromMinorUnits, toMinorUnits } from "@/lib/format";

export type InstalmentFrequency = "weekly" | "biweekly" | "monthly";
export type InstalmentPlanStatus = "active" | "completed" | "defaulted";

export interface InstalmentDueItem {
  index: number;
  dueDate: string;
  amountDue: number;
  amountPaid: number;
  paidAt?: string;
  method?: string;
  note?: string;
}

export interface InstalmentPlan {
  id: string;
  planNo: string;
  orgId: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  saleId?: string;
  invoiceTotal: number;
  depositAmount: number;
  financedAmount: number;
  instalmentCount: number;
  frequency: InstalmentFrequency;
  schedule: InstalmentDueItem[];
  status: InstalmentPlanStatus;
  createdAt: string;
  updatedAt: string;
}

export type CodOrderStatus = "pending" | "dispatched" | "delivered" | "failed" | "returned";
export type CodChannel = "manual" | "whatsapp" | "website" | "marketplace";

export interface CodOrderItem {
  productId: string;
  productName: string;
  qty: number;
  unitPrice: number;
}

export interface CodOrderRecord {
  id: string;
  orderNo: string;
  orgId: string;
  channel: CodChannel;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  courierName: string;
  trackingRef: string;
  itemsTotal: number;
  deliveryCharge: number;
  codAmount: number;
  status: CodOrderStatus;
  courierSettled: boolean;
  courierSettledAt?: string;
  items: CodOrderItem[];
  restockedOnReturn: boolean;
  createdAt: string;
  updatedAt: string;
}

function addInterval(isoDate: string, frequency: InstalmentFrequency, step: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  if (frequency === "weekly") {
    dt.setUTCDate(dt.getUTCDate() + 7 * step);
  } else if (frequency === "biweekly") {
    dt.setUTCDate(dt.getUTCDate() + 14 * step);
  } else {
    dt.setUTCMonth(dt.getUTCMonth() + step);
  }
  return dt.toISOString().slice(0, 10);
}

/**
 * Generates an exact minor-unit instalment schedule so deposit + sum(instalments)
 * equals invoiceTotal to the exact cent.
 */
export function buildInstalmentSchedule(input: {
  invoiceTotal: number;
  depositAmount: number;
  count: number;
  firstDueDate: string;
  frequency: InstalmentFrequency;
}): {
  financedAmount: number;
  depositClamped: number;
  schedule: InstalmentDueItem[];
} {
  const totalCents = Math.max(0, toMinorUnits(input.invoiceTotal));
  const depositCents = Math.min(totalCents, Math.max(0, toMinorUnits(input.depositAmount)));
  const financedCents = Math.max(0, totalCents - depositCents);
  const count = Math.max(1, Math.min(60, Math.floor(input.count || 1)));

  if (financedCents === 0) {
    return {
      financedAmount: 0,
      depositClamped: fromMinorUnits(depositCents),
      schedule: [],
    };
  }

  const baseCents = Math.floor(financedCents / count);
  const remainderCents = financedCents - baseCents * count;
  const schedule: InstalmentDueItem[] = [];

  for (let i = 0; i < count; i += 1) {
    const cents = i === count - 1 ? baseCents + remainderCents : baseCents;
    schedule.push({
      index: i + 1,
      dueDate: addInterval(input.firstDueDate, input.frequency, i),
      amountDue: fromMinorUnits(cents),
      amountPaid: 0,
    });
  }

  return {
    financedAmount: fromMinorUnits(financedCents),
    depositClamped: fromMinorUnits(depositCents),
    schedule,
  };
}

/**
 * Applies a payment FIFO across earliest unpaid instalments without losing a cent.
 */
export function applyInstalmentPayment(
  plan: InstalmentPlan,
  amountPaid: number,
  paidAtIso: string,
  method = "cash",
  note?: string,
): { plan: InstalmentPlan; appliedAmount: number } {
  let remainingPaymentCents = Math.max(0, toMinorUnits(amountPaid));
  let totalAppliedCents = 0;

  const nextSchedule = plan.schedule.map((item) => {
    const dueCents = toMinorUnits(item.amountDue);
    const paidCents = toMinorUnits(item.amountPaid);
    const unpaidCents = Math.max(0, dueCents - paidCents);
    if (remainingPaymentCents <= 0 || unpaidCents <= 0) return item;
    const applyCents = Math.min(unpaidCents, remainingPaymentCents);
    remainingPaymentCents -= applyCents;
    totalAppliedCents += applyCents;
    return {
      ...item,
      amountPaid: fromMinorUnits(paidCents + applyCents),
      paidAt: paidAtIso,
      method,
      note: note ?? item.note,
    };
  });

  const allPaid = nextSchedule.every(
    (item) => toMinorUnits(item.amountPaid) >= toMinorUnits(item.amountDue),
  );

  return {
    appliedAmount: fromMinorUnits(totalAppliedCents),
    plan: {
      ...plan,
      schedule: nextSchedule,
      status: allPaid ? "completed" : plan.status,
      updatedAt: paidAtIso,
    },
  };
}

export function summarizeInstalmentPlan(
  plan: InstalmentPlan,
  todayIso = new Date().toISOString().slice(0, 10),
): {
  invoicedTotal: number;
  collectedCash: number;
  remainingBalance: number;
  overdueCount: number;
  overdueAmount: number;
  nextDueDate: string | null;
} {
  const depositCents = toMinorUnits(plan.depositAmount);
  let paidScheduleCents = 0;
  let remainingCents = 0;
  let overdueCount = 0;
  let overdueCents = 0;
  let nextDueDate: string | null = null;

  for (const item of plan.schedule) {
    const dueCents = toMinorUnits(item.amountDue);
    const paidCents = toMinorUnits(item.amountPaid);
    const unpaidCents = Math.max(0, dueCents - paidCents);
    paidScheduleCents += paidCents;
    remainingCents += unpaidCents;
    if (unpaidCents > 0) {
      if (!nextDueDate) nextDueDate = item.dueDate;
      if (item.dueDate < todayIso) {
        overdueCount += 1;
        overdueCents += unpaidCents;
      }
    }
  }

  return {
    invoicedTotal: plan.invoiceTotal,
    collectedCash: fromMinorUnits(depositCents + paidScheduleCents),
    remainingBalance: fromMinorUnits(remainingCents),
    overdueCount,
    overdueAmount: fromMinorUnits(overdueCents),
    nextDueDate,
  };
}

export function canRestockReturnedCod(order: Pick<CodOrderRecord, "status" | "restockedOnReturn" | "items">): boolean {
  return order.status === "returned" && !order.restockedOnReturn && order.items.length > 0;
}

export function summarizeCodOrders(orders: CodOrderRecord[]): {
  pendingCount: number;
  dispatchedCount: number;
  deliveredUnsettledCod: number;
  settledCod: number;
  returnedCount: number;
} {
  let pendingCount = 0;
  let dispatchedCount = 0;
  let unsettledCents = 0;
  let settledCents = 0;
  let returnedCount = 0;

  for (const o of orders) {
    if (o.status === "pending") pendingCount += 1;
    if (o.status === "dispatched") dispatchedCount += 1;
    if (o.status === "returned" || o.status === "failed") returnedCount += 1;
    if (o.status === "delivered") {
      if (o.courierSettled) settledCents += toMinorUnits(o.codAmount);
      else unsettledCents += toMinorUnits(o.codAmount);
    }
  }

  return {
    pendingCount,
    dispatchedCount,
    deliveredUnsettledCod: fromMinorUnits(unsettledCents),
    settledCod: fromMinorUnits(settledCents),
    returnedCount,
  };
}

export function createRefNo(prefix: "INS" | "COD", date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const suffix = String(Math.floor(100 + Math.random() * 900));
  return `${prefix}-${y}${m}${d}-${suffix}`;
}

function plansKey(orgId: string) {
  return `lakbiz-instalment-plans:${orgId || "default"}`;
}
function codKey(orgId: string) {
  return `lakbiz-cod-orders:${orgId || "default"}`;
}

export function readInstalmentPlans(orgId: string): InstalmentPlan[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(plansKey(orgId));
    return raw ? (JSON.parse(raw) as InstalmentPlan[]) : [];
  } catch {
    return [];
  }
}

export function writeInstalmentPlans(orgId: string, plans: InstalmentPlan[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(plansKey(orgId), JSON.stringify(plans.slice(0, 100)));
  } catch {
    // ignore
  }
}

export function readCodOrders(orgId: string): CodOrderRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(codKey(orgId));
    return raw ? (JSON.parse(raw) as CodOrderRecord[]) : [];
  } catch {
    return [];
  }
}

export function writeCodOrders(orgId: string, orders: CodOrderRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(codKey(orgId), JSON.stringify(orders.slice(0, 150)));
  } catch {
    // ignore
  }
}
