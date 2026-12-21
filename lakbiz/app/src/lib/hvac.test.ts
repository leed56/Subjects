import { it, expect } from "vitest";
import { emptyAppData } from "@/lib/store/storage";
import { addACJob, updateACJob, addJobItem } from "@/lib/store/actions";
import {
  eligible,
  invoices,
  phoneDigits,
  preview,
  validMaterial,
  validatePosting,
  type Posting,
} from "./hvac";
import { canAccessShopRoute, canOperateAcJobs } from "./org-role/permissions";

it("schedules a quote, completes the work and invoices labour with no stock", () => {
  let data = addACJob(emptyAppData(), {
    customerName: "QA",
    address: "Test",
    jobType: "service",
    unitCount: 1,
    description: "AC",
    quotedAmount: 500,
    depositAmount: 100,
    status: "quote",
  });
  const id = data.acJobs[0].id;
  expect(eligible(data.acJobs[0])).toBe(false);
  data = updateACJob(data, id, {
    status: "scheduled",
    scheduledDate: "2026-12-01",
    scheduledTime: "09:15",
    assignedTechnician: "Test team",
  });
  expect(eligible(data.acJobs[0])).toBe(false);
  data = addJobItem(data, {
    jobId: id,
    name: "Maintenance",
    itemType: "labour",
    qty: 2,
    unitPrice: 50,
    customerPrice: 200,
  });
  data = updateACJob(data, id, { status: "completed" });
  const job = data.acJobs[0];
  expect(job.scheduledTime).toBe("09:15");
  expect(eligible(job)).toBe(true);
  expect(data.stockLogs).toHaveLength(0);
  const { total, snapshot } = preview(data, job);
  expect(total).toBe(400);
  expect(snapshot.items[0]).not.toHaveProperty("unitPrice");
  const event: Posting = {
    id: "issue",
    version: 1,
    job_id: id,
    kind: "issue",
    amount: total,
    snapshot,
    posted_at: job.date,
    reference: "INV-" + job.jobNo,
    original: null,
  };
  expect(validatePosting(event, [])).toBe(true);
  expect(validatePosting({ ...event, version: 2 }, [event])).toBe(false);
  const receipt: Posting = {
    ...event,
    id: "pay",
    kind: "receipt",
    amount: 100,
    reference: "cash01",
    version: 2,
    snapshot: null,
  };
  expect(validatePosting(receipt, [event])).toBe(true);
  const rows = [event, receipt];
  expect(invoices(rows).get(id)).toMatchObject({ received: 200, due: 200 });
  expect(validatePosting({ ...receipt, reference: "CASH01", version: 3 }, rows)).toBe(false);
  expect(validatePosting({ ...receipt, reference: "cash02", amount: 201, version: 3 }, rows)).toBe(false);
  expect(validatePosting({ ...receipt, reference: "cash02", amount: 200, version: 3 }, rows)).toBe(true);
  data.products.push({
    id: "pipe",
    name: "Pipe",
    stockQty: 5,
    buyPrice: 20,
    sellPrice: 40,
    customFields: { unit: "m" },
    active: true,
    condition: "new",
    category: "parts",
    sectorId: "ac_hvac",
  });
  const line = {
    jobId: id,
    name: "Pipe",
    source: "stock" as const,
    itemType: "part" as const,
    productId: "pipe",
    qty: 1.25,
    unit: "m",
    unitPrice: 0,
    customerPrice: 40,
  };
  expect(addJobItem(data, { ...line, unit: "ft" })).toBe(data);
  data = addJobItem(data, line);
  expect(data.products[0].stockQty).toBe(3.75);
  expect(data.stockLogs).toHaveLength(1);
  expect(preview(data, job).total).toBe(450);
  expect(invoices(rows).get(id)?.issue.amount).toBe(400);
});
it("rejects unusual quantities and malformed contacts", () => {
  expect(validMaterial(100000, "m")).toBe(false);
  expect(validMaterial(0.2, "pcs")).toBe(false);
  expect(validMaterial(-1, "kg")).toBe(false);
  expect(validMaterial(0.125, "kg")).toBe(true);
  expect(phoneDigits("+61 400 123 456")).toBe("61400123456");
  expect(phoneDigits("077 123 4567")).toBe("94771234567");
  expect(phoneDigits("077-ABC")).toBe("");
});
it("preserves owner-only financial access", () => {
  for (const role of ["owner", "manager", "data_entry", "technician", "cashier"] as const) {
    expect(canAccessShopRoute(role, "/jobs/J/invoice")).toBe(role === "owner");
    expect(canOperateAcJobs(role)).toBe(!["technician", "cashier"].includes(role));
  }
});
