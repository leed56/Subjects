import type { FinalizeSaleWithTendersInput, FinalizeSaleWithTendersResult } from "@/lib/supabase/sale-tender-client";
import type { PaymentMethod } from "@/lib/types";

export interface OfflineNayaSettlement {
  customerId: string;
  amount: number;
  method: PaymentMethod;
  note: string;
  bankAccountId?: string;
}

export interface OfflineAtomicSaleEntry {
  saleId: string;
  offlineBillNo: string;
  queuedAt: string;
  payload: FinalizeSaleWithTendersInput;
  /** Optional mixed-sale cash portion for Cash Shift Z-Report */
  cashTenderAmount?: number;
  /** Optional extra payment toward customer's previous Naya */
  nayaSettlement?: OfflineNayaSettlement;
  lastError?: string;
}

const QUEUE_PREFIX = "lakbiz-offline-atomic-sales:";

function queueKey(orgId: string) {
  return `${QUEUE_PREFIX}${orgId || "default"}`;
}

export function isLikelyOfflineOrNetworkError(errorMessage: string | null | undefined): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const msg = (errorMessage ?? "").toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network error") ||
    msg.includes("load failed") ||
    msg.includes("offline") ||
    msg.includes("fetch failed")
  );
}

export function readOfflineAtomicSales(orgId: string): OfflineAtomicSaleEntry[] {
  if (typeof window === "undefined" || !orgId) return [];
  try {
    const raw = window.localStorage.getItem(queueKey(orgId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OfflineAtomicSaleEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeOfflineAtomicSales(orgId: string, entries: OfflineAtomicSaleEntry[]): void {
  if (typeof window === "undefined" || !orgId) return;
  try {
    if (entries.length === 0) {
      window.localStorage.removeItem(queueKey(orgId));
    } else {
      window.localStorage.setItem(queueKey(orgId), JSON.stringify(entries));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function enqueueOfflineAtomicSale(
  orgId: string,
  entry: OfflineAtomicSaleEntry,
): OfflineAtomicSaleEntry[] {
  const current = readOfflineAtomicSales(orgId);
  const exists = current.some((item) => item.saleId === entry.saleId);
  const next = exists
    ? current.map((item) => (item.saleId === entry.saleId ? entry : item))
    : [...current, entry];
  writeOfflineAtomicSales(orgId, next);
  return next;
}

export interface FlushOfflineSalesResult {
  syncedCount: number;
  remainingCount: number;
  firstError?: string;
}

/**
 * Replays queued offline atomic sales in FIFO order using each sale's original
 * idempotent `saleId`, removing each entry as soon as it commits to Supabase.
 */
export async function flushOfflineAtomicSales(
  orgId: string,
  finalizeFn: (
    organizationId: string,
    input: FinalizeSaleWithTendersInput,
  ) => Promise<FinalizeSaleWithTendersResult>,
  settleNayaFn?: (settlement: OfflineNayaSettlement) => Promise<{ ok: boolean; error?: string }>,
): Promise<FlushOfflineSalesResult> {
  const queue = readOfflineAtomicSales(orgId);
  if (queue.length === 0) {
    return { syncedCount: 0, remainingCount: 0 };
  }

  let syncedCount = 0;
  let firstError: string | undefined;
  const remaining: OfflineAtomicSaleEntry[] = [];

  for (let i = 0; i < queue.length; i++) {
    const entry = queue[i];
    try {
      const res = await finalizeFn(orgId, entry.payload);
      if (!res.ok) {
        firstError = firstError ?? (res.error || "Sync failed");
        remaining.push({ ...entry, lastError: res.error || "Sync failed" });
        // Stop on network drop; keep remaining entries untouched
        if (isLikelyOfflineOrNetworkError(res.error)) {
          remaining.push(...queue.slice(i + 1));
          break;
        }
        continue;
      }
      if (entry.nayaSettlement && settleNayaFn) {
        await settleNayaFn(entry.nayaSettlement).catch(() => {});
      }
      syncedCount += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      firstError = firstError ?? msg;
      remaining.push({ ...entry, lastError: msg });
      remaining.push(...queue.slice(i + 1));
      break;
    }
  }

  writeOfflineAtomicSales(orgId, remaining);
  return { syncedCount, remainingCount: remaining.length, firstError };
}
