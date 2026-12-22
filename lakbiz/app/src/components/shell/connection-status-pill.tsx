"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useOnlineStatus } from "@/lib/offline/connectivity";
import { POS_CHANGED } from "@/lib/offline/local-pos";
import { useAppStore } from "@/lib/store/use-app-store";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { listSales } from "../../../public/pos-offline-db.js";

export type ConnectionIndicatorState = "online" | "offline" | "syncing" | "attention";

export function ConnectionStatusPill({
  appearance = "dark",
  collapsed = false,
}: {
  appearance?: "dark" | "light";
  collapsed?: boolean;
}) {
  const isOnline = useOnlineStatus();
  const { user } = useAuth();
  const { locale } = useLocale();
  const { org, isPlatformAdmin } = useSubscription();
  const {
    cloudSyncing,
    cloudSyncError,
    syncConflict,
    offlinePendingSync,
    offlinePendingChangeCount,
  } = useAppStore();
  const [localPending, setLocalPending] = useState(0);
  const [localBlocked, setLocalBlocked] = useState(0);

  useEffect(() => {
    if (!org.id || !user?.id || !org.isAuthenticated) {
      setLocalPending(0);
      setLocalBlocked(0);
      return;
    }
    let active = true;
    const refresh = () => {
      void listSales(org.id!, user.id)
        .then((rows) => {
          if (!active) return;
          setLocalPending(rows.length);
          setLocalBlocked(rows.filter((r) => r.status === "blocked").length);
        })
        .catch(() => {});
    };
    refresh();
    window.addEventListener(POS_CHANGED, refresh);
    const timer = window.setInterval(refresh, 15000);
    return () => {
      active = false;
      window.removeEventListener(POS_CHANGED, refresh);
      window.clearInterval(timer);
    };
  }, [org.id, org.isAuthenticated, user?.id]);

  if (isPlatformAdmin || !org.isAuthenticated) return null;

  const totalPending = localPending + (offlinePendingSync ? Math.max(offlinePendingChangeCount, 1) : 0);
  const needsAttention = Boolean(cloudSyncError || syncConflict || localBlocked > 0);
  const state: ConnectionIndicatorState = needsAttention
    ? "attention"
    : !isOnline
      ? "offline"
      : cloudSyncing
        ? "syncing"
        : "online";

  const labels: Record<ConnectionIndicatorState, Record<"en" | "si" | "ta", string>> = {
    online: { en: "Online", si: "මාර්ගගතයි", ta: "இணையத்தில்" },
    offline: { en: "Offline", si: "නොබැඳි", ta: "இணைப்பில்லை" },
    syncing: { en: "Syncing", si: "සමමුහුර්ත වේ", ta: "ஒத்திசைக்கிறது" },
    attention: { en: "Sync needs attention", si: "සමමුහුර්ත දෝෂයකි", ta: "ஒத்திசைவு கவனம் தேவை" },
  };

  const dotClass =
    state === "online"
      ? "bg-emerald-400"
      : state === "offline"
        ? "bg-amber-400"
        : state === "syncing"
          ? "bg-sky-400 animate-pulse"
          : "bg-rose-500 animate-pulse";

  const pillClass =
    appearance === "dark"
      ? state === "attention"
        ? "border-rose-400/35 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
        : state === "offline"
          ? "border-amber-400/30 bg-amber-500/12 text-amber-200 hover:bg-amber-500/20"
          : "border-white/[0.08] bg-white/[0.04] text-slate-300 hover:bg-white/[0.08] hover:text-white"
      : state === "attention"
        ? "border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100"
        : state === "offline"
          ? "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
          : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100";

  const label = labels[state][locale];
  const fullTitle = totalPending > 0 ? `${label} (${totalPending})` : label;

  return (
    <Link
      href="/settings/sync"
      title={fullTitle}
      aria-label={fullTitle}
      className={`mb-1.5 flex min-h-8 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${collapsed ? "justify-center px-0" : "justify-between"} ${pillClass}`}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
        {!collapsed && <span className="truncate">{label}</span>}
      </span>
      {!collapsed && totalPending > 0 && (
        <span className="shrink-0 rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-amber-200">
          {totalPending}
        </span>
      )}
    </Link>
  );
}
