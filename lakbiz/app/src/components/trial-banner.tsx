"use client";

import Link from "next/link";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";

export function TrialBanner() {
  const { t } = useLocale();
  const { ready, org, subscription, daysLeftInTrial, isReadOnly, isPlatformAdmin } =
    useSubscription();

  if (!ready || isPlatformAdmin) return null;
  if (!org.isAuthenticated && !subscription.isDemo) return null;

  if (subscription.status === "active") return null;

  if (isReadOnly) {
    return (
      <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
        {t("sub.read_only")}{" "}
        <Link href="/settings/plans" className="font-semibold underline">
          {t("sub.upgrade_now")}
        </Link>
      </div>
    );
  }

  if (subscription.status === "trialing" && daysLeftInTrial != null) {
    return (
      <div className="border-b border-teal-200 bg-teal-50 px-4 py-1.5 text-center text-xs font-medium text-teal-950 sm:text-sm">
        {t("sub.trial_days_left").replace("{days}", String(daysLeftInTrial))}.{" "}
        <Link href="/settings/plans" className="font-semibold underline">
          {t("sub.choose_plan")}
        </Link>
      </div>
    );
  }

  return null;
}
