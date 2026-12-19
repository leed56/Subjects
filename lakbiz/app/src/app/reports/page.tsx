"use client";

import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { ProMain, ProLoadingState } from "@/components/ui/pro-shell";
import { PageHeader, MetricCard, EmptyState, SectionHeader, Tabs } from "@/components/ui/primitives";
import { SelectInput } from "@/components/ui/form";
import { ExportActions } from "@/components/export/export-actions";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useAppStore } from "@/lib/store/use-app-store";
import { formatLkr } from "@/lib/format";
import type { Sale } from "@/lib/store/types";
import { computeJobProfitability, isLowMarginJob, type JobLinkedExpense } from "@/lib/job-profitability";
import { fetchOrgExpenses } from "@/lib/supabase/expenses-client";
import { fetchGroceryCategoryAudit } from "@/lib/supabase/grocery-category-review-client";
import {
  fetchOrgReturnAccountingAdjustments,
  returnAccountingSchemaUnavailable,
  type ReturnAccountingAdjustment,
} from "@/lib/supabase/return-accounting-client";
import { exportReportsCsv, printReportsSummary, type ReportsExportData } from "@/lib/export";
import { groceryWorkspaceCopy } from "@/lib/grocery-localization";
import {
  buildDepartmentRevenueReport,
  type RevenueDepartmentId,
  type CategoryChange,
} from "@/lib/reports/department-revenue";
import { slDayKey } from "@/lib/reports/sales-summary";
import { PaymentMixSummary } from "@/components/reports/payment-mix-summary";

type Period = "today" | "yesterday" | "7d" | "30d" | "month" | "all";
type ReportView = "overview" | "departments" | "sales" | "jobs";

/** Module-level so "today" isn't computed inline during render (Sri Lanka UTC+5:30 day keys). */
function periodBounds(period: Period, now: Date): { startIso: string | null; endIso: string | null } {
  if (period === "all") return { startIso: null, endIso: null };
  const todaySl = slDayKey(now.toISOString());
  if (period === "today") return { startIso: todaySl, endIso: null };
  if (period === "yesterday") {
    const y = new Date(now.getTime() - 86_400_000);
    return { startIso: slDayKey(y.toISOString()), endIso: todaySl };
  }
  if (period === "month") {
    return { startIso: `${todaySl.slice(0, 7)}-01`, endIso: null };
  }
  const days = period === "7d" ? 7 : 30;
  const start = new Date(now.getTime() - (days - 1) * 86_400_000);
  return { startIso: slDayKey(start.toISOString()), endIso: null };
}

function dayLabel(iso: string, locale: "si" | "en" | "ta"): string {
  return new Date(iso).toLocaleDateString(locale === "si" ? "si-LK" : locale === "ta" ? "ta-LK" : "en-LK", { timeZone: "Asia/Colombo", day: "numeric", month: "short" });
}

function reportTrendDays(startIso: string | null, endIso: string | null, recordedDays: string[]): string[] {
  // For all-time reports, show recorded dates rather than allocating an unbounded calendar.
  if (!startIso) return [...recordedDays].sort();
  const start = Date.parse(startIso + "T00:00:00Z");
  const end = endIso ? Date.parse(endIso + "T00:00:00Z") : Date.parse(slDayKey(new Date().toISOString()) + "T00:00:00Z") + 86_400_000;
  return Array.from({ length: Math.max(0, Math.round((end - start) / 86_400_000)) }, (_, i) =>
    new Date(start + i * 86_400_000).toISOString().slice(0, 10),
  );
}

