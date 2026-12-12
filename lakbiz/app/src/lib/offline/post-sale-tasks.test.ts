import { describe, expect, it, vi } from "vitest";
import {
  drainPendingPostSaleTasks,
  hasExistingNayaSettlementForSale,
  type PendingPostSaleTask,
} from "./post-sale-tasks";

describe("post-sale recovery tasks (Naya settlement & held draft cleanup)", () => {
  const baseTask: PendingPostSaleTask = {
    saleId: "sale-123",
    billNo: "LB-20261212-0001",
    createdAt: "2026-12-12T10:00:00.000Z",
    nayaSettlement: {
      customerId: "cust-1",
      amount: 500,
      method: "cash",
      note: "Settled at POS with Bill LB-20261212-0001 [sale:sale-123]",
      done: false,
    },
    draftIdToDelete: "draft-9",
    draftDone: false,
  };

  it("skips duplicate Naya payment when cloud already recorded the settlement before tab close", async () => {
    const recordPayment = vi.fn(async () => ({ ok: true }));
    const deleteDraft = vi.fn(async () => ({ ok: true }));

    expect(
      hasExistingNayaSettlementForSale(
        [
          {
            customerId: "cust-1",
            amount: 500,
            note: "Settled at POS with Bill LB-20261212-0001 [sale:sale-123]",
          },
        ],
        baseTask,
      ),
    ).toBe(true);

    const res = await drainPendingPostSaleTasks({
      orgId: "org-1",
      tasks: [baseTask],
      existingPayments: [
        {
          customerId: "cust-1",
          amount: 500,
          note: "Settled at POS with Bill LB-20261212-0001 [sale:sale-123]",
        },
      ],
      recordPayment,
      deleteDraft,
    });

    expect(recordPayment).not.toHaveBeenCalled();
    expect(deleteDraft).toHaveBeenCalledWith("org-1", "draft-9");
    expect(res.remaining).toHaveLength(0);
    expect(res.completedCount).toBe(1);
  });

  it("retains failed step for retry on reconnect without duplicating the succeeded step", async () => {
    const recordPayment = vi.fn(async () => ({ ok: true }));
    const deleteDraft = vi.fn(async () => ({ ok: false }));

    const firstPass = await drainPendingPostSaleTasks({
      orgId: "org-1",
      tasks: [baseTask],
      existingPayments: [],
      recordPayment,
      deleteDraft,
    });

    expect(recordPayment).toHaveBeenCalledTimes(1);
    expect(firstPass.remaining).toHaveLength(1);
    expect(firstPass.remaining[0]?.nayaSettlement?.done).toBe(true);
    expect(firstPass.remaining[0]?.draftDone).toBe(false);

    // Second pass after reconnect: draft deletes cleanly, payment is NOT re-sent!
    const deleteDraftOk = vi.fn(async () => ({ ok: true }));
    const secondPass = await drainPendingPostSaleTasks({
      orgId: "org-1",
      tasks: firstPass.remaining,
      existingPayments: [],
      recordPayment,
      deleteDraft: deleteDraftOk,
    });

    expect(recordPayment).toHaveBeenCalledTimes(1);
    expect(deleteDraftOk).toHaveBeenCalledWith("org-1", "draft-9");
    expect(secondPass.remaining).toHaveLength(0);
  });
});
