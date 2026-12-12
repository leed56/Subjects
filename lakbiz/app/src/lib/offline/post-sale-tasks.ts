import type { CustomerPayment } from "@/lib/store/types";
import type { PaymentMethod } from "@/lib/types";

export interface PendingNayaSettlementTask {
  customerId: string;
  amount: number;
  method: PaymentMethod;
  note: string;
  bankAccountId?: string;
  done: boolean;
}

export interface PendingPostSaleTask {
  saleId: string;
  billNo: string;
  createdAt: string;
  nayaSettlement?: PendingNayaSettlementTask;
  draftIdToDelete?: string | null;
  draftDone: boolean;
}

function storageKey(orgId: string): string {
  return `lakbiz:post-sale-tasks:${orgId}`;
}

export function readPendingPostSaleTasks(orgId: string): PendingPostSaleTask[] {
  if (typeof window === "undefined" || !orgId) return [];
  try {
    const raw = window.localStorage.getItem(storageKey(orgId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingPostSaleTask[]) : [];
  } catch {
    return [];
  }
}

export function writePendingPostSaleTasks(orgId: string, tasks: PendingPostSaleTask[]): void {
  if (typeof window === "undefined" || !orgId) return;
  try {
    if (tasks.length === 0) {
      window.localStorage.removeItem(storageKey(orgId));
    } else {
      window.localStorage.setItem(storageKey(orgId), JSON.stringify(tasks));
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Enqueues a post-sale recovery task keyed by `saleId` (idempotent — replaces/ignores duplicates).
 */
export function enqueuePostSaleTask(
  orgId: string,
  task: PendingPostSaleTask,
): PendingPostSaleTask[] {
  const existing = readPendingPostSaleTasks(orgId);
  if (existing.some((item) => item.saleId === task.saleId)) {
    return existing;
  }
  const next = [...existing, task];
  writePendingPostSaleTasks(orgId, next);
  return next;
}

/**
 * Checks whether a customer payment matching this exact sale's Naya settlement
 * already exists in cloud/local payments so a recovery retry after tab-close
 * can NEVER record a duplicate Naya repayment.
 */
export function hasExistingNayaSettlementForSale(
  customerPayments: Pick<CustomerPayment, "customerId" | "amount" | "note">[],
  task: PendingPostSaleTask,
): boolean {
  const settlement = task.nayaSettlement;
  if (!settlement) return true;
  const tag = `[sale:${task.saleId}]`;
  return customerPayments.some(
    (p) =>
      p.customerId === settlement.customerId &&
      Math.abs(p.amount - settlement.amount) < 0.01 &&
      typeof p.note === "string" &&
      (p.note.includes(tag) || (task.billNo && p.note.includes(task.billNo))),
  );
}

/**
 * Pure task processor — runs all pending Naya settlements and held-draft deletions
 * with duplicate-payment protection, returning only tasks that still need retry.
 */
export async function drainPendingPostSaleTasks(params: {
  orgId: string;
  tasks: PendingPostSaleTask[];
  existingPayments: Pick<CustomerPayment, "customerId" | "amount" | "note">[];
  recordPayment: (
    customerId: string,
    amount: number,
    method: PaymentMethod,
    note?: string,
    bankAccountId?: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteDraft: (orgId: string, draftId: string) => Promise<{ ok: boolean }>;
}): Promise<{
  remaining: PendingPostSaleTask[];
  completedCount: number;
  errors: string[];
}> {
  const remaining: PendingPostSaleTask[] = [];
  const errors: string[] = [];
  let completedCount = 0;

  for (const original of params.tasks) {
    const task: PendingPostSaleTask = {
      ...original,
      nayaSettlement: original.nayaSettlement ? { ...original.nayaSettlement } : undefined,
    };

    if (task.nayaSettlement && !task.nayaSettlement.done) {
      if (hasExistingNayaSettlementForSale(params.existingPayments, task)) {
        task.nayaSettlement.done = true;
      } else {
        try {
          const res = await params.recordPayment(
            task.nayaSettlement.customerId,
            task.nayaSettlement.amount,
            task.nayaSettlement.method,
            task.nayaSettlement.note,
            task.nayaSettlement.bankAccountId,
          );
          if (res.ok) {
            task.nayaSettlement.done = true;
          } else {
            errors.push(res.error ?? "Naya settlement retry failed");
          }
        } catch (err) {
          errors.push(err instanceof Error ? err.message : "Network error");
        }
      }
    }

    if (task.draftIdToDelete && !task.draftDone) {
      try {
        const res = await params.deleteDraft(params.orgId, task.draftIdToDelete);
        if (res.ok) {
          task.draftDone = true;
        }
      } catch {
        // Keep draftDone = false so next reconnect/reopen retries cleanly.
      }
    }

    const nayaFinished = !task.nayaSettlement || task.nayaSettlement.done;
    const draftFinished = !task.draftIdToDelete || task.draftDone;
    if (nayaFinished && draftFinished) {
      completedCount += 1;
    } else {
      remaining.push(task);
    }
  }

  return { remaining, completedCount, errors };
}