export default function ReportsPage() {
  const { t, locale } = useLocale();
  const { org, can, canSeeFinancials, ready: subscriptionReady, subscription } = useSubscription();
  const { data: localData, ready: localReady } = useAppStore();

  const [period, setPeriod] = useState<Period>("7d");
  const [activeView, setActiveView] = useState<ReportView>("overview");
  const userPickedTabRef = useRef(false);
  const [selectedDept, setSelectedDept] = useState<RevenueDepartmentId | "all">("all");
  const [itemRevenueSearch, setItemRevenueSearch] = useState("");

  // `canSeeFinancials` is the same owner-only capability enforced by the DB.
  // Do not reintroduce the historical owner-or-manager shortcut here.
  const showAcJobs = can("ac_jobs");
  const canExport = can("export");

  // Job-linked expenses are cloud-only, same pattern as job-costing/dashboard.
  // Initialize to an empty Map so switching to /reports renders immediately
  // from already-loaded localData while expenses hydrate in the background.
  const [jobLinkedExpenseTotals, setJobLinkedExpenseTotals] = useState<Map<string, JobLinkedExpense[]>>(
    () => new Map(),
  );
  useEffect(() => {
    if (!showAcJobs || !canSeeFinancials || !org.isAuthenticated || !org.id) {
      setJobLinkedExpenseTotals(new Map());
      return;
    }
    let cancelled = false;
    void fetchOrgExpenses(org.id).then((result) => {
      if (cancelled) return;
      const totals = new Map<string, JobLinkedExpense[]>();
      for (const e of result.data) {
        if (!e.jobId) continue;
        const list = totals.get(e.jobId) ?? [];
        list.push({ category: e.category, amount: e.amount });
        totals.set(e.jobId, list);
      }
      setJobLinkedExpenseTotals(totals);
    });
    return () => {
      cancelled = true;
    };
  }, [showAcJobs, canSeeFinancials, org.isAuthenticated, org.id]);

  // Issued credit notes are the accounting boundary for returns. Physical
  // return intake alone must not reduce revenue/profit in this report.
  // Initialize to [] so switching to /reports is instant while credit notes
  // load in the background.
  const [returnAdjustments, setReturnAdjustments] = useState<ReturnAccountingAdjustment[]>([]);
  const [returnAccountingError, setReturnAccountingError] = useState<string | null>(null);
  const [categoryHistory, setCategoryHistory] = useState<{
    organizationId: string; changes: CategoryChange[]; unavailable: boolean;
  } | null>(null);
  useEffect(() => {
    if (org.sector !== "grocery" || !canSeeFinancials || !org.isAuthenticated || !org.id) return;
    const organizationId = org.id;
    let cancelled = false;
    void fetchGroceryCategoryAudit(organizationId).then((result) => {
      if (!cancelled) setCategoryHistory({
        organizationId, changes: result.data.filter((row) => row.eventType === "changed"),
        unavailable: Boolean(result.error),
      });
    }).catch(() => {
      if (!cancelled) setCategoryHistory({ organizationId, changes: [], unavailable: true });
    });
    return () => { cancelled = true; };
  }, [org.sector, org.isAuthenticated, org.id, canSeeFinancials]);
  useEffect(() => {
    if (!canSeeFinancials || !org.isAuthenticated || !org.id) {
      setReturnAdjustments([]);
      setReturnAccountingError(null);
      return;
    }
    let cancelled = false;
    setReturnAccountingError(null);
    void fetchOrgReturnAccountingAdjustments(org.id, true).then((result) => {
      if (cancelled) return;
      if (returnAccountingSchemaUnavailable(result.error)) {
        // Backward-compatible with a database that has not received the
        // additive return-accounting migration yet.
        setReturnAdjustments([]);
        return;
      }
      if (result.error) {
        setReturnAdjustments([]);
        setReturnAccountingError(result.error);
        return;
      }
      setReturnAdjustments(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [canSeeFinancials, org.isAuthenticated, org.id]);

  if (!subscriptionReady || (!org.isAuthenticated && !subscription.isDemo) || !localReady || !localData) {
    return (
      <AppShell>
        <ProMain>
          <ProLoadingState label={t("common.loading")} />
        </ProMain>
      </AppShell>
    );
  }

  if (!canSeeFinancials) {
    return (
      <AppShell>
        <ProMain>
          <EmptyState title={t("reports.no_access")} description={t("reports.no_access_hint")} />
        </ProMain>
      </AppShell>
    );
  }

  const { startIso, endIso } = periodBounds(period, new Date());
  const inPeriod = (iso: string) => {
    const day = slDayKey(iso);
    return (!startIso || day >= startIso) && (!endIso || day < endIso);
  };
  const sales: Sale[] = localData.sales.filter((s) => inPeriod(s.date));
  const periodReturns = returnAdjustments.filter((adjustment) => inPeriod(adjustment.issuedAt));
  const history = categoryHistory?.organizationId === org.id ? categoryHistory : null;
  const deptReport = buildDepartmentRevenueReport(sales, localData.products, history?.changes ?? []);

  const grossRevenue = sales.reduce((sum, s) => sum + s.total, 0);
  const grossProfit = sales.reduce((sum, s) => sum + s.profit, 0);
  const returnRevenueReversal = periodReturns.reduce(
    (sum, adjustment) => sum + adjustment.grossCredit,
    0,
  );
  const returnProfitReversal = periodReturns.reduce(
    (sum, adjustment) => sum + (adjustment.reversedProfit ?? 0),
    0,
  );
  // Sales-only revenue/profit — combined with AC Jobs further down (once
  // costedJobs exists) into the actual headline totalRevenue/totalProfit.
  // Kept as their own names because avgSale below is deliberately a sales
  // (invoice) statistic only, not a blended sales+jobs one.
  const salesRevenue = grossRevenue - returnRevenueReversal;
  const salesProfit = grossProfit - returnProfitReversal;

  // Average sale stays an invoice statistic. Applying later credit notes to an
  // average invoice would change the meaning of the metric and produce a value
  // that is neither average invoice size nor average return-adjusted order.
  const avgSale = sales.length > 0 ? grossRevenue / sales.length : 0;

  // Trend remains invoice activity rather than pretending aggregate credit notes
  // have line-level/product/customer attribution. The headline financial metrics
  // above are the authoritative return-adjusted numbers.
  const byDay = new Map<string, number>();
  for (const s of sales) {
    const day = slDayKey(s.date);
    byDay.set(day, (byDay.get(day) ?? 0) + s.total);
  }
  const trendDays = reportTrendDays(startIso, endIso, [...byDay.keys()]);
  const trendValues = trendDays.map((iso) => byDay.get(iso) ?? 0);
  const trendMax = Math.max(1, ...trendValues);

  // Product/customer rankings remain historical invoiced activity until a
  // dedicated return-line reporting fetch is added. Do not silently subtract an
  // aggregate credit note from an arbitrary product/customer.
  const productTotals = new Map<string, { name: string; qty: number; revenue: number }>();
  for (const s of sales) {
    for (const line of s.lines) {
      const entry = productTotals.get(line.productId) ?? { name: line.productName, qty: 0, revenue: 0 };
      entry.qty += line.qty;
      entry.revenue += line.qty * line.unitPrice;
      productTotals.set(line.productId, entry);
    }
  }
  const topProducts = Array.from(productTotals.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  const customerTotals = new Map<string, { name: string; orders: number; total: number }>();
  for (const s of sales) {
    if (!s.customerId) continue;
    const entry = customerTotals.get(s.customerId) ?? { name: s.customerName ?? t("common.customer"), orders: 0, total: 0 };
    entry.orders += 1;
    entry.total += s.total;
    customerTotals.set(s.customerId, entry);
  }
  const topCustomers = Array.from(customerTotals.values())
    .sort((a, b) => b.total - a.total)
    .slice(0, 10);

  // AC job performance reuses the one authoritative job-cost calculation.
  const jobItemsByJob = new Map<string, typeof localData.jobItems>();
  for (const item of localData.jobItems) {
    const list = jobItemsByJob.get(item.jobId) ?? [];
    list.push(item);
    jobItemsByJob.set(item.jobId, list);
  }
  const periodJobs = showAcJobs
    ? localData.acJobs.filter((j) => (!startIso || j.date >= startIso) && j.status !== "cancelled")
    : [];
  const costedJobs = periodJobs.map((j) => ({
    job: j,
    profit: computeJobProfitability(j, jobItemsByJob.get(j.id) ?? [], jobLinkedExpenseTotals.get(j.id) ?? []),
  }));

  const totalQuoted = costedJobs.reduce((s, c) => s + c.job.quotedAmount, 0);
  const totalJobCost = costedJobs.reduce((s, c) => s + c.profit.totalCost, 0);
  const totalJobMargin = totalQuoted - totalJobCost;
  const lowMarginJobs = costedJobs
    .filter((c) => isLowMarginJob(c.profit))
    .sort((a, b) => a.profit.grossMarginPct! - b.profit.grossMarginPct!)
    .slice(0, 10);

  // Headline Revenue/Profit fold in AC Jobs (showAcJobs is a capability
  // gate, not sector-specific — totalQuoted/totalJobMargin are already 0
  // for any org without the module, so this is a no-op for them). Before
  // this, these headline cards only ever summed product Sales, so a
  // service-heavy day/period on a Jobs-driven business (e.g. HVAC) could
  // read as near-zero here despite real completed jobs — correct numbers
  // were only visible on the separate Jobs tab below.
  const totalRevenue = salesRevenue + totalQuoted;
  const totalProfit = salesProfit + totalJobMargin;
  const profitMarginPct = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

  const periodLabel =
    period === "today"
      ? locale === "si"
        ? "අද"
        : locale === "ta"
          ? "இன்று"
          : "Today"
      : period === "yesterday"
        ? locale === "si"
          ? "ඊයේ"
          : locale === "ta"
            ? "நேற்று"
            : "Yesterday"
        : t(
            period === "7d" ? "reports.period_7d"
              : period === "30d" ? "reports.period_30d"
              : period === "month" ? "reports.period_month"
              : "reports.period_all",
          );

  const periodOptions = [
    { value: "today", label: locale === "si" ? "අද" : locale === "ta" ? "இன்று" : "Today" },
    { value: "yesterday", label: locale === "si" ? "ඊයේ" : locale === "ta" ? "நேற்று" : "Yesterday" },
    { value: "7d", label: t("reports.period_7d") },
    { value: "30d", label: t("reports.period_30d") },
    { value: "month", label: t("reports.period_month") },
    { value: "all", label: t("reports.period_all") },
  ];

  // Summary export uses return-adjusted headline revenue/profit. Product and
  // customer ranking tables remain invoiced activity, matching the screen.
  const reportsExportData: ReportsExportData = {
    periodLabel,
    totalRevenue,
    totalProfit,
    salesCount: sales.length,
    avgSale,
    topProducts,
    topCustomers,
    ...(showAcJobs && {
      acJobs: {
        totalQuoted,
        totalCost: totalJobCost,
        totalMargin: totalJobMargin,
        lowMarginJobs: lowMarginJobs.map(({ job, profit }) => ({
          customerName: job.customerName,
          jobNo: job.jobNo,
          grossProfit: profit.grossProfit,
          grossMarginPct: profit.grossMarginPct ?? 0,
        })),
      },
    }),
  };
  const reportsExportLabels = {
    period: t("reports.period"),
    totalRevenue: t("reports.total_revenue"),
    totalProfit: t("reports.total_profit"),
    salesCount: t("reports.sales_count"),
    avgSale: t("reports.avg_sale"),
    topProducts: t("reports.top_products"),
    productName: t("common.name"),
    qty: t("common.qty"),
    revenue: t("reports.revenue"),
    topCustomers: t("reports.top_customers"),
    customerName: t("common.name"),
    orders: t("reports.orders"),
    total: t("common.total"),
    acJobsTitle: t("reports.ac_jobs_title"),
    totalQuoted: t("costing.total_quoted"),
    totalCost: t("costing.total_cost"),
    totalMargin: t("costing.total_margin"),
    jobsNeedingAttention: t("reports.jobs_needing_attention"),
    jobCustomer: t("common.customer"),
    jobNo: t("reports.job_no"),
    margin: t("costing.total_margin"),
    marginPct: t("reports.margin_pct"),
  };

  return (
    <AppShell>
      <ProMain>
        {org.sector === "grocery" ? (
          <>
            <section className="mb-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-teal-700">{groceryWorkspaceCopy(locale, "reports").eyebrow}</p>
                  <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">{groceryWorkspaceCopy(locale, "reports").title}</h1>
                  <p className="mt-1 text-sm text-slate-600">{groceryWorkspaceCopy(locale, "reports").description}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <SelectInput
                    value={period}
                    onChange={(v) => setPeriod(v as Period)}
                    options={periodOptions}
                    className="w-40"
                  />
                  {canExport && (
                    <ExportActions
                      disabled={sales.length === 0 && costedJobs.length === 0 && periodReturns.length === 0}
                      onExportCsv={() => exportReportsCsv(localData.business, reportsExportData, reportsExportLabels)}
                      onPrintPdf={() => printReportsSummary(localData.business, reportsExportData, reportsExportLabels, t("reports.title"))}
                    />
                  )}
                </div>
              </div>
            </section>
            <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard label={t("reports.total_revenue")} value={formatLkr(totalRevenue)} />
              <MetricCard label={t("reports.total_profit")} value={formatLkr(totalProfit)} hint={`${profitMarginPct.toFixed(1)}% ${locale === "en" ? "profit margin" : t("reports.margin_pct")}`} tone={totalProfit < 0 ? "danger" : "positive"} />
              <MetricCard label={t("reports.sales_count")} value={String(sales.length)} />
              <MetricCard label={t("reports.avg_sale")} value={formatLkr(avgSale)} />
            </div>
          </>
        ) : (
          <PageHeader
            title={t("reports.title")}
            description={t("reports.subtitle")}
            actions={
            <>
              <SelectInput
                value={period}
                onChange={(v) => setPeriod(v as Period)}
                options={periodOptions}
                className="w-40"
              />
              {canExport && (
                <ExportActions
                  disabled={sales.length === 0 && costedJobs.length === 0 && periodReturns.length === 0}
                  onExportCsv={() => exportReportsCsv(localData.business, reportsExportData, reportsExportLabels)}
                  onPrintPdf={() =>
                    printReportsSummary(localData.business, reportsExportData, reportsExportLabels, t("reports.title"))
                  }
                />
              )}
            </>
            }
            metrics={
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard label={t("reports.total_revenue")} value={formatLkr(totalRevenue)} />
              <MetricCard label={t("reports.total_profit")} value={formatLkr(totalProfit)} hint={`${profitMarginPct.toFixed(1)}% ${t("reports.margin_pct")}`} tone={totalProfit < 0 ? "danger" : "positive"} />
              <MetricCard label={t("reports.sales_count")} value={String(sales.length)} />
              <MetricCard label={t("reports.avg_sale")} value={formatLkr(avgSale)} />
            </div>
            }
          />
        )}

        {returnAccountingError && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold leading-5 text-amber-900">
            Return credit-note adjustments could not be loaded, so revenue/profit are temporarily showing invoice values without those adjustments. {returnAccountingError}
          </div>
        )}

        {periodReturns.length > 0 && (
          <div className="mb-4 flex flex-col gap-2 rounded-xl border border-teal-100 bg-teal-50 px-4 py-3 text-xs font-semibold text-teal-900 sm:flex-row sm:items-center sm:justify-between">
            <span>{periodReturns.length} issued return credit note{periodReturns.length === 1 ? "" : "s"} included in this period</span>
            <span className="tabular-nums">Revenue reversal −{formatLkr(returnRevenueReversal)} · Profit reversal −{formatLkr(returnProfitReversal)}</span>
          </div>
        )}

        <div className="mb-4 [&_[role=tab][aria-selected=true]]:bg-teal-700 [&_[role=tab][aria-selected=true]]:text-white [&_[role=tab][aria-selected=true]]:ring-teal-700">
          <Tabs
            value={activeView}
            onChange={(value) => {
              userPickedTabRef.current = true;
              setActiveView(value as ReportView);
            }}
            tabs={[
              { value: "overview", label: t("reports.tab_overview") },
              ...(org.sector === "grocery"
                ? [
                    {
                      value: "departments",
                      label:
                        locale === "si"
                          ? "අංශ සහ භාණ්ඩ ආදායම"
                          : locale === "ta"
                            ? "துறை & பொருள் வருமானம்"
                            : "Departments & Items",
                    },
                  ]
                : []),
              { value: "sales", label: t("reports.tab_sales") },
              ...(showAcJobs ? [{ value: "jobs", label: t("reports.tab_jobs") }] : []),
            ]}
          />
        </div>

        {org.sector === "grocery" && activeView === "departments" && (
          <div className="space-y-5">
            {!history ? (
              <p role="status" className="rounded-xl bg-slate-100 p-3 text-sm text-slate-600">{t("common.loading")}</p>
            ) : history.unavailable && (
              <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                {locale === "si" ? "කාණ්ඩ ඉතිහාසය ලබාගත නොහැක. වාර්තාවේ වත්මන් කාණ්ඩ භාවිත වේ." :
                  locale === "ta" ? "வகை வரலாறு கிடைக்கவில்லை. அறிக்கை தற்போதைய வகைகளைப் பயன்படுத்துகிறது." :
                    "Category history is unavailable. This report currently uses the latest product categories."}
              </p>
            )}
            {/* Department Rollup Cards */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    {locale === "si"
                      ? "අංශ අනුව ආදායම (කුකුල් මස්, ඇඹරුම්, කුළුබඩු, මැලිබන්, මන්චි, ED)"
                      : locale === "ta"
                        ? "துறை வாரியான வருமானம் (கோழி, அரைவை, மசாலா, மாலிபன், மஞ்சி, ED)"
                        : "Department Revenue Breakdown (Chicken, Grinding, Spices, Maliban, Munchee, ED)"}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {locale === "si"
                      ? "ඕනෑම අංශයක් මත ක්ලික් කර එහි සෑම භාණ්ඩයකම ආදායම වෙනම බලන්න."
                      : locale === "ta"
                        ? "எந்தத் துறையையும் கிளிக் செய்து அதன் ஒவ்வொரு பொருளின் வருமானத்தையும் பார்க்கவும்."
                        : "Click any department card to filter every individual item inside it."}
                  </p>
                </div>
                {selectedDept !== "all" && (
                  <button
                    type="button"
                    onClick={() => setSelectedDept("all")}
                    className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-100"
                  >
                    {locale === "si" ? "සියලු අංශ පෙන්වන්න" : locale === "ta" ? "அனைத்து துறைகளையும் காட்டு" : "Show All Departments"}
                  </button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {deptReport.departments
                  .filter(
                    (d) =>
                      d.revenue > 0 ||
                      d.meta.id === "chicken" ||
                      d.meta.id === "grinding" ||
                      d.meta.id === "spices" ||
                      d.meta.id === "maliban" ||
                      d.meta.id === "munchee" ||
                      d.meta.id === "edinburgh",
                  )
                  .map((dept) => {
                    const active = selectedDept === dept.meta.id;
                    const label =
                      locale === "si" ? dept.meta.si : locale === "ta" ? dept.meta.ta : dept.meta.en;
                    return (
                      <button
                        key={dept.meta.id}
                        type="button"
                        onClick={() => setSelectedDept(active ? "all" : dept.meta.id)}
                        className={`rounded-2xl border p-4 text-left transition ${
                          active
                            ? "border-teal-500 bg-teal-50/70 shadow-sm ring-2 ring-teal-100"
                            : "border-slate-200 bg-white hover:border-teal-300 hover:bg-slate-50/60"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-lg" aria-hidden="true">{dept.meta.icon}</span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 tabular-nums text-[11px] font-bold text-slate-600">
                            {dept.sharePct.toFixed(1)}%
                          </span>
                        </div>
                        <p className="mt-2 truncate text-sm font-extrabold text-slate-900">{label}</p>
                        <p className="mt-1 tabular-nums text-xl font-black text-slate-950">
                          {formatLkr(dept.revenue)}
                        </p>
                        <div className="mt-2 flex items-center justify-between text-[11px] font-semibold text-slate-500">
                          <span>
                            {dept.items.length} {locale === "si" ? "භාණ්ඩ" : locale === "ta" ? "பொருட்கள்" : "sold"} · {Math.round(dept.qty * 100) / 100} qty
                          </span>
                          <span className="tabular-nums text-emerald-700">
                            +{formatLkr(dept.profit)}
                          </span>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-teal-500"
                            style={{ width: `${Math.min(100, Math.max(dept.revenue > 0 ? 4 : 0, dept.sharePct))}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>

            {/* Searchable Item-Wise Revenue Table */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-sm font-extrabold text-slate-900">
                  {locale === "si"
                    ? "භාණ්ඩ අනුව සම්පූර්ණ ආදායම් වගුව"
                    : locale === "ta"
                      ? "பொருள் வாரியான வருமான அட்டவணை"
                      : "Item-Wise Revenue Table"}
                </h3>
                <input
                  type="search"
                  value={itemRevenueSearch}
                  onChange={(e) => setItemRevenueSearch(e.target.value)}
                  placeholder={
                    locale === "si"
                      ? "භාණ්ඩයක් සොයන්න (උදා: Broiler, Drumstick, Grinding, Maliban)..."
                      : locale === "ta"
                        ? "பொருளைத் தேடு (எ.கா: Chicken, Grinding, Maliban)..."
                        : "Search item (e.g. Broiler, Drumstick, Grinding, Maliban, ED)…"
                  }
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900 outline-none focus:border-teal-500 sm:w-80"
                />
              </div>

              {(() => {
                const q = itemRevenueSearch.trim().toLowerCase();
                const visibleItems = deptReport.items.filter((item) => {
                  if (selectedDept !== "all" && item.department !== selectedDept) return false;
                  if (!q) return true;
                  return (
                    item.productName.toLowerCase().includes(q) ||
                    item.category.toLowerCase().includes(q)
                  );
                });
                if (visibleItems.length === 0) {
                  return <EmptyState title={t("reports.no_sales")} />;
                }
                return (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full min-w-[560px] text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                        <tr>
                          <th className="px-3.5 py-2.5">{t("common.name")}</th>
                          <th className="px-3.5 py-2.5">{locale === "si" ? "අංශය" : locale === "ta" ? "துறை" : "Department"}</th>
                          <th className="px-3.5 py-2.5 text-right">{t("common.qty")}</th>
                          <th className="px-3.5 py-2.5 text-right">{t("reports.revenue")}</th>
                          <th className="px-3.5 py-2.5 text-right">{t("reports.total_profit")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleItems.map((item) => {
                          const deptMeta = deptReport.departments.find((d) => d.meta.id === item.department)?.meta;
                          const deptLabel = deptMeta
                            ? locale === "si"
                              ? deptMeta.si
                              : locale === "ta"
                                ? deptMeta.ta
                                : deptMeta.en
                            : item.department;
                          return (
                            <tr key={JSON.stringify([item.productId || item.productName, item.category, item.department])} className="hover:bg-slate-50/70">
                              <td className="px-3.5 py-2.5 font-semibold text-slate-900">{item.productName}</td>
                              <td className="px-3.5 py-2.5 text-xs text-slate-600">
                                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-semibold">
                                  <span>{deptMeta?.icon}</span>
                                  <span>{deptLabel}</span>
                                </span>
                              </td>
                              <td className="px-3.5 py-2.5 text-right tabular-nums text-slate-700">
                                {Math.round(item.qty * 1000) / 1000}
                              </td>
                              <td className="px-3.5 py-2.5 text-right tabular-nums font-bold text-slate-950">
                                {formatLkr(item.revenue)}
                              </td>
                              <td className="px-3.5 py-2.5 text-right tabular-nums font-semibold text-emerald-700">
                                {formatLkr(item.profit)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {activeView === "overview" && (
          <>
            <PaymentMixSummary
              sales={sales}
              locale={locale}
              returnRevenueReversal={returnRevenueReversal}
            />
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.04)] sm:p-6">
          <SectionHeader title={locale === "si" ? "දෛනික විකුණුම්" : locale === "ta" ? "தினசரி விற்பனை" : "Daily invoice trend"} />
          {periodReturns.length > 0 && (
            <p className="mb-3 text-[11px] font-medium leading-5 text-slate-500">
              Trend bars show historical invoice activity. Return credit notes are applied to the headline revenue/profit totals above and are not assigned to arbitrary invoice days.
            </p>
          )}
          {trendValues.every((v) => v === 0) ? (
            <EmptyState title={t("reports.no_sales")} description={t("reports.no_sales_hint")} />
          ) : (
            <div className="flex min-w-0 gap-3">
              <div className="flex h-40 shrink-0 flex-col justify-between text-right text-[10px] tabular-nums text-slate-500" aria-hidden="true">
                {[1, 0.75, 0.5, 0.25, 0].map((fraction) => (
                  <span key={fraction}>{formatLkr(trendMax * fraction)}</span>
                ))}
              </div>
              <div className="min-w-0 flex-1 overflow-x-auto pb-2">
                <div className="flex items-end gap-2" style={{ minWidth: Math.max(0, trendDays.length * 48) }}>
                  {trendDays.map((iso, i) => (
                    <div key={iso} className="group flex min-w-0 flex-1 flex-col items-center gap-2">
                      <div tabIndex={0} aria-label={`${dayLabel(iso, locale)}: ${formatLkr(trendValues[i])}`} title={`${dayLabel(iso, locale)}: ${formatLkr(trendValues[i])}`} className="relative flex h-40 w-full items-end justify-center border-b border-slate-200 outline-none focus-visible:ring-2 focus-visible:ring-teal-500">
                        <div className="absolute inset-0 pointer-events-none flex flex-col justify-between" aria-hidden="true">
                          {[0, 1, 2, 3].map((line) => <span key={line} className="border-t border-slate-100" />)}
                        </div>
                        <div className="relative w-full max-w-14 rounded-t-md bg-teal-600" style={{ height: `${(trendValues[i] / trendMax) * 100}%` }} />
                        <span className="absolute top-1 z-10 hidden whitespace-nowrap rounded bg-slate-900 px-2 py-1 text-[10px] text-white group-hover:block group-focus-within:block">{formatLkr(trendValues[i])}</span>
                      </div>
                      <span className="whitespace-nowrap text-[10px] text-slate-500">{dayLabel(iso, locale)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
          </>
        )}

        {activeView === "sales" && <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.04)] sm:p-6">
            <SectionHeader title={t("reports.top_products")} />
            {periodReturns.length > 0 && (
              <p className="mb-2 text-[11px] font-medium leading-5 text-slate-500">Gross invoiced activity; return credit notes are not guessed against product rankings.</p>
            )}
            {topProducts.length === 0 ? (
              <EmptyState title={t("reports.no_sales")} description={t("reports.no_sales_hint")} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {topProducts.map((p, i) => (
                  <li key={`${p.name}-${i}`} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{p.name}</p>
                      <p className="text-xs text-slate-500">{p.qty} {t("common.qty")}</p>
                    </div>
                    <span className="shrink-0 tabular-nums font-semibold text-teal-700">{formatLkr(p.revenue)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.04)] sm:p-6">
            <SectionHeader title={t("reports.top_customers")} />
            {periodReturns.length > 0 && (
              <p className="mb-2 text-[11px] font-medium leading-5 text-slate-500">Gross invoiced activity; aggregate credit notes are not assigned to a customer ranking without explicit return-line attribution.</p>
            )}
            {topCustomers.length === 0 ? (
              <EmptyState title={t("reports.no_customer_sales")} description={t("reports.no_customer_sales_hint")} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {topCustomers.map((c, i) => (
                  <li key={`${c.name}-${i}`} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{c.name}</p>
                      <p className="text-xs text-slate-500">{c.orders} {t("reports.orders")}</p>
                    </div>
                    <span className="shrink-0 tabular-nums font-semibold text-teal-700">{formatLkr(c.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>}

        {showAcJobs && activeView === "jobs" && (
          <div>
            <SectionHeader title={t("reports.ac_jobs_title")} />
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <MetricCard label={t("costing.total_quoted")} value={formatLkr(totalQuoted)} />
              <MetricCard label={t("costing.total_cost")} value={formatLkr(totalJobCost)} />
              <MetricCard
                label={t("costing.total_margin")}
                value={formatLkr(totalJobMargin)}
                tone={totalJobMargin < 0 ? "danger" : "positive"}
              />
            </div>

            <div className="mt-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.04)] sm:p-6">
              <SectionHeader title={t("reports.jobs_needing_attention")} />
              {costedJobs.length === 0 ? (
                <EmptyState title={t("reports.no_ac_jobs")} description={t("reports.no_ac_jobs_hint")} />
              ) : lowMarginJobs.length === 0 ? (
                <EmptyState title={t("reports.no_low_margin_jobs")} description={t("reports.no_low_margin_jobs_hint")} />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {lowMarginJobs.map(({ job, profit }) => (
                    <li key={job.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{job.customerName}</p>
                        <p className="text-xs text-slate-500">{job.jobNo}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="tabular-nums font-semibold text-rose-700">{formatLkr(profit.grossProfit)}</p>
                        <p className="text-xs text-rose-600">{profit.grossMarginPct!.toFixed(1)}%</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </ProMain>
    </AppShell>
  );
}
