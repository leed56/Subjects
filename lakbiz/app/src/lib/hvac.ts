import { invoiceableLinesTotal, type InvoiceLineItem } from "./job-invoice";
import type { ACJob, AppData } from "./store/types";

export function localDay(date = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Colombo" }).format(date);
}
export function shiftDay(day: string, delta: number) {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}
export const eligible = (job: ACJob) => ["installed", "completed", "service_due"].includes(job.status);
export const unassigned = (job: ACJob) =>
  !job.assignedTechnician && !job.assigneeId && !["cancelled", "completed"].includes(job.status);
export const overdue = (job: ACJob, day: string) =>
  job.status !== "cancelled" && !!job.serviceDueDate && job.serviceDueDate < day;
export const appointment = (job: ACJob) => (job.scheduledDate || "9999") + (job.scheduledTime || "99");
export const phoneDigits = (value: string) => {
  if (/[^+0-9 ().-]/.test(value)) return "";
  const raw = value
    .trim()
    .replace(/[ ().-]/g, "")
    .replace(/^00/, "+");
  if (/^0[1-9]\d{8}$/.test(raw)) return "94" + raw.slice(1);
  if (/^[1-9]\d{8}$/.test(raw)) return "94" + raw;
  if (/^94[1-9]\d{8}$/.test(raw)) return raw;
  return /^\+[1-9]\d{6,14}$/.test(raw) ? raw.slice(1) : "";
};
export function validMaterial(qty: number, unit?: string) {
  if (!Number.isFinite(qty) || qty <= 0 || Math.abs(qty * 1000 - Math.round(qty * 1000)) > 1e-7) return false;
  const u = unit?.trim().toLowerCase();
  if (!u) return true;
  if (/^(pcs?|pieces?|units?|nos?|sets?)$/.test(u)) return Number.isInteger(qty);
  if (/^(m|meters?|metres?|ft|feet|kg|l)$/.test(u)) return qty < 10000;
  return !/^[0-9.+-]/.test(u) && u.length <= 24;
}

export type Snapshot = { job: ACJob; business: AppData["business"]; items: InvoiceLineItem[] };
export type Posting = {
  id: string;
  job_id: string;
  kind: "issue" | "receipt" | "reversal";
  version: number;
  reference: string;
  amount: number;
  original: string | null;
  snapshot: Snapshot | null;
  posted_at: string;
};
export const money = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100;
export function preview(data: AppData, job: ACJob) {
  const items = data.jobItems
    .filter((i) => i.jobId === job.id && i.invoiceable && i.customerPrice != null)
    .map(({ id, name, qty, unit, customerPrice, discount, invoiceable }) => ({
      id,
      name,
      qty,
      unit,
      customerPrice,
      discount,
      invoiceable,
    }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const total = money(items.length ? invoiceableLinesTotal(items) : job.quotedAmount);
  return { total, snapshot: { job, business: data.business, items } };
}
export function invoices(events: Posting[]) {
  const result = new Map<
    string,
    { issue: Posting; doc: Snapshot; history: Posting[]; received: number; due: number }
  >();
  for (const e of [...events].sort((a, b) => a.version - b.version)) {
    if (e.kind === "issue" && e.snapshot) {
      const received = e.snapshot.job.depositAmount;
      result.set(e.job_id, {
        issue: e,
        doc: e.snapshot,
        history: [e],
        received,
        due: money(e.amount - received),
      });
    } else {
      const bill = result.get(e.job_id);
      if (!bill) throw new Error("Incomplete invoice history");
      bill.history.push(e);
      bill.received = money(bill.received + e.amount);
      bill.due = money(bill.issue.amount - bill.received);
    }
  }
  return result;
}
export type Register = ReturnType<typeof invoices>;
export function validatePosting(e: Posting, events: Posting[]) {
  const bill = invoices(events).get(e.job_id);
  if (
    !e.reference.trim() ||
    e.reference.length > 150 ||
    !Number.isFinite(e.amount) ||
    money(e.amount) !== e.amount ||
    e.version !== (bill?.history.length ?? 0) + 1
  )
    return false;
  if (e.kind === "issue")
    return (
      !bill &&
      !!e.snapshot &&
      eligible(e.snapshot.job) &&
      e.amount > 0 &&
      e.snapshot.job.depositAmount >= 0 &&
      e.snapshot.job.depositAmount <= e.amount &&
      !events.some((x) => x.kind === "issue" && x.reference === e.reference)
    );
  if (!bill) return false;
  if (e.kind === "receipt")
    return (
      e.amount > 0 &&
      e.amount <= bill.due &&
      !bill.history.some(
        (x) => x.kind === "receipt" && x.reference.toLowerCase() === e.reference.toLowerCase(),
      )
    );
  return (
    bill.history.some((x) => x.kind === "receipt" && x.id === e.original && x.amount === -e.amount) &&
    !bill.history.some((x) => x.original === e.original)
  );
}
