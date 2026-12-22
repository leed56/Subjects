"use client";

import Link from "next/link";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useOnlineStatus } from "@/lib/offline/connectivity";
import { useSubscription } from "@/lib/subscription/subscription-provider";

export function OfflineBanner() {
  const isOnline = useOnlineStatus();
  const { t } = useLocale();
  const { org, isPlatformAdmin, can } = useSubscription();

  if (isPlatformAdmin || !org.isAuthenticated) return null;

  if (isOnline) return null;

  const hasOfflinePlan = can("offline");

  // Do not interrupt permitted offline work with a loud top banner — the quiet
  // ConnectionStatusPill in the sidebar/header indicates Offline status & pending
  // queue count without obstructing checkout or workspace workflows.
  if (hasOfflinePlan) return null;

  return (
    <div
      role="alert"
      aria-live="polite"
      className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-center text-sm text-rose-900"
    >
      {t("offline.no_internet_readonly")}{" "}
      <Link href="/settings/plans" className="font-black underline">
        {t("sub.upgrade_now")}
      </Link>
    </div>
  );
}
