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

    const finalize = vi.fn().mockResolvedValue({ ok: true, saleId: "ok" });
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
});
