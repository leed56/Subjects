import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  enqueueOfflineAtomicSale,
  flushOfflineAtomicSales,
  isLikelyOfflineOrNetworkError,
  readOfflineAtomicSales,
  type OfflineAtomicSaleEntry,
} from "./atomic-sale-queue";

function makeEntry(saleId: string): OfflineAtomicSaleEntry {
  return {
    saleId,
    offlineBillNo: `OFFLINE-${saleId}`,
    queuedAt: "2026-12-06T15:00:00.000Z",
    payload: {
      saleId,
      discount: 0,
      lines: [{ productId: "p1", qty: 1, unitPrice: 500, lineOrder: 0 }],
      tenders: [{ id: `${saleId}-t1`, kind: "cash", amount: 500 }],
    },
  };
}

describe("atomic-sale-queue", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });
    vi.stubGlobal("navigator", { onLine: true });
  });

  it("enqueues idempotently by saleId and flushes FIFO", async () => {
    enqueueOfflineAtomicSale("org-1", makeEntry("sale-1"));
    enqueueOfflineAtomicSale("org-1", makeEntry("sale-1"));
    enqueueOfflineAtomicSale("org-1", makeEntry("sale-2"));

    expect(readOfflineAtomicSales("org-1")).toHaveLength(2);

    const finalize = vi.fn(async (_org, input) => ({ ok: true, saleId: input.saleId }));
    const res = await flushOfflineAtomicSales("org-1", finalize);

    expect(res.syncedCount).toBe(2);
    expect(res.remainingCount).toBe(0);
    expect(finalize).toHaveBeenCalledTimes(2);
    expect(readOfflineAtomicSales("org-1")).toHaveLength(0);
  });

  it("stops and preserves remaining entries on mid-flush network drop", async () => {
    enqueueOfflineAtomicSale("org-1", makeEntry("sale-1"));
    enqueueOfflineAtomicSale("org-1", makeEntry("sale-2"));

    const finalize = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, saleId: "sale-1" })
      .mockResolvedValueOnce({ ok: false, error: "Failed to fetch" });

    const res = await flushOfflineAtomicSales("org-1", finalize);
    expect(res.syncedCount).toBe(1);
    expect(res.remainingCount).toBe(1);
    expect(readOfflineAtomicSales("org-1")[0]?.saleId).toBe("sale-2");
  });

  it("detects common offline/network error strings", () => {
    expect(isLikelyOfflineOrNetworkError("TypeError: Failed to fetch")).toBe(true);
    expect(isLikelyOfflineOrNetworkError("Insufficient stock")).toBe(false);
  });

  it("preserves newly queued bills and requires review of separate customer payments", async () => {
  const entry = { ...makeEntry("sale-1"), nayaSettlement: { customerId: "c1", amount: 50, method: "cash" as const, note: "payment" } };
  enqueueOfflineAtomicSale("org-1", entry);
  const finalize = vi.fn(async () => {
    enqueueOfflineAtomicSale("org-1", makeEntry("sale-2"));
    return { ok: true, saleId: "sale-1", billNo: "B-1" };
  });
  const first = await flushOfflineAtomicSales("org-1", finalize);
  expect(first.syncedCount).toBe(1);
  expect(readOfflineAtomicSales("org-1")).toMatchObject([
    { saleId: "sale-1", saleSynced: true, billNo: "B-1" }, { saleId: "sale-2" },
  ]);
  const retry = vi.fn().mockResolvedValue({ ok: true, saleId: "sale-2" });
  await flushOfflineAtomicSales("org-1", retry);
  expect(retry).toHaveBeenCalledTimes(1);
  expect(retry).toHaveBeenCalledWith("org-1", expect.objectContaining({ saleId: "sale-2" }));
  const { resolveOfflineSettlementReview } = await import("./atomic-sale-queue");
  resolveOfflineSettlementReview("org-1", "sale-1");
  expect(readOfflineAtomicSales("org-1")).toHaveLength(0);
});

  it("retries uncertain responses but leaves explicit conflicts for manual review", async () => {
    enqueueOfflineAtomicSale("org-1", makeEntry("sale-1"));
    enqueueOfflineAtomicSale("org-1", makeEntry("sale-2"));
    const finalize = vi.fn()
      .mockResolvedValueOnce({ ok: false, error: "Insufficient stock" })
      .mockResolvedValueOnce({ ok: false, retryable: true, error: "503" })
      .mockResolvedValueOnce({ ok: true, saleId: "sale-2" });
    await flushOfflineAtomicSales("org-1", finalize, false);
    expect(readOfflineAtomicSales("org-1")).toMatchObject([
      { saleId: "sale-1", retryable: false }, { saleId: "sale-2", retryable: true },
    ]);
    await flushOfflineAtomicSales("org-1", finalize, false);
    expect(finalize).toHaveBeenCalledTimes(3);
    expect(readOfflineAtomicSales("org-1")).toMatchObject([{ saleId: "sale-1" }]);
  });
});
