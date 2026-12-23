"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangleIcon,
  BillsIcon,
  CalendarIcon,
  CartIcon,
  CheckIcon,
  CustomersIcon,
  PlusIcon,
  SalesIcon,
  StockIcon,
  SuppliersIcon,
} from "@/components/ui/icons";
import { formatLkrFixed, formatLkrCompact } from "@/lib/format";
import {
  buildRetailDashboardIntelligence,
  type DashboardPeriod,
  type RetailDashboardIntelligence,
} from "@/lib/dashboard/retail-intelligence";
import type { AppData } from "@/lib/store/types";
import { useLocale } from "@/lib/i18n/locale-provider";
import {
  groceryCategoryLabel,
  groceryUi,
} from "@/lib/grocery-localization";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { slDayKey } from "@/lib/reports/sales-summary";
import { fetchOrgReturnAccountingAdjustments, type ReturnAccountingAdjustment } from "@/lib/supabase/return-accounting-client";
import { fetchGroceryCategoryAudit, type CategoryAuditRow } from "@/lib/supabase/grocery-category-review-client";

function Panel({ children, className = "", id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm ${className}`}>
      {children}
    </section>
  );
}

function PanelHeading({ title, action, hint }: { title: string; action?: ReactNode; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-1.5">
      <div className="min-w-0">
        <h2 className="text-[15px] font-bold tracking-[-0.02em] text-slate-950">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

function StatCard({
  label,
  value,
  hint,
  icon,
  href,
}: {
  label: string;
  value: string;
  hint: ReactNode;
  icon: ReactNode;
  href?: string;
}) {
  const card = (
    <>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-xs font-semibold text-slate-500">{label}</p>
        <p className="mt-0.5 break-words tabular-nums text-lg font-bold tracking-[-0.05em] text-slate-950" title={value}>{value}</p>
        <div className="mt-0.5 text-[11px] leading-tight font-medium text-slate-500">{hint}</div>
      </div>
    </>
  );
  const className = "group flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 transition hover:border-teal-300 lg:[@media(min-height:760px)]:py-3";
  return href ? <Link href={href} className={className}>{card}</Link> : <div className={className}>{card}</div>;
}

function SalesChart({ intel, returnsIncluded }: { intel: RetailDashboardIntelligence; returnsIncluded: boolean }) {
  const { locale } = useLocale();
  const localizePeriodText = (value: string) => {
    const translations: Record<string, Record<"si" | "ta", string>> = {
      "Last 7 days": { si: "පසුගිය දින 7", ta: "கடந்த 7 நாட்கள்" },
      "This week": { si: "මෙම සතිය", ta: "இந்த வாரம்" },
      "This month": { si: "මෙම මාසය", ta: "இந்த மாதம்" },
      "Last month": { si: "පසුගිය මාසය", ta: "கடந்த மாதம்" },
      "Last 30 days": { si: "පසුගිය දින 30", ta: "கடந்த 30 நாட்கள்" },
      "vs prior period": { si: "පෙර කාලයට සාපේක්ෂව", ta: "முந்தைய காலத்துடன் ஒப்பிடுகையில்" },
      "vs prior 7 days": { si: "පෙර දින 7ට සාපේක්ෂව", ta: "முந்தைய 7 நாட்களுடன் ஒப்பிடுகையில்" },
      "vs last week": { si: "පසුගිය සතියට සාපේක්ෂව", ta: "கடந்த வாரத்துடன் ஒப்பிடுகையில்" },
      "vs same days last month": { si: "පසුගිය මාසයේ එම දිනවලට සාපේක්ෂව", ta: "கடந்த மாத இதே நாட்களுடன் ஒப்பிடுகையில்" },
      "vs month before": { si: "පෙර මාසයට සාපේක්ෂව", ta: "முந்தைய மாதத்துடன் ஒப்பிடுகையில்" },
      "vs prior 30 days": { si: "පෙර දින 30ට සාපේක්ෂව", ta: "முந்தைய 30 நாட்களுடன் ஒப்பிடுகையில்" },
    };
    return locale === "en" ? value : translations[value]?.[locale] ?? value;
  };
  const weekdayLabel = (dayKey: string) => new Intl.DateTimeFormat(
    locale === "si" ? "si-LK" : locale === "ta" ? "ta-LK" : "en-LK",
    { day: "numeric", month: "short" },
  ).format(new Date(`${dayKey}T12:00:00`));
  const highest = Math.max(0, ...intel.trend.map((point) => point.revenue));
  const lowest = Math.min(0, ...intel.trend.map((point) => point.revenue));
  const peak = Math.max(1, highest, -lowest);
  const step = Math.pow(10, Math.floor(Math.log10(peak))) / 2;
  const bound = Math.ceil(peak / step) * step;
  const max = highest > 0 ? bound : 0;
  const min = lowest < 0 ? -bound : 0;
  const span = max - min || 1;
  const zeroPosition = -min / span * 100;
  return (
    <div className="flex flex-1 flex-col px-3 pb-2 pt-1.5 lg:[@media(min-height:760px)]:pb-3 lg:[@media(min-height:760px)]:pt-2.5">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <p className="text-2xl font-bold tracking-[-0.055em] text-slate-950">{formatLkrFixed(intel.periodSales)}</p>
            {intel.periodChangePct != null && (
              <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${intel.periodChangePct >= 0 ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}>
                {intel.periodChangePct >= 0 ? "▲" : "▼"} {Math.abs(intel.periodChangePct).toFixed(0)}%
              </span>
            )}
          </div>
        </div>
        {intel.periodChangePct != null && <p className="max-w-36 text-right text-[11px] leading-4 text-slate-500">{localizePeriodText(intel.periodComparisonLabel)}</p>}
      </div>
      <p className="mb-1 text-[11px] leading-snug text-slate-500">{locale === "si" ? "තීරු මඟින් මුල් බිල්පත් පෙන්වයි. " + (returnsIncluded ? "එකතුවට ණය සටහන් ඇතුළත් වේ." : "ණය සටහන් එකතුවට ඇතුළත් වී නැත.") : locale === "ta" ? "பட்டைகள் அசல் பில்களைக் காட்டுகின்றன. " + (returnsIncluded ? "மொத்தத்தில் கடன் குறிப்புகள் அடங்கும்." : "கடன் குறிப்புகள் மொத்தத்தில் சேர்க்கப்படவில்லை.") : `Bars show invoices. ${returnsIncluded ? "The total includes issued credit notes." : "The total excludes credit notes."}`}</p>
      {intel.trend.every(point => point.revenue === 0) ? (
        <div className="flex min-h-14 flex-1 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-200 bg-slate-50/80 px-3 py-2 text-center text-xs font-medium text-slate-600">
          <span>{locale === "si" ? "තෝරාගත් කාලය තුළ බිල්පත් ආදායමක් නැත." : locale === "ta" ? "தேர்ந்தெடுத்த காலத்தில் பில் வருவாய் இல்லை." : "No invoice revenue in the selected period."}</span>
          {intel.trend.length > 0 && <span className="text-[10px] tabular-nums text-slate-500">{intel.trend[0].key} – {intel.trend[intel.trend.length - 1].key}</span>}
        </div>
      ) : <div className="flex min-w-0 flex-1 gap-3">
        <div className="flex shrink-0 flex-col justify-between pb-5 text-right text-[10px] tabular-nums text-slate-500" aria-hidden="true">
          {[0, 1, 2].map(index => <span key={index}>{formatLkrFixed(max - span * index / 2)}</span>)}
        </div>
        <div className="flex min-w-0 flex-1 flex-col overflow-x-auto pb-1">
          <div className="flex flex-1 gap-2" style={{ minWidth: intel.trend.length * 44 }}>
            {intel.trend.map(point => (
              <div key={point.key} className="group flex min-w-0 flex-1 flex-col items-center gap-1">
                <div tabIndex={0} title={formatLkrFixed(point.revenue)} aria-label={`${weekdayLabel(point.key)}: ${formatLkrFixed(point.revenue)}`} className="relative flex min-h-[68px] w-full flex-1 items-end justify-center border-b border-slate-200 focus-visible:ring-2 focus-visible:ring-teal-500">
                  <div className="pointer-events-none absolute inset-0 flex flex-col justify-between" aria-hidden="true">{[0,1,2].map(line => <span key={line} className="border-t border-slate-100" />)}</div>
                  <div className="absolute left-0 right-0 border-t border-slate-400" style={{ bottom: `${zeroPosition}%` }} />
                  <div className="absolute w-full max-w-12 bg-teal-600" style={{ bottom: `${(Math.min(0, point.revenue) - min) / span * 100}%`, height: `${Math.abs(point.revenue) / span * 100}%` }} />
                  <span className="absolute top-1 z-10 hidden whitespace-nowrap rounded bg-slate-900 px-2 py-1 text-[10px] text-white group-hover:block group-focus-within:block">{formatLkrFixed(point.revenue)}</span>
                </div>
                <span className="whitespace-nowrap text-[10px] text-slate-500">{weekdayLabel(point.key)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>}
    </div>
  );
}

function CategoryRing({ intel, historyAvailable }: { intel: RetailDashboardIntelligence; historyAvailable: boolean }) {
  const { locale } = useLocale();
  const text = (key: Parameters<typeof groceryUi>[1]) => groceryUi(locale, key);
  const visible = intel.categoryMix;
  const palette = ["#2f80ed", "#10b981", "#fbbf24", "#f97316", "#a855f7", "#ec4899"];
  let current = 0;
  const stops = visible.map((item, index) => {
    const start = current;
    current += item.share;
    return `${palette[index]} ${start}% ${Math.min(current, 100)}%`;
  }).join(", ");
  return (
    <Panel id="grocery-dashboard-categories">
      <PanelHeading title={text("categorySales")} hint={`${locale === "si" ? "බිල් වට්ටම් සහ ආපසු භාරදීම් පෙර" : locale === "ta" ? "பில் தள்ளுபடி மற்றும் திருப்புதல்களுக்கு முன்" : "Before bill discounts and returns"} · ${intel.trend[0]?.key ?? ""} – ${intel.trend[intel.trend.length - 1]?.key ?? ""}`} />
      {!historyAvailable && <p className="px-3 pt-1 text-[11px] text-slate-500">{locale === "si" ? "වත්මන් භාණ්ඩ කාණ්ඩ අනුව." : locale === "ta" ? "தற்போதைய பொருள் வகைகளின் அடிப்படையில்." : "Using current product categories."}</p>}
      <div className="grid flex-1 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 p-2.5">
        <div className="relative mx-auto aspect-square w-[92px] rounded-full lg:w-[clamp(92px,calc(30dvh-88px),152px)]" style={{ background: visible.length ? `conic-gradient(${stops})` : "#e2e8f0" }}>
          <div className="absolute inset-[13%] flex flex-col items-center justify-center rounded-full bg-white px-1 text-center shadow-inner">
            {visible.length ? (
              <>
                <span className="whitespace-nowrap text-[11px] font-bold tracking-tight text-slate-950" title={formatLkrFixed(visible.reduce((sum, item) => sum + item.value, 0))}>{formatLkrCompact(visible.reduce((sum, item) => sum + item.value, 0))}</span>
                <span className="mt-0.5 text-[9px] font-semibold leading-tight text-slate-500">{locale === "si" ? "එකතුව" : locale === "ta" ? "மொத்தம்" : "Items total"}</span>
              </>
            ) : (
              <>
                <span className="text-xl font-bold text-slate-700">0</span>
                <span className="mt-0.5 px-1 text-[10px] font-semibold leading-snug text-slate-500">{locale === "si" ? "මෙම කාලය" : locale === "ta" ? "இந்த காலம்" : "This period"}</span>
              </>
            )}
          </div>
        </div>
        <div className="space-y-0.5">
          {visible.length === 0 ? <p className="text-xs text-slate-600">{locale === "si" ? "තෝරාගත් කාලය තුළ කාණ්ඩ විකුණුම් නැත." : locale === "ta" ? "தேர்ந்தெடுத்த காலத்தில் வகை விற்பனை இல்லை." : "No category sales in the selected period."}</p> : visible.map((item, index) => (
            <div key={item.category} className="flex items-center justify-between gap-3 text-xs">
              <span className="flex min-w-0 items-center gap-2 font-semibold text-slate-700"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: palette[index] }} /> <span className="break-words">{groceryCategoryLabel(item.category, locale)}</span></span>
              <span className="shrink-0 font-bold tabular-nums text-slate-500">{item.share.toFixed(0)}%</span>
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
}

function RecentTransactions({ data }: { data: AppData }) {
  const { locale } = useLocale();
  const text = (key: Parameters<typeof groceryUi>[1]) => groceryUi(locale, key);
  const recent = [...data.sales].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 5);
  return (
    <Panel id="grocery-dashboard-recent">
      <PanelHeading title={text("recentTransactions")} action={<Link href="/bills" className="text-xs font-bold text-teal-700 hover:text-teal-800">{text("viewBills")}</Link>} />
      {recent.length === 0 ? (
        <div className="flex flex-1 flex-col justify-center px-3.5 py-4">
          <p className="text-sm font-semibold text-slate-700">{locale === "si" ? "ඔබේ සම්පූර්ණ කළ බිල්පත් මෙහි පෙන්වයි." : locale === "ta" ? "உங்கள் முடிக்கப்பட்ட பில்கள் இங்கே தோன்றும்." : "Your completed bills will appear here."}</p>
          <p className="mt-1 text-xs leading-5 text-slate-500">{locale === "si" ? "සැබෑ විකිණීමක් සටහන් කිරීමට සූදානම් වන විට POS / බිල්පත් වෙතින් බිල්පතක් ආරම්භ කරන්න." : locale === "ta" ? "உண்மையான விற்பனையைப் பதிவு செய்யத் தயாரானதும் POS / பில்லிங்கில் இருந்து பில்லைத் தொடங்கவும்." : "Start a bill from POS / Billing when you are ready to record a real sale."}</p>
        </div>
      ) : (
        <div className="max-h-28 divide-y divide-slate-100 overflow-y-auto overscroll-y-contain px-3.5 lg:min-h-28 lg:max-h-none lg:flex-[1_1_0%] lg:[contain:size]" tabIndex={0} role="region" aria-label={text("recentTransactions")}>
          {recent.map((sale) => (
            <Link key={sale.id} href={`/bills/${sale.id}`} className="flex min-w-0 items-center gap-2 py-1.5 transition hover:bg-slate-50 lg:[@media(min-height:760px)]:py-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-xs font-bold text-blue-700">{sale.lines.length}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-slate-800">{sale.customerName || (locale === "si" ? "සාමාන්‍ය ගනුදෙනුකරු" : locale === "ta" ? "நடைப்பயண வாடிக்கையாளர்" : "Walk-in customer")}</span>
                <span className="mt-0.5 block truncate text-[11px] text-slate-500">{sale.billNo ?? sale.id.slice(0, 8)} · {new Date(sale.date).toLocaleString(locale === "si" ? "si-LK" : locale === "ta" ? "ta-LK" : "en-LK")}</span>
              </span>
              <span className="shrink-0 tabular-nums text-sm font-bold text-slate-950">{formatLkrFixed(sale.total)}</span>
            </Link>
          ))}
        </div>
      )}
    </Panel>
  );
}

function InventorySnapshot({ intel, canSeeFinancials, data }: { intel: RetailDashboardIntelligence; canSeeFinancials: boolean; data: AppData }) {
  const { locale } = useLocale();
  const text = (key: Parameters<typeof groceryUi>[1]) => groceryUi(locale, key);
  const total = Math.max(1, intel.activeSkuCount);
  const sellable = data.products.filter((p) => p.active && p.stockQty > 0 && p.sellPrice > 0).length;
  const ready = Math.floor((sellable / total) * 1000) / 10;
  const columns = [
    { label: text("activeItems"), value: intel.activeSkuCount, tone: "text-blue-700" },
    { label: text("readyToSell"), value: sellable, tone: "text-emerald-700" },
    { label: text("lowStock"), value: intel.lowStockCount, tone: "text-amber-700" },
    { label: text("outOfStock"), value: intel.outOfStockCount, tone: intel.outOfStockCount === 0 ? "text-emerald-700" : "text-rose-700" },
  ];
  return (
    <Panel id="grocery-dashboard-inventory">
      <PanelHeading title={text("inventoryHealth")} action={<Link href="/stock" className="text-xs font-bold text-teal-700 hover:text-teal-800">{text("viewStock")}</Link>} />
      <div className="flex flex-1 flex-col gap-1.5 px-3 py-2 lg:[@media(min-height:760px)]:gap-2.5 lg:[@media(min-height:760px)]:py-3">
        <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-4">
          {columns.map((item) => <div key={item.label} className="flex min-w-0 flex-col justify-center rounded-lg border border-slate-100 bg-slate-50/80 px-2.5 py-1.5"><p className="text-[10px] font-semibold leading-snug text-slate-600">{item.label}</p><p className={`mt-0.5 text-lg font-bold tracking-[-0.04em] ${item.tone}`}>{item.value.toLocaleString("en-LK")}</p></div>)}
        </div>
        <div className="flex items-center gap-2">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-600" style={{ width: `${ready}%` }} /></div>
          <span className="text-xs font-bold tabular-nums text-emerald-700">{ready}% {text("readyToSell")}</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <p className="text-[11px] text-slate-600">{locale === "si" ? "සිල්ලර වටිනාකම" : locale === "ta" ? "சில்லறை மதிப்பு" : "Retail value"} {formatLkrFixed(intel.inventorySellValue)}{canSeeFinancials && <> · {locale === "si" ? "පිරිවැය" : locale === "ta" ? "செலவு மதிப்பு" : "Cost value"} {intel.inventoryCostValue == null ? <span title={locale === "si" ? "තොග ඇති භාණ්ඩ කිහිපයක මිලදී ගැනීමේ මිල අස්ථානගත වී ඇත." : locale === "ta" ? "சில கையிருப்புப் பொருட்களுக்கு கொள்முதல் விலை இல்லை." : "One or more in-stock products have no purchase cost."}>{locale === "si" ? "අසම්පූර්ණයි" : locale === "ta" ? "முழுமையில்லை" : "Incomplete"}</span> : formatLkrFixed(intel.inventoryCostValue)}</>}</p>
          {intel.lowStockCount + intel.outOfStockCount > 0 ? (
            <Link href="/stock?filter=low-stock" className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 hover:underline">
              <AlertTriangleIcon className="h-3.5 w-3.5 shrink-0" /> {text("shelfAlerts")} · {text("viewStock")} →
            </Link>
          ) : intel.activeSkuCount > 0 && sellable === intel.activeSkuCount ? (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700"><CheckIcon className="h-3.5 w-3.5" />{text("shelvesReady")}</p>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

export function GroceryCommandCenter({ data }: { data: AppData }) {
  const { org, canSeeFinancials } = useSubscription();
  const { locale } = useLocale();
  const text = (key: Parameters<typeof groceryUi>[1]) => groceryUi(locale, key);
  const [period, setPeriod] = useState<DashboardPeriod>("7d");
  const [referenceDate, setReferenceDate] = useState(() => new Date());
  const [accounting, setAccounting] = useState<{
    organizationId: string; adjustments: ReturnAccountingAdjustment[]; changes: CategoryAuditRow[];
    returnsAvailable: boolean; historyAvailable: boolean;
  } | null>(null);
  useEffect(() => {
    const refreshDay = () => {
      const now = new Date();
      setReferenceDate(previous => slDayKey(previous.toISOString()) === slDayKey(now.toISOString()) ? previous : now);
    };
    const timer = window.setInterval(refreshDay, 60000);
    document.addEventListener("visibilitychange", refreshDay);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshDay);
    };
  }, []);
  useEffect(() => {
    if (!org.isAuthenticated || !org.id || !canSeeFinancials) return;
    const organizationId = org.id;
    let cancelled = false;
    void Promise.all([
      fetchOrgReturnAccountingAdjustments(organizationId, true).catch(() => ({ data: [], error: "Unavailable" })),
      fetchGroceryCategoryAudit(organizationId).catch(() => ({ data: [], error: "Unavailable" })),
    ]).then(([returns, history]) => {
      if (cancelled) return;
      setAccounting({ organizationId, adjustments: returns.data, changes: history.data.filter(row => row.eventType === "changed"),
        returnsAvailable: !returns.error, historyAvailable: !history.error });
    });
    return () => { cancelled = true; };
  }, [org.id, org.isAuthenticated, canSeeFinancials]);
  const currentAccounting = accounting?.organizationId === org.id && canSeeFinancials ? accounting : null;
  const returnsIncluded = !org.isAuthenticated || currentAccounting?.returnsAvailable === true;
  const historyAvailable = !org.isAuthenticated || currentAccounting?.historyAvailable === true;
  const intel = useMemo(() => buildRetailDashboardIntelligence(data, "grocery", canSeeFinancials, [], referenceDate, period, currentAccounting?.adjustments, currentAccounting?.changes), [data, canSeeFinancials, referenceDate, period, currentAccounting]);
  const monthIntel = useMemo(() => buildRetailDashboardIntelligence(data, "grocery", canSeeFinancials, [], referenceDate, "this_month", currentAccounting?.adjustments, currentAccounting?.changes), [data, canSeeFinancials, referenceDate, currentAccounting]);
  const shopName = data.business.name || org.name || "LakBiz Grocery";
  const date = referenceDate.toLocaleDateString(locale === "si" ? "si-LK" : locale === "ta" ? "ta-LK" : "en-LK", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Colombo" });
  const lastSale = [...data.sales].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
  const actionStyle = "inline-flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-center text-xs font-bold text-slate-700 hover:border-teal-300 hover:text-teal-800 focus-visible:ring-2 focus-visible:ring-teal-500";
  const lastBillLabel = locale === "si" ? "අවසන් බිල්පත" : locale === "ta" ? "கடைசி பில்" : "Last bill";

  return (
    <div id="grocery-dashboard" className="flex flex-col gap-2 lg:flex-1 lg:[@media(max-height:679px)]:gap-1.5 lg:[@media(min-height:760px)]:gap-3">
      <section className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm lg:[@media(max-height:679px)]:py-2 lg:[@media(min-height:760px)]:py-3.5">
        <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <h1 className="break-words text-xl font-bold leading-tight tracking-tight text-slate-950 sm:text-2xl">{locale === "si" ? `සුබ දවසක්, ${shopName}` : locale === "ta" ? `வணக்கம், ${shopName}` : `Good day, ${shopName}`}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5"><CalendarIcon className="h-3.5 w-3.5 text-teal-700" />{date}</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{org.isAuthenticated ? text("liveStoreData") : locale === "si" ? "නියැදි දත්ත" : locale === "ta" ? "மாதிரி தரவு" : "Demo data"}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-600">
              <span>{locale === "si" ? "අද සාමාන්‍ය බිල් අගය" : locale === "ta" ? "சராசரி பில் இன்று" : "Avg. bill today"} <strong className="whitespace-nowrap tabular-nums text-slate-950">{formatLkrFixed(intel.averageBasket)}</strong></span>
              {intel.outstandingCredit != null && <Link href="/customers" className="hover:text-teal-800 hover:underline">{locale === "si" ? "හිඟ ණය" : locale === "ta" ? "கடன் நிலுவை" : "Outstanding credit"} <strong className="whitespace-nowrap tabular-nums text-slate-950">{formatLkrFixed(intel.outstandingCredit)}</strong></Link>}
            </div>
          </div>
          <div className={`grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap xl:justify-end ${locale === "en" ? "" : "xl:grid xl:w-[58%] xl:shrink-0 xl:grid-cols-5"}`}>
            <Link href="/sales" className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-center text-xs font-extrabold text-white hover:bg-teal-800 focus-visible:ring-2 focus-visible:ring-teal-500"><PlusIcon className="h-4 w-4 shrink-0" />{text("newBill")}</Link>
            <Link href="/returns" className={actionStyle}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0"><path d="m9 10-5 5 5 5M4 15h11a5 5 0 0 0 0-10h-3" /></svg>{text("return")}</Link>
            <Link href="/stock" className={actionStyle}><StockIcon className="h-4 w-4 shrink-0" />{locale === "si" ? "තොගය යාවත්කාලීන" : locale === "ta" ? "சரக்கைப் புதுப்பி" : "Stock update"}</Link>
            <Link href="/customers" className={actionStyle}><CustomersIcon className="h-4 w-4 shrink-0" />{text("customer")}</Link>
            {lastSale ? <Link href={`/bills/${lastSale.id}`} className={actionStyle}><BillsIcon className="h-4 w-4 shrink-0" />{lastBillLabel}</Link> : <span aria-disabled="true" title={locale === "si" ? "පළමුව සම්පූර්ණ කළ බිල්පතක් අවශ්‍යයි" : locale === "ta" ? "முதலில் முடிக்கப்பட்ட பில் தேவை" : "A completed bill is needed first"} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-center text-xs font-semibold text-slate-400"><BillsIcon className="h-4 w-4 shrink-0" />{lastBillLabel}</span>}
          </div>
        </div>
      </section>

      <section className={`flex flex-col gap-4 rounded-[22px] border border-emerald-100 bg-[radial-gradient(circle_at_92%_20%,rgba(45,212,191,0.22),transparent_34%),linear-gradient(120deg,#ecfdf5,#f8fbff)] p-5 shadow-[0_12px_32px_rgba(15,23,42,0.05)] sm:flex-row sm:items-center sm:justify-between ${intel.activeSkuCount === 0 ? "" : "hidden"}`}>
        <div>
          <span className="text-[10px] font-black uppercase tracking-[0.16em] text-emerald-700">{locale === "si" ? "ඔබේ grocery නාමාවලිය සූදානම්" : locale === "ta" ? "உங்கள் மளிகைப் பட்டியல் தயார்" : "Grocery catalogue ready"}</span>
          <h2 className="mt-1 text-xl font-bold tracking-[-0.035em] text-slate-950">{locale === "si" ? "ආරම්භක භාණ්ඩ Stock හි ඇත" : locale === "ta" ? "தொடக்கப் பொருட்கள் கையிருப்பில் உள்ளன" : "Starter products are in Stock"}</h2>
          <p className="mt-1 text-sm text-slate-600">{locale === "si" ? "විකිණීමට පෙර ඔබේ සැබෑ මිල, barcode සහ ලැබුණු තොගය ඇතුළත් කර සක්‍රිය කරන්න." : locale === "ta" ? "விற்பனைக்கு முன் உங்கள் உண்மையான விலை, barcode மற்றும் பெற்ற சரக்கை உள்ளிட்டு செயல்படுத்தவும்." : "Enter real prices, barcodes and received stock in Stock before activating items for sale."}</p>
        </div>
        <Link href="/stock" className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white shadow-[0_8px_20px_rgba(79,70,229,0.18)] transition hover:brightness-105">
          {locale === "si" ? "Stock වෙත යන්න" : locale === "ta" ? "சரக்குக்குச் செல்லவும்" : "Open Stock"}
        </Link>
      </section>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatCard label={text("todaySales")} value={formatLkrFixed(intel.todaySales)} hint={intel.todaySalesChangePct == null ? `${intel.todayTransactions} ${locale === "si" ? "අද බිල්පත්" : locale === "ta" ? "இன்றைய பில்கள்" : "bills today"}` : <><span className={intel.todaySalesChangePct >= 0 ? "text-emerald-600" : "text-rose-600"}>{intel.todaySalesChangePct >= 0 ? "▲" : "▼"} {Math.abs(intel.todaySalesChangePct).toFixed(0)}%</span> {locale === "si" ? "ඊයේට වඩා" : locale === "ta" ? "நேற்றை விட" : "vs yesterday"}</>} icon={<SalesIcon className="h-5 w-5" />} href="/sales" />
        <StatCard label={locale === "si" ? "මෙම මාසයේ බිල්පත්" : locale === "ta" ? "இந்த மாத பில்கள்" : "Bills this month"} value={monthIntel.periodTransactions.toLocaleString("en-LK")} hint={locale === "si" ? "සම්පූර්ණ කළ බිල්පත්" : locale === "ta" ? "முடிக்கப்பட்ட பில்கள்" : "Completed bills"} icon={<BillsIcon className="h-5 w-5" />} href="/bills" />
        <StatCard label={locale === "si" ? "මෙම මාසයේ ආදායම" : locale === "ta" ? "இந்த மாத வருவாய்" : "Revenue this month"} value={formatLkrFixed(monthIntel.periodSales)} hint={locale === "si" ? "සම්පූර්ණ කළ ගෙවීම් ආදායම" : locale === "ta" ? "முடிக்கப்பட்ட checkout வருவாய்" : "Completed checkout revenue"} icon={<CartIcon className="h-5 w-5" />} href="/reports" />
        <StatCard label={locale === "si" ? "මෙම මාසයේ ලාභය" : locale === "ta" ? "இந்த மாத லாபம்" : "Profit this month"} value={canSeeFinancials && returnsIncluded && monthIntel.periodProfit != null ? formatLkrFixed(monthIntel.periodProfit) : "—"} hint={canSeeFinancials ? (returnsIncluded ? (locale === "si" ? "සම්පූර්ණ කළ බිල්පත් වලින්" : locale === "ta" ? "முடிக்கப்பட்ட பில்களிலிருந்து" : "From completed bills") : (locale === "si" ? "ණය සටහන් තවම නොලැබේ" : locale === "ta" ? "கடன் குறிப்புகள் கிடைக்கவில்லை" : "Credit notes unavailable")) : (locale === "si" ? "හිමිකරුට පමණි" : locale === "ta" ? "உரிமையாளருக்கு மட்டும்" : "Owner-only metric")} icon={<SuppliersIcon className="h-5 w-5" />} href="/reports" />
      </div>
      {org.isAuthenticated && currentAccounting !== null && !currentAccounting.returnsAvailable && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{locale === "si" ? "බිල් එකතුව පෙන්වයි. ණය සටහන් ඇතුළත් වී නැත." : locale === "ta" ? "பில் மொத்தம் காட்டப்படுகிறது. கடன் குறிப்புகள் சேர்க்கப்படவில்லை." : "Showing invoice totals. Credit note adjustments are currently unavailable."}</p>}

      <div className="grid gap-2 lg:flex-[1.3_1_auto] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:[@media(min-height:760px)]:gap-3">
        <Panel id="grocery-dashboard-sales">
          <PanelHeading title={text("salesOverview")} action={<select value={typeof period === "string" ? period : "7d"} onChange={(event) => setPeriod(event.target.value as DashboardPeriod)} aria-label={locale === "si" ? "විකුණුම් කාලය" : locale === "ta" ? "விற்பனை காலம்" : "Sales period"} className="h-8 max-w-[52%] rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700 outline-none focus:border-teal-500"><option value="7d">{locale === "si" ? "පසුගිය දින 7" : locale === "ta" ? "கடந்த 7 நாட்கள்" : "Last 7 days"}</option><option value="this_week">{locale === "si" ? "මෙම සතිය" : locale === "ta" ? "இந்த வாரம்" : "This week"}</option><option value="this_month">{locale === "si" ? "මෙම මාසය" : locale === "ta" ? "இந்த மாதம்" : "This month"}</option><option value="30d">{locale === "si" ? "පසුගිය දින 30" : locale === "ta" ? "கடந்த 30 நாட்கள்" : "Last 30 days"}</option></select>} />
          <SalesChart intel={intel} returnsIncluded={returnsIncluded} />
        </Panel>
        <CategoryRing intel={intel} historyAvailable={historyAvailable} />
      </div>

      <div className="grid gap-2 lg:flex-[0.7_1_auto] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:[@media(min-height:760px)]:gap-3">
        <InventorySnapshot intel={intel} canSeeFinancials={canSeeFinancials} data={data} />
        <RecentTransactions data={data} />
      </div>
    </div>
  );
}
