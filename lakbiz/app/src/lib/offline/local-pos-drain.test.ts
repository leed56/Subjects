import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { enqueueSale, listSales, readSnapshot, saveSnapshot, type PosSale } from "../../../public/pos-offline-db.js";
import { drainLocalPosQueue } from "./local-pos-drain";
import type { FinalizeSaleWithTendersInput } from "@/lib/supabase/sale-tender-client";

let number = 0;
async function fixture() {
  const orgId = "drain-org-" + ++number, userId = "user";
  await saveSnapshot({ orgId, userId, shopName: "QA", expiresAt: Date.now() + 60_000,
    products: [{ id: "p1", name: "Rice", sellPrice: 100, stockQty: 3 }] });
  const make = (suffix: string): Omit<PosSale, "status"> => {
    const id = orgId + "-" + suffix;
    return { id, orgId, userId, createdAt: new Date().toISOString(),
      payload: { saleId: id, lines: [{ productId: "p1", qty: 1, unitPrice: 100 }],
        tenders: [{ id: id + "-t", kind: "cash", amount: 100 }] } };
  };
  return { orgId, userId, make };
}

describe("durable offline sale drain", () => {
  it("replays a committed sale after a lost response without another stock or cash posting", async () => {
    const f = await fixture();
    const first = f.make("first"), second = f.make("second");
    await enqueueSale(first); await enqueueSale(second);
    const committed = new Set<string>();
    let loseFirst = true;
    const finalize = vi.fn(async (_org: string, input: FinalizeSaleWithTendersInput, occurredAt: string) => {
      expect(occurredAt).toBe(input.saleId === first.id ? first.createdAt : second.createdAt);
      const replayed = committed.has(input.saleId);
      committed.add(input.saleId);
      if (loseFirst) { loseFirst = false; throw new Error("Connection reset after commit"); }
      return { ok: true, saleId: input.saleId, billNo: "B-" + input.saleId, total: 100, replayed };
    });
    const onAcknowledged = vi.fn();
    await drainLocalPosQueue({ ...f, finalize, onAcknowledged });
    expect(committed.size).toBe(1);
    expect(await listSales(f.orgId, f.userId)).toHaveLength(2);
    await Promise.all([
      drainLocalPosQueue({ ...f, finalize, onAcknowledged }),
      drainLocalPosQueue({ ...f, finalize, onAcknowledged }),
    ]);
    expect(committed.size).toBe(2);
    expect(finalize.mock.calls.map(call => call[1].saleId)).toEqual([first.id, first.id, second.id]);
    expect(onAcknowledged).toHaveBeenCalledTimes(2);
    expect(await listSales(f.orgId, f.userId)).toHaveLength(0);
    expect((await readSnapshot())?.products[0].stockQty).toBe(1);
  });

  it("retains incomplete and transient responses as pending, not blocked or synced", async () => {
    const f = await fixture();
    const entry = f.make("a");
    await enqueueSale(entry);
    const finalize = vi.fn()
      .mockResolvedValueOnce({ ok: true, saleId: "wrong-sale", billNo: "wrong", total: 100 })
      .mockResolvedValueOnce({ ok: false, retryable: true, error: "503" })
      .mockResolvedValueOnce({ ok: true, saleId: entry.id, billNo: "B-a", total: 100 });
    await drainLocalPosQueue({ ...f, finalize });
    expect((await listSales(f.orgId, f.userId))[0].status).toBe("pending");
    await drainLocalPosQueue({ ...f, finalize });
    expect((await listSales(f.orgId, f.userId))[0].status).toBe("pending");
    await drainLocalPosQueue({ ...f, finalize });
    expect(await listSales(f.orgId, f.userId)).toHaveLength(0);
  });

  it("preserves explicit stock failures and amount mismatches for review", async () => {
    const f = await fixture();
    const a = f.make("a"), b = f.make("b");
    await enqueueSale(a); await enqueueSale(b);
    const finalize = vi.fn()
      .mockResolvedValueOnce({ ok: false, error: "Insufficient stock" })
      .mockResolvedValueOnce({ ok: true, saleId: b.id, billNo: "B-b", total: 99 });
    await drainLocalPosQueue({ ...f, finalize });
    expect((await listSales(f.orgId, f.userId)).map(sale => sale.status)).toEqual(["blocked", "blocked"]);
    expect((await readSnapshot())?.products[0].stockQty).toBe(3);
    await drainLocalPosQueue({ ...f, finalize });
    expect(finalize).toHaveBeenCalledTimes(2);
  });

  it("does not resubmit a confirmed bill when receipt/cache rendering fails", async () => {
    const f = await fixture();
    const entry = f.make("a");
    await enqueueSale(entry);
    const finalize = vi.fn().mockResolvedValue({ ok: true, saleId: entry.id, billNo: "B-a", total: 100 });
    await expect(drainLocalPosQueue({ ...f, finalize, onAcknowledged: () => { throw new Error("UI error"); } })).rejects.toThrow("UI error");
    await drainLocalPosQueue({ ...f, finalize });
    expect(finalize).toHaveBeenCalledTimes(1);
    expect(await listSales(f.orgId, f.userId)).toHaveLength(0);
  });
});
