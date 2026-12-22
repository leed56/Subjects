"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useAppStore } from "@/lib/store/use-app-store";
import { finalizeSaleWithTenders } from "@/lib/supabase/sale-tender-client";
import { isLikelyOfflineOrNetworkError } from "@/lib/offline/atomic-sale-queue";
import { notifyLocalPosChanged, POS_CHANGED, refreshLocalPosSnapshot, verifyLocalPosAccess } from "@/lib/offline/local-pos";
import { canUseLocalGroceryPos, OFFLINE_CASH_POS_SECTORS } from "@/lib/offline/local-pos-access";
import { acknowledgeSale, blockSale, countPendingSales, listSales, retrySale, type PosSale } from "../../public/pos-offline-db.js";

export function LocalPosSync() {
  const { user } = useAuth();
  const { locale } = useLocale();
  const { org, ready, can, subscription } = useSubscription();
  const { applySyncedPosSale, ready: storeReady, cloudSyncing, syncConflict } = useAppStore();
  const [entries, setEntries] = useState<PosSale[]>([]);
  const [otherPending, setOtherPending] = useState(0);
  const [loadedScope, setLoadedScope] = useState("");
  const lock = useRef(false);
  const orgId = org.id;
  const userId = user?.id;
  const scoped = ready && storeReady && !!orgId && !!userId && org.isAuthenticated && OFFLINE_CASH_POS_SECTORS.has(org.sector);
  const eligible = scoped && can("write") && canUseLocalGroceryPos(subscription, org.sector) && !cloudSyncing && !syncConflict;

  useEffect(() => {
    if (!scoped || !orgId || !userId) { setEntries([]); setOtherPending(0); setLoadedScope(""); return; }
    if (!eligible) {
      let active = true;
      void Promise.all([listSales(orgId, userId), countPendingSales(orgId)]).then(([own, total]) => {
        if (!active) return;
        setEntries(own); setOtherPending(Math.max(0, total - own.length)); setLoadedScope(orgId + ":" + userId);
      }).catch(() => {});
      return () => { active = false; };
    }
    let cancelled = false;
    let refreshing = false;
    let lastSnapshot = 0;
    const read = async () => {
      const [pending, total] = await Promise.all([listSales(orgId, userId), countPendingSales(orgId)]);
      if (!cancelled) { setEntries(pending); setOtherPending(Math.max(0, total - pending.length)); setLoadedScope(orgId + ":" + userId); }
      return pending;
    };
    const run = async () => {
      if (lock.current || cancelled) return;
      lock.current = true;
      try {
        const pending = await read();
        if (!navigator.onLine) return;
        if (pending.length) {
          const access = await verifyLocalPosAccess(userId, orgId);
          if (!access || cancelled) return;
          for (const sale of pending) {
            if (cancelled || sale.status !== "pending") continue;
            const response = await finalizeSaleWithTenders(orgId, sale.payload, sale.createdAt);
            if (cancelled) return;
            if (response.ok && response.saleId) {
              const billNo = response.billNo ?? response.saleId;
              applySyncedPosSale(sale, billNo, response.total);
              await acknowledgeSale(sale.id, billNo);
              notifyLocalPosChanged();
            } else {
              const error = response.error ?? "Sale could not be synced.";
              if (isLikelyOfflineOrNetworkError(error)) break;
              await blockSale(sale.id, error);
            }
          }
          await read();
        }
        if (!refreshing && Date.now() - lastSnapshot > 5 * 60 * 1000) {
          refreshing = true;
          try {
            await refreshLocalPosSnapshot(userId, orgId);
            lastSnapshot = Date.now();
          } finally { refreshing = false; }
        }
      } catch {
        // Keep the durable queue intact and retry on the next connection or timer.
      } finally { lock.current = false; }
    };
    const changed = () => { void read().catch(() => {}); void run(); };
    const visible = () => { if (document.visibilityState === "visible") void run(); };
    const storage = (event: StorageEvent) => { if (event.key === POS_CHANGED) changed(); };
    void run();
    const timer = window.setInterval(() => void run(), 15000);
    window.addEventListener("online", changed);
    window.addEventListener(POS_CHANGED, changed);
    window.addEventListener("storage", storage);
    document.addEventListener("visibilitychange", visible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("online", changed);
      window.removeEventListener(POS_CHANGED, changed);
      window.removeEventListener("storage", storage);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [scoped, eligible, orgId, userId, applySyncedPosSale]);

  if (!scoped || loadedScope !== orgId + ":" + userId || (!entries.length && !otherPending)) return null;
  const blocked = entries.filter(entry => entry.status === "blocked");
  return (
    <aside className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950" role="status">
      {entries.length > 0 && <strong>{locale === "si" ? `සමමුහුර්ත කිරීමට ඉතිරි මුදල් බිල්පත් ${entries.length}යි.` : locale === "ta" ? `${entries.length} பண பில்கள் ஒத்திசைவுக்காகக் காத்திருக்கின்றன.` : `${entries.length} local cash sale(s) awaiting sync.`}</strong>}
      {otherPending > 0 && <span> {locale === "si" ? `වෙනත් පිවිසුමක ඉතිරි බිල්පත් ${otherPending}ක් ඇත. ඒ ගිණුමෙන් පිවිසෙන්න.` : locale === "ta" ? `வேறு கணக்கில் ${otherPending} பில்கள் நிலுவையில் உள்ளன. அந்தக் கணக்கில் உள்நுழையவும்.` : `${otherPending} pending bill(s) belong to another login on this device. Sign in as that user to sync them.`}</span>}
      {!eligible && !cloudSyncing && <span> Active offline access is required to sync. The records remain on this device.</span>}
      {blocked.length > 0 && <details className="mt-1">
        <summary className="cursor-pointer">{blocked.length} need attention</summary>
        <p>Check stock and access before retrying. Do not collect cash again.</p>
        {blocked.map(entry => <p key={entry.id} className="mt-1">
          {entry.id} · {entry.error}{" "}
          <button type="button" className="underline" onClick={() => void retrySale(entry.id).then(notifyLocalPosChanged)}>Retry</button>
        </p>)}
      </details>}
    </aside>
  );
}
