import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { acknowledgeSale, blockSale, clearSnapshot, clearSnapshotForOtherUser, enqueueSale,
  countPendingSales, listSales, readSnapshot, readSnapshotRevision, retrySale, saveSnapshot, type PosSnapshot } from "../../../public/pos-offline-db.js";

let counter = 0;
function fixture() {
  const orgId = "org-" + ++counter, userId = "user-" + counter;
  const snapshot: PosSnapshot = { orgId, userId, shopName: "Test shop", expiresAt: Date.now() + 60000,
    products: [{ id: "p1", name: "Rice", sellPrice: 100, stockQty: 2 }] };
  const entry = (suffix: string, qty = 1) => { const id = orgId + "-" + suffix; return ({ id, orgId, userId, createdAt: "2026-12-17T10:00:00.000Z",
    payload: { saleId: id, lines: [{ productId: "p1", qty, unitPrice: 100 }],
      tenders: [{ id: id + "-t1", kind: "cash" as const, amount: qty * 100 }] } }); };
  return { snapshot, entry, orgId, userId };
}

describe("local POS storage", () => {
  it("serializes concurrent stock reservations and retains successful sales", async () => {
    const f = fixture();
    await saveSnapshot(f.snapshot);
    const results = await Promise.allSettled([enqueueSale(f.entry("a", 2)), enqueueSale(f.entry("b", 2))]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(await listSales(f.orgId, f.userId)).toHaveLength(1);
  });
  it("retries the same ID safely and rejects changed payloads", async () => {
    const f = fixture(); await saveSnapshot(f.snapshot);
    await enqueueSale(f.entry("a")); await enqueueSale(f.entry("a"));
    await expect(enqueueSale(f.entry("a", 2))).rejects.toThrow("different bill");
    expect(await listSales(f.orgId, f.userId)).toHaveLength(1);
  });
  it("acknowledges once and preserves blocked sales for review", async () => {
    const f = fixture(); await saveSnapshot(f.snapshot);
    await enqueueSale(f.entry("a")); await blockSale(f.entry("a").id, "Stock conflict");
    expect((await listSales(f.orgId, f.userId))[0].status).toBe("blocked");
    await retrySale(f.entry("a").id); expect((await listSales(f.orgId, f.userId))[0].status).toBe("pending");
    await acknowledgeSale(f.entry("a").id, "LB-1"); await acknowledgeSale(f.entry("a").id, "LB-1");
    expect((await readSnapshot())?.products[0].stockQty).toBe(1);
    expect(await listSales(f.orgId, f.userId)).toHaveLength(0);
  });
  it("rejects expired access, other users and unsupported tenders", async () => {
    const f = fixture(); await saveSnapshot(f.snapshot);
    await expect(enqueueSale({ ...f.entry("a"), userId: "other" })).rejects.toThrow("Offline access");
    await expect(enqueueSale(f.entry("a"), f.snapshot.expiresAt)).rejects.toThrow("Offline access");
    const card = f.entry("a");
    await expect(enqueueSale({ ...card, payload: { ...card.payload, tenders: [{ id: "t", kind: "cash", amount: 1 }] } })).rejects.toThrow("does not match");
    expect(await listSales(f.orgId, f.userId)).toHaveLength(0);
  });
  it("does not replace stock or extend the grant while a sale is pending", async () => {
    const f = fixture(); await saveSnapshot(f.snapshot); await enqueueSale(f.entry("a"));
    expect(await saveSnapshot({ ...f.snapshot, expiresAt: f.snapshot.expiresAt + 1000,
      products: [{ ...f.snapshot.products[0], stockQty: 99 }] })).toBe(false);
    expect((await readSnapshot())?.expiresAt).toBe(f.snapshot.expiresAt);
    expect((await readSnapshot())?.products[0].stockQty).toBe(2);
  });
  it("clears access on sign-out without deleting queued sales", async () => {
    const f = fixture(); await saveSnapshot(f.snapshot); await enqueueSale(f.entry("a"));
    await clearSnapshotForOtherUser("other"); expect(await readSnapshot()).toBeUndefined();
    expect(await listSales(f.orgId, f.userId)).toHaveLength(1);
    await clearSnapshot();
  });
});

it("counts every pending or blocked bill for the shop before shift close", async () => {
  const f = fixture();
  await saveSnapshot(f.snapshot);
  await enqueueSale(f.entry("a"));
  await blockSale(f.entry("a").id, "Review");
  expect(await countPendingSales(f.orgId)).toBe(1);
  await acknowledgeSale(f.entry("a").id, "B-1");
  expect(await countPendingSales(f.orgId)).toBe(0);
});
it("rejects stale cloud stock fetched before enqueue/acknowledgement", async () => {
  const f = fixture();
  await saveSnapshot(f.snapshot);
  const revision = await readSnapshotRevision();
  await enqueueSale(f.entry("a"));
  await acknowledgeSale(f.entry("a").id, "LB-a");
  expect(await saveSnapshot(f.snapshot, revision)).toBe(false);
  expect((await readSnapshot())?.products[0].stockQty).toBe(1);
  const freshRevision = await readSnapshotRevision();
  expect(await saveSnapshot({ ...f.snapshot, products: [{ ...f.snapshot.products[0], stockQty: 1 }] }, freshRevision)).toBe(true);
});

it("does not replace an uncertain stock baseline under a different login", async () => {
  const f = fixture();
  await saveSnapshot(f.snapshot);
  await enqueueSale(f.entry("a"));
  await clearSnapshot();
  expect(await saveSnapshot({ ...f.snapshot, userId: "new-login" })).toBe(false);
  expect(await readSnapshot()).toBeUndefined();
  expect(await countPendingSales(f.orgId)).toBe(1);
  await acknowledgeSale(f.entry("a").id, "B-a");
  expect(await saveSnapshot({ ...f.snapshot, userId: "new-login" })).toBe(true);
});

it("invalidates a catalogue response fetched before device lock", async () => {
  const f = fixture();
  await saveSnapshot(f.snapshot);
  const revision = await readSnapshotRevision();
  await clearSnapshot();
  expect(await saveSnapshot(f.snapshot, revision)).toBe(false);
  expect(await readSnapshot()).toBeUndefined();
});

it("requires the exact to-the-cent tender and rounds each weighted line", async () => {
  const f = fixture();
  await saveSnapshot({ ...f.snapshot, products: [
    { id: "p1", name: "Rice", sellPrice: 100.01, stockQty: 2 },
    { id: "p2", name: "Sugar", sellPrice: 100.01, stockQty: 2 },
  ] });
  const weighted = f.entry("weighted");
  const payload = { ...weighted.payload, lines: [
    { productId: "p1", qty: .5, unitPrice: 100.01 },
    { productId: "p2", qty: .5, unitPrice: 100.01 },
  ], tenders: [{ id: "weighted-tender", kind: "cash" as const, amount: 100.01 }] };
  await expect(enqueueSale({ ...weighted, payload })).rejects.toThrow("does not match");
  payload.tenders[0].amount = 100.02;
  await enqueueSale({ ...weighted, payload });
  expect(await countPendingSales(f.orgId)).toBe(1);
});
