// Only a confirmed, matching sale can be removed from the pending queue.
import { acknowledgeSale, blockSale, listSales, type PosSale } from "../../../public/pos-offline-db.js";
import type { FinalizeSaleWithTendersInput, FinalizeSaleWithTendersResult } from "@/lib/supabase/sale-tender-client";
import { isLikelyOfflineOrNetworkError } from "./atomic-sale-queue";
import { toMinorUnits } from "@/lib/format";

const activeScopes = new Set<string>();
type DrainInput = {
  orgId: string;
  userId: string;
  finalize: (orgId: string, input: FinalizeSaleWithTendersInput, occurredAt: string) => Promise<FinalizeSaleWithTendersResult>;
  cancelled?: () => boolean;
  onAcknowledged?: (sale: PosSale, billNo: string, total: number) => void;
  onChanged?: () => void;
};

/** Use the same lock across tabs, with server-side sale idempotency as the
 * fallback when Web Locks are unavailable (older browser/embedded webview). */
export async function drainLocalPosQueue(input: DrainInput): Promise<void> {
  const { orgId, userId, finalize, cancelled = () => false, onAcknowledged, onChanged } = input;
  const key = "lakbiz-local-pos-drain:" + orgId;
  if (activeScopes.has(key)) return;
  activeScopes.add(key);
  const drain = async () => {
    // Load after acquiring the lock, not from a stale React state snapshot.
    const pending = await listSales(orgId, userId);
    for (const sale of pending) {
      if (cancelled()) return;
      if (sale.status !== "pending") continue;
      let response: FinalizeSaleWithTendersResult;
      try { response = await finalize(orgId, sale.payload, sale.createdAt); }
      catch { return; } // The server may have committed. Preserve the original ID.
      if (cancelled()) return;
      if (response.ok) {
        const amount = sale.payload.tenders[0]?.amount;
        if (response.saleId !== sale.id || !response.billNo || response.total == null || !Number.isFinite(response.total)) return;
        if (amount == null || toMinorUnits(response.total) !== toMinorUnits(amount)) {
          await blockSale(sale.id, "Cloud bill total differs from the saved cash amount. Review the original bill before retrying.");
          onChanged?.();
          continue;
        }
        const acknowledged = await acknowledgeSale(sale.id, response.billNo);
        if (acknowledged) {
          // A presentation/cache failure must not turn a committed sale into a new bill.
          try { onAcknowledged?.(sale, response.billNo, response.total); }
          finally { onChanged?.(); }
        }
      } else {
        const error = response.error ?? "Sale could not be synced.";
        if (response.retryable || isLikelyOfflineOrNetworkError(error)) return;
        await blockSale(sale.id, error);
        onChanged?.();
      }
    }
  };
  try {
    if (typeof navigator !== "undefined" && navigator.locks?.request) {
      await navigator.locks.request(key, { ifAvailable: true }, async lock => { if (lock) await drain(); });
    } else {
      await drain();
    }
  } finally { activeScopes.delete(key); }
}
