"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useLocale } from "@/lib/i18n/locale-provider";
import { LOCALE_NAMES, nextLocale } from "@/lib/i18n/translations";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useShopNav } from "@/components/shell/use-shop-nav";
import { NAV_ICON_BY_HREF } from "@/components/shell/nav-icons";
import { GroceryRetailNavigation } from "@/components/shell/grocery-retail-navigation";
import { SettingsIcon, BellIcon } from "@/components/ui/icons";
import type { NavItem } from "@/lib/nav-sections";
import { useCriticalAlertCount } from "@/lib/dashboard/use-critical-alert-count";
import { GlobalSearch } from "@/components/shell/global-search";
import { WorkspaceProfileMenu } from "@/components/shell/workspace-profile-menu";
import { usePwaInstall } from "@/components/pwa-install-prompt";

function navLabel(item: NavItem, locale: "si" | "en" | "ta", t: (key: string) => string): string {
  if (locale === "si" && item.labelSi) return item.labelSi;
  if (locale === "ta" && item.labelTa) return item.labelTa;
  if (locale === "en" && item.labelEn) return item.labelEn;
  return item.labelKey ? t(item.labelKey) : item.labelEn ?? item.labelSi ?? item.href;
}

function NavLink({ item, active, locale, t }: { item: NavItem; active: boolean; locale: "si" | "en" | "ta"; t: (key: string) => string }) {
  const Icon = NAV_ICON_BY_HREF[item.href] ?? SettingsIcon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`group flex min-h-10 items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium transition ${
        active
          ? "bg-teal-400/15 text-white ring-1 ring-inset ring-teal-300/15"
          : "text-slate-300 hover:bg-white/[0.06] hover:text-white"
      }`}
    >
      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${active ? "bg-teal-400/15 text-teal-300" : "text-slate-400 group-hover:text-slate-200"}`}>
        <Icon className="h-4.5 w-4.5" />
      </span>
      <span className="truncate font-sinhala">{navLabel(item, locale, t)}</span>
      {active && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-teal-300" />}
    </Link>
  );
}

/** Desktop left sidebar — persistent, grouped navigation with a strong
 * brand anchor and quiet inactive states so the content remains primary. */
export function Sidebar() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try { setCollapsed(localStorage.getItem("lakbiz.sidebar.collapsed") === "1"); } catch { /* storage unavailable */ }
  }, []);
  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    try { localStorage.setItem("lakbiz.sidebar.collapsed", next ? "1" : "0"); } catch { /* session-only preference */ }
  };
  const { locale, setLocale, t } = useLocale();
  const { isPlatformAdmin, org } = useSubscription();
  const { canInstallPrompt, isStandalone, isIosSafari, promptInstall } = usePwaInstall();
  const [installTip, setInstallTip] = useState(false);
  const { sections, managementItems } = useShopNav();
  const criticalAlertCount = useCriticalAlertCount();
  const allItems = [...sections.flatMap((section) => section.items), ...managementItems];
  // Nested workspaces such as /stock/advanced must not make both /stock and
  // the more-specific child item look active. Longest matching href wins.
  const activeHref = allItems
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <aside className={`sticky top-0 hidden h-dvh self-start shrink-0 flex-col border-r border-white/[0.06] lg:flex ${collapsed ? "w-[72px]" : org.sector === "grocery" ? "w-[220px]" : "w-64"} ${org.sector === "grocery" ? "bg-[#0b1729]" : "bg-[#08111f]"}`}>
      <div className={collapsed ? "flex shrink-0 flex-col items-center gap-2 border-b border-white/[0.06] py-3" : `flex shrink-0 items-center gap-2 border-b border-white/[0.06] ${org.sector === "grocery" ? "h-[72px] px-3.5" : "h-20 px-5"}`}>
        <Link href={isPlatformAdmin ? "/admin" : "/dashboard"} aria-label="LakBiz" className="flex min-w-0 flex-1 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-sm font-bold text-white">L</span>
          <div className={collapsed ? "hidden" : "min-w-0 leading-tight"}>
            <span className="block truncate text-lg font-bold tracking-tight text-white">LakBiz</span>
            <span className="mt-0.5 block truncate text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">{org.sector === "grocery" ? "Retail POS" : "Business workspace"}</span>
          </div>
        </Link>
        {/* Persistent, header-level alert badge — expired lots, blocked
            batches and critical low-stock items surface from anywhere in
            the app, not only by scrolling to the dashboard's own "Needs
            attention" card. See useCriticalAlertCount for scope. ac_hvac
            excluded: it has its own richer, job-based alerts bell today,
            but only on the mobile top bar (MobileNav's AcAlertsBell) —
            desktop has no equivalent yet. Not adding this stock-based
            badge there instead, since it would show a different number
            than mobile for the same org; that gap stays open. */}
        {!isPlatformAdmin && org.sector !== "ac_hvac" && (
          <Link
            href="/dashboard"
            aria-label={criticalAlertCount > 0 ? `${criticalAlertCount} alerts need attention` : "No alerts"}
            className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-white/[0.06] hover:text-white"
          >
            <BellIcon className="h-4.5 w-4.5" />
            {criticalAlertCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white ring-2 ring-[#08111f]">
                {criticalAlertCount > 99 ? "99+" : criticalAlertCount}
              </span>
            )}
          </Link>
        )}
      </div>

      <button type="button" onClick={toggleSidebar} aria-expanded={!collapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"} className="mx-3 mt-1 flex min-h-8 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-teal-400">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /><path d={collapsed ? "m13 9 3 3-3 3" : "m16 9-3 3 3 3"} /></svg>
      </button>
      <div className={collapsed ? "shrink-0 px-3 pt-2 [&>button]:w-full [&>button]:justify-center [&>button>span]:sr-only [&>button>kbd]:hidden" : "shrink-0 px-3 pt-1"}>
        <GlobalSearch />
      </div>

      {/* `min-h-0` is load-bearing here, not decorative: a flex item's
          default min-height is `auto` (its content size), so without this
          the nav never actually shrinks to the space `flex-1` gives it —
          it overflows the fixed-height `<aside>` above instead of
          scrolling within itself, silently clipping whatever section
          lands past the viewport (reported: "Inventory" cut off at some
          viewport heights). `overflow-y-auto` alone does nothing until
          the flex item is allowed to be smaller than its content. */}
      {collapsed ? (
        <nav aria-label="Primary" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 py-3">
          {Array.from(new Map(allItems.map(item => [item.href, item])).values()).map(item => {
            const Icon = NAV_ICON_BY_HREF[item.href] ?? SettingsIcon;
            const label = navLabel(item, locale, t);
            return <Link key={item.href} href={item.href} title={label} aria-label={label} aria-current={activeHref === item.href ? "page" : undefined} className={`flex min-h-11 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:ring-teal-400 ${activeHref === item.href ? "bg-teal-400/15 text-teal-200" : "text-slate-300 hover:bg-white/10"}`}><Icon className="h-5 w-5" /></Link>;
          })}
          {isPlatformAdmin && <Link href="/admin" title={t("admin.nav")} aria-label={t("admin.nav")} className="flex min-h-11 items-center justify-center rounded-lg text-teal-200 hover:bg-white/10"><SettingsIcon className="h-5 w-5" /></Link>}
        </nav>
      ) : org.sector === "grocery" ? (
        <GroceryRetailNavigation items={allItems} activeHref={activeHref} locale={locale} t={t} />
      ) : (
      <nav
        className="min-h-0 flex-1 overflow-y-auto px-3 py-3 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.14)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-white/[0.14]"
        aria-label="Primary"
      >
        {sections.map((section, i) => (
          <div key={section.labelKey ?? "root"} className={i > 0 ? "mt-6" : ""}>
            {section.labelKey && <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">{t(section.labelKey)}</p>}
            <div className="space-y-1">
              {section.items.map((item) => <NavLink key={item.href} item={item} active={activeHref === item.href} locale={locale} t={t} />)}
            </div>
          </div>
        ))}

        {managementItems.length > 0 && (
          <div className="mt-6">
            <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">{t("nav.section.management")}</p>
            <div className="space-y-1">
              {managementItems.map((item) => <NavLink key={item.href} item={item} active={activeHref === item.href} locale={locale} t={t} />)}
            </div>
          </div>
        )}

        {isPlatformAdmin && (
          <div className="mt-6 border-t border-white/[0.07] pt-5">
            <Link href="/admin" className="flex min-h-10 items-center justify-center rounded-xl border border-teal-300/15 bg-teal-400/10 px-3 py-2.5 text-sm font-semibold text-teal-200 transition hover:bg-teal-400/15 hover:text-white">{t("admin.nav")}</Link>
          </div>
        )}
      </nav>
      )}

      <div className={collapsed ? "shrink-0 border-t border-white/[0.06] p-2 [&>div>button]:justify-center [&>div>button]:px-0 [&>div>button>span:nth-child(2)]:hidden [&>div>button>svg]:hidden [&>div>section]:right-auto [&>div>section]:w-64" : "shrink-0 border-t border-white/[0.06] p-2.5"}>
        {!isStandalone && !isPlatformAdmin && (
          <div className="mb-1.5">
            <button
              type="button"
              onClick={async () => {
                if (canInstallPrompt) {
                  setInstallTip(false);
                  await promptInstall();
                } else {
                  setInstallTip((prev) => !prev);
                }
              }}
              title={locale === "si" ? "ඇප් එක ස්ථාපනය කරන්න (Offline)" : locale === "ta" ? "ஆப்பை நிறுவவும் (Offline)" : "Install App (Offline)"}
              className="flex min-h-9 w-full items-center justify-center gap-2 rounded-lg border border-teal-400/25 bg-teal-500/15 px-2 py-1.5 text-xs font-semibold text-teal-100 transition hover:bg-teal-500/25"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
              </svg>
              {!collapsed && (
                <span className="truncate">
                  {locale === "si"
                    ? "ඇප් එක ස්ථාපනය කරන්න"
                    : locale === "ta"
                      ? "ஆப்பை நிறுவவும்"
                      : "Install App (Offline)"}
                </span>
              )}
            </button>
            {installTip && !collapsed && (
              <p className="mt-1 rounded-lg bg-slate-900/90 px-2.5 py-1.5 text-[11px] leading-snug text-slate-300 ring-1 ring-white/10">
                {isIosSafari
                  ? t("pwa.ios_hint")
                  : locale === "si"
                    ? "Chrome/Edge හි Address Bar දකුණු කෙළවරේ Install අයිකනය (හෝ ⋮ → Install app) ක්ලික් කරන්න."
                    : locale === "ta"
                      ? "Chrome/Edge முகவரிப் பட்டியில் உள்ள Install ஐகானை (அல்லது ⋮ → Install app) கிளிக் செய்யவும்."
                      : "Click the Install icon in the Chrome/Edge address bar (or menu ⋮ → Install app)."}
              </p>
            )}
          </div>
        )}
        <WorkspaceProfileMenu />
        {/* Desktop had no language control at all before this — only the
            mobile top bar could switch locale. Cycles si → en → ta → si. */}
        <button
          type="button"
          onClick={() => setLocale(nextLocale(locale))}
          className="mt-1 flex min-h-9 w-full items-center justify-between rounded-lg px-2 py-1.5 text-sm font-medium text-slate-300 transition hover:bg-white/[0.06] hover:text-white"
        >
          <span>{collapsed ? locale.toUpperCase() : LOCALE_NAMES[locale]}</span>
          <span className={collapsed ? "sr-only" : "text-xs font-semibold text-teal-300/80"}>{LOCALE_NAMES[nextLocale(locale)]} →</span>
        </button>
      </div>
    </aside>
  );
}
