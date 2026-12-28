"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useAuth } from "@/components/auth-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { sectorAllowsRoute } from "@/lib/sector-features";
import { AppShell } from "@/components/shell/app-shell";
import { ProMain } from "@/components/ui/pro-shell";
import { useLocale } from "@/lib/i18n/locale-provider";

const SHOP_PREFIXES = [
  "/dashboard",
  "/sales",
  "/vat",
  "/stock",
  "/suppliers",
  "/jobs",
  "/schedule",
  "/workforce",
  "/vehicles",
  "/bills",
  "/customers",
  "/banking",
  "/assets",
  "/teams",
  "/job-costing",
  "/expenses",
  "/reports",
  "/returns",
  "/textile",
  "/pulse",
];

function isShopPath(pathname: string): boolean {
  return SHOP_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** Redirect data_entry (and future restricted roles) away from blocked shop routes. */
export function ShopRouteGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { canAccessShopRoute, canAccessSettingsPath, org, subscription, ready, isPlatformAdmin } = useSubscription();
  const { locale, t } = useLocale();
  const { user, loading, refresh, logout } = useAuth();
  const guarded = isShopPath(pathname) || pathname === "/settings" || pathname.startsWith("/settings/");
  const unavailable = guarded && ready && !isPlatformAdmin &&
    !subscription.isDemo && (!user || !org.isAuthenticated || !org.id);
  const sectorBlocked = ready && !isPlatformAdmin && !sectorAllowsRoute(org.sector, pathname);
  const roleBlocked = ready && org.isAuthenticated && !isPlatformAdmin && (isShopPath(pathname) ? !canAccessShopRoute(pathname) : pathname.startsWith("/settings") && !canAccessSettingsPath(pathname));

  useEffect(() => {
    if (!roleBlocked || sectorBlocked) return;
    router.replace("/dashboard");
  }, [roleBlocked, sectorBlocked, router]);

  if (guarded && (!ready || loading)) return <main className="p-6 text-sm text-slate-600">{t("common.loading")}</main>;
  if (unavailable) return (
    <main className="mx-auto mt-12 max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm" data-ui="workspace-auth-recovery">
      <h1 className="text-xl font-bold text-slate-950">{user
        ? (locale === "si" ? "සාප්පුවට සම්බන්ධතාවය අවශ්‍යයි" : locale === "ta" ? "கடைக்கு இணைய இணைப்பு தேவை" : "Reconnect to your shop")
        : (locale === "si" ? "පිවිසීම අවශ්‍යයි" : locale === "ta" ? "உள்நுழைவு தேவை" : "Sign in required")}</h1>
      <p className="mt-2 text-sm text-slate-700">{user
        ? (locale === "si" ? "ඔබගේ පිවිසුම මතක ඇත. නොබැඳි බලපත්‍රය නැත හෝ කල් ඉකුත් වී ඇත. අන්තර්ජාලයට සම්බන්ධ වන්න." : locale === "ta" ? "உங்கள் உள்நுழைவு நினைவில் உள்ளது. ஆஃப்லைன் அனுமதி இல்லை அல்லது காலாவதியானது. இணையத்துடன் இணைக்கவும்." : "Your sign-in is remembered. Offline access is unavailable or expired. Connect to the internet to verify your workspace.")
        : (locale === "si" ? "මෙම උපාංගයේ වලංගු සැසියක් නැත." : locale === "ta" ? "இந்த சாதனத்தில் செல்லுபடியாகும் அமர்வு இல்லை." : "No valid session is available on this device.")}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {user ? <><button type="button" onClick={() => void refresh()} className="rounded-xl bg-teal-700 px-4 py-2.5 font-semibold text-white">{locale === "si" ? "නැවත උත්සාහ කරන්න" : locale === "ta" ? "மீண்டும் முயலவும்" : "Try again"}</button>
          <button type="button" onClick={() => void logout()} className="rounded-xl border px-4 py-2.5 text-sm font-medium">{t("sub.sign_out")}</button></>
          : <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="rounded-xl bg-teal-700 px-4 py-2.5 font-semibold text-white">{locale === "si" ? "පිවිසෙන්න" : locale === "ta" ? "உள்நுழையவும்" : "Sign in"}</Link>}
      </div>
    </main>
  );
  if (sectorBlocked || roleBlocked) {
    return <AppShell><ProMain><section data-ui="workspace-route-blocked" className="rounded-2xl border border-sky-100 bg-white p-6 shadow-sm">
      <h1 className="text-2xl font-bold text-slate-900">{locale === "si" ? "මෙම පිටුව ඔබගේ ව්‍යාපාර ආකෘතියට අයත් නොවේ" : locale === "ta" ? "இந்தப் பக்கம் உங்கள் வணிக வகைக்குக் கிடைக்காது" : "This page is unavailable for your workspace"}</h1>
      <Link href="/dashboard" className="mt-5 inline-flex rounded-xl bg-teal-600 px-4 py-3 text-sm font-semibold text-white">{t("nav.dashboard")}</Link>
    </section></ProMain></AppShell>;
  }
  return children;
}
