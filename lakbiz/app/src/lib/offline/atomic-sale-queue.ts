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
  cashTenderAmount?: number;
  nayaSettlement?: OfflineNayaSettlement;
  lastError?: string;
  retryable?: boolean;
  saleSynced?: boolean;
  billNo?: string;
}

const QUEUE_PREFIX = "lakbiz-offline-atomic-sales:";
function queueKey(orgId: string) { return QUEUE_PREFIX + (orgId || "default"); }

export function isLikelyOfflineOrNetworkError(errorMessage: string | null | undefined): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const msg = (errorMessage ?? "").toLowerCase();
  return ["failed to fetch", "networkerror", "network error", "load failed", "offline", "fetch failed", "timed out", "timeout", "connection reset", "connection lost", "aborted", "sale confirmation incomplete", "service unavailable", "bad gateway", "gateway time-out"]
    .some(part => msg.includes(part));
}

export function readOfflineAtomicSalesStrict(orgId: string): OfflineAtomicSaleEntry[] {
  if (typeof window === "undefined" || !orgId) return [];
  const raw = window.localStorage.getItem(queueKey(orgId));
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("The saved offline queue could not be read.");
  return parsed as OfflineAtomicSaleEntry[];
}

export function readOfflineAtomicSales(orgId: string): OfflineAtomicSaleEntry[] {
  try { return readOfflineAtomicSalesStrict(orgId); } catch { return []; }
}

export function writeOfflineAtomicSales(orgId: string, entries: OfflineAtomicSaleEntry[]): void {
  if (typeof window === "undefined" || !orgId) throw new Error("Local storage is unavailable.");
  if (entries.length === 0) window.localStorage.removeItem(queueKey(orgId));
  else window.localStorage.setItem(queueKey(orgId), JSON.stringify(entries));
}

export function enqueueOfflineAtomicSale(orgId: string, entry: OfflineAtomicSaleEntry): OfflineAtomicSaleEntry[] {
  const current = readOfflineAtomicSalesStrict(orgId);
  const next = current.some(item => item.saleId === entry.saleId)
    ? current.map(item => item.saleId === entry.saleId ? entry : item) : [...current, entry];
  writeOfflineAtomicSales(orgId, next);
  return next;
}

function updateEntry(orgId: string, saleId: string, update: (entry: OfflineAtomicSaleEntry) => OfflineAtomicSaleEntry | null) {
  const current = readOfflineAtomicSalesStrict(orgId);
  const next = current.flatMap(entry => {
    if (entry.saleId !== saleId) return [entry];
    const updated = update(entry);
    return updated ? [updated] : [];
  });
  writeOfflineAtomicSales(orgId, next);
}

export function resolveOfflineSettlementReview(orgId: string, saleId: string): void {
  updateEntry(orgId, saleId, entry => entry.saleSynced && entry.nayaSettlement ? null : entry);
}

export interface FlushOfflineSalesResult {
  syncedCount: number;
  remainingCount: number;
  firstError?: string;
}

/** Legacy sales use their original idempotency key. Separate customer payments need manual reconciliation. */
export async function flushOfflineAtomicSales(
  orgId: string,
  finalizeFn: (organizationId: string, input: FinalizeSaleWithTendersInput) => Promise<FinalizeSaleWithTendersResult>,
  retryBlocked = true,
): Promise<FlushOfflineSalesResult> {
  const queue = readOfflineAtomicSalesStrict(orgId);
  let syncedCount = 0;
  let firstError: string | undefined;
  for (const entry of queue) {
    if (entry.saleSynced || (!retryBlocked && entry.lastError && !entry.retryable && !isLikelyOfflineOrNetworkError(entry.lastError))) continue;
    try {
      const response = await finalizeFn(orgId, entry.payload);
      if (!response.ok || response.saleId !== entry.saleId) {
        const error = response.error || "Sale confirmation incomplete. Retry the same bill.";
        firstError ??= error;
        const retryable = Boolean(response.retryable || isLikelyOfflineOrNetworkError(error));
        updateEntry(orgId, entry.saleId, current => ({ ...current, lastError: error, retryable }));
        if (retryable) break;
        continue;
      }
      // Persist the sale acknowledgement before exposing a separate payment for review.
      // Never retry a payment automatically when its outcome may be unknown.
      updateEntry(orgId, entry.saleId, current => current.nayaSettlement
        ? { ...current, saleSynced: true, billNo: response.billNo ?? response.saleId, lastError: undefined, retryable: undefined }
        : null);
      syncedCount++;
    } catch (err) {
      const error = err instanceof Error ? err.message : "Sync failed";
      firstError ??= error;
      // A thrown transport/storage error may occur after the server committed.
      try { updateEntry(orgId, entry.saleId, current => ({ ...current, lastError: error, retryable: true })); } catch {}
      break;
    }
  }
  return { syncedCount, remainingCount: readOfflineAtomicSales(orgId).length, firstError };
}