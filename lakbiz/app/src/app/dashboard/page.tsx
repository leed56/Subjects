"use client";
import {HvacDashboard} from "@/components/hvac/dispatch";

/**
 * Owner dashboard — operational command center (dashboard refinement pass).
 *
 * Rebuilt from the original card-grid dashboard around one priority order:
 * TODAY → OPERATIONS → NEEDS ATTENTION → FINANCIAL POSITION → TREND. Every
 * number here is read from `getDashboardStats()` (extended, not duplicated)
 * plus the existing `getVatQuarterSummary`/`getIncomeTaxYearSummary` — no
 * new Supabase queries, no fabricated data. See docs/IMPLEMENTATION_PROGRESS.md
 * for the full before/after writeup.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AcServiceDoneDialog } from "@/components/ac-service-done-dialog";
import { OfflineSyncNotice } from "@/components/offline-sync-notice";
import { AppShell } from "@/components/shell/app-shell";
import { ProMain, ProLoadingState } from "@/components/ui/pro-shell";
import {
  PageHeader,
  MetricCard,
  SectionHeader,
  EmptyState,
  StatusBadge,
  ActionMenu,
} from "@/components/ui/primitives";
import { DataTable, type DataTableColumn } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/ui/overlay";
import { CallLink, NavigateLink } from "@/components/ui/field-links";
import { jobStatusLabel } from "@/lib/ac-jobs";
import { jobTypeLabel } from "@/lib/ac-job-types";
import { formatLkr, initialsFor } from "@/lib/format";
import { exportAccountantPack } from "@/lib/export";
import { contactTypeI18nKey } from "@/lib/contact-type";
import { useLocale } from "@/lib/i18n/locale-provider";
import { paymentLabel } from "@/lib/i18n/payment";
import { getDashboardStats } from "@/lib/store/actions";
import { useAppStore } from "@/lib/store/use-app-store";
import type { ACJob, Contractor, Technician } from "@/lib/store/types";
import { getVatQuarterSummary } from "@/lib/vat";
import { getIncomeTaxYearSummary, summarizeFiscalExpenses } from "@/lib/income-tax";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { canAccessShopRoute } from "@/lib/org-role/permissions";
import { fetchOrgExpenses, type Expense } from "@/lib/supabase/expenses-client";
import { computeJobProfitability, isLowMarginJob } from "@/lib/job-profitability";
import { localizedDashboardPreset } from "@/lib/sector-dashboard";
import {
  fetchSectorOperationalSnapshot,
  summarizeTextileRolls,
  type SectorOperationalSnapshot,
} from "@/lib/supabase/sector-dashboard-client";
import { buildTextileAttentionActions } from "@/components/dashboard/sector-command-center";
import { getRevenueTrend, localeTag, type Locale, type TrendPeriod } from "@/lib/revenue-trend";
import {
  buildDepartmentRevenueReport,
  isGenuinePoultryProduct,
} from "@/lib/reports/department-revenue";
import { computePaymentSplit } from "@/lib/dashboard/payment-split";
import { readMixedSaleCashMap } from "@/components/sales/cash-shift-drawer";

/** Same assignee-resolution convention as the Schedule page (Phase 7) —
 * a job's "team" is whichever technician or contractor it's assigned to,
 * not the mostly-unpopulated crews.crew_id (see docs, Phase 6 known gap). */
function assigneeName(job: ACJob, technicians: Technician[], contractors: Contractor[]): string | undefined {
  if (job.assigneeType === "team") return technicians.find((x) => x.id === job.assigneeId)?.name;
  if (job.assigneeType === "contractor") return contractors.find((x) => x.id === job.assigneeId)?.name;
  return undefined;
}

/** Small 3-way locale pick for the handful of textile Phase-1 strings below
 * that aren't (yet) migrated into translations.ts's keyed dictionaries —
 * shorter than repeating nested ternaries at each call site. */
function tt(locale: Locale, si: string, en: string, ta: string): string {
  if (locale === "si") return si;
  if (locale === "ta") return ta;
  return en;
}

function dateHeading(locale: Locale): string {
  return new Date().toLocaleDateString(localeTag(locale), {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

const primaryButton =
  "inline-flex h-9 items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 text-sm font-semibold text-white hover:bg-teal-700";
const ghostLink = "text-xs font-semibold text-teal-700 hover:underline";

/** Card shell used throughout — one consistent 10-14px-radius, subtle-border
 * container, replacing the old dashboard's mix of flat cards and the
 * oversized black/indigo MeterCards. */
function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-slate-200 bg-white p-4 sm:p-5 ${className}`}>{children}</div>;
}

/** A single compact, actionable "Needs Attention" row — never a whole card
 * per alert, per the density requirement. */
function AttentionRow({
  title,
  description,
  actionLabel,
  actionHref,
  tone,
}: {
  title: string;
  description: string;
  actionLabel: string;
  actionHref: string;
  tone: "danger" | "warning";
}) {
  const dot = tone === "danger" ? "bg-rose-500" : "bg-amber-500";
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5">
      <div className="flex min-w-0 items-start gap-2.5">
        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">{title}</p>
          <p className="truncate text-xs text-slate-500">{description}</p>
        </div>
      </div>
      <Link href={actionHref} className="shrink-0 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
        {actionLabel}
      </Link>
    </div>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const { data, ready, resetAllToCloud, recordACServiceToCloud } = useAppStore();
  const { t, locale } = useLocale();
  const { can, org, isReadOnly, canSeeFinancials, orgRole } = useSubscription();
  const canExport = can("export");
  const showAcJobs = can("ac_jobs");
  const [serviceDoneJob, setServiceDoneJob] = useState<ACJob | null>(null);
  const [resetting, setResetting] = useState(false);
  const [resetMessage, setResetMessage] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const [trendPeriod, setTrendPeriod] = useState<TrendPeriod>("6m");
  const [showIncomeTax, setShowIncomeTax] = useState(false);

  // HVAC platform Phase 14 — job profitability needs job-linked Expenses
  // (Phase 7), which are cloud-only, not part of the local-first store
  // this page otherwise reads from. Same fetch-on-mount pattern as
  // /job-costing, which already does exactly this. Gated on
  // canSeeFinancials up front: never even request the data a technician
  // isn't allowed to see.
  const [expenses, setExpenses] = useState<Expense[] | null>(null);
  useEffect(() => {
    if (!canSeeFinancials || !org.isAuthenticated || !org.id) {
      setExpenses(null);
      return;
    }
    let cancelled = false;
    void fetchOrgExpenses(org.id).then((result) => {
      if (cancelled) return;
      setExpenses(result.error ? null : result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [canSeeFinancials, org.isAuthenticated, org.id]);

  // Textile roll/quarantine/receivable snapshot — same fetch the sector
  // command centre makes (see sector-command-center.tsx), read here too so
  // the dashboard's own "Needs Attention" card can report the exact same
  // exceptions (via buildTextileAttentionActions) instead of a second,
  // independently-derived — and potentially contradictory — list. Gated
  // identically to the command centre's own effect.
  const [textileSnapshot, setTextileSnapshot] = useState<SectorOperationalSnapshot | null>(null);
  useEffect(() => {
    if (org.sector !== "textile" || !org.isAuthenticated || !org.id) {
      setTextileSnapshot(null);
      return;
    }
    let cancelled = false;
    void fetchSectorOperationalSnapshot(org.id, org.sector, canSeeFinancials).then((result) => {
      if (!cancelled) setTextileSnapshot(result);
    });
    return () => {
      cancelled = true;
    };
  }, [canSeeFinancials, org.id, org.isAuthenticated, org.sector]);

  if (!ready || !data) {
    return (
      <AppShell>
        <ProMain>
          <ProLoadingState label={t("common.loading")} />
        </ProMain>
      </AppShell>
    );
  }

  const stats = getDashboardStats(data);
  const expenseSummary = expenses ? summarizeFiscalExpenses(expenses, new Date(), data.business.quarterStartMonth ?? 4) : null;
  const jobLinkedExpenseTotals = expenseSummary?.jobLinked ?? null;
  const shopName = data.business.name || org.name || "LakBiz";
  const isTechnician = orgRole === "technician";
  // showAcJobs is only the plan-feature gate; cashier can't reach /jobs,
  // /schedule, or /teams at all (see permissions.ts SHOP_STAFF_ROUTES),
  // so AC-jobs dashboard sections need both checks, not just the feature
  // flag — otherwise a cashier sees job data and a "+ New job" button
  // that just bounces them back here via the route guard.
  const canSeeJobs = showAcJobs && orgRole !== "cashier";

  // Job profitability this month — reuses computeJobProfitability (Phase
  // 8), the one authoritative calculation, exactly as /job-costing does.
  // Not a separate/simplified dashboard-only formula. Feeds a compact
  // "Needs Attention" row below rather than its own card — consistent
  // with this page's "one row per alert, not a card per alert" density
  // rule (see AttentionRow's docstring).
  const jobItemsByJob = new Map<string, typeof data.jobItems>();
  for (const item of data.jobItems) {
    const list = jobItemsByJob.get(item.jobId) ?? [];
    list.push(item);
    jobItemsByJob.set(item.jobId, list);
  }
  const monthKey = new Date().toISOString().slice(0, 7);
  const monthJobs =
    showAcJobs && canSeeFinancials
      ? data.acJobs.filter((j) => j.date.startsWith(monthKey) && j.status !== "cancelled")
      : [];
  const monthCosted = jobLinkedExpenseTotals
    ? monthJobs.map((j) => ({
        job: j,
        profit: computeJobProfitability(j, jobItemsByJob.get(j.id) ?? [], jobLinkedExpenseTotals.get(j.id) ?? []),
      }))
    : [];
  const lowMarginJobs = monthCosted
    .filter((c) => isLowMarginJob(c.profit))
    .sort((a, b) => (a.profit.grossMarginPct ?? 0) - (b.profit.grossMarginPct ?? 0));

  // Today's Jobs — same "quoted revenue, real cost via
  // computeJobProfitability" basis as monthCosted above, just scoped to
  // today instead of this month, so the headline Today's Sales/Profit
  // cards below can fold in AC Jobs revenue for any org with the module
  // (showAcJobs is a capability gate, not a sector one — this isn't
  // HVAC-only). Jobs are as much a shop's revenue as product Sales;
  // these headline cards previously only ever summed data.sales, so a
  // service-heavy day could show as near-zero here even with real jobs
  // completed — the correct numbers were several clicks away on /jobs,
  // /job-costing or the sector command-center card, never at a glance.
  const todayKey = new Date().toISOString().slice(0, 10);
  const todayJobs =
    showAcJobs && canSeeFinancials
      ? data.acJobs.filter((j) => j.date.startsWith(todayKey) && j.status !== "cancelled")
      : [];
  const todayJobsCosted = jobLinkedExpenseTotals
    ? todayJobs.map((j) => computeJobProfitability(j, jobItemsByJob.get(j.id) ?? [], jobLinkedExpenseTotals.get(j.id) ?? []))
    : [];
  const todayJobsRevenue = todayJobs.reduce((sum, j) => sum + j.quotedAmount, 0);
  const todayJobsProfit = todayJobsCosted.reduce((sum, p) => sum + p.grossProfit, 0);
  // Both fall back to the sales-only figures automatically: todayJobs is
  // already [] whenever showAcJobs/canSeeFinancials is false, so these
  // combined totals equal the plain sales totals for every non-Jobs org.
  const combinedTodayRevenue = stats.todaySales + todayJobsRevenue;
  const combinedTodayProfit = stats.todayProfit + todayJobsProfit;
  const todaySalesList = data.sales.filter((s) => s.date.startsWith(todayKey));
  const todayPaymentSplit = computePaymentSplit(
    todaySalesList,
    org.id ? readMixedSaleCashMap(org.id) : undefined,
  );
  const todayCashTotal = todayPaymentSplit.cashTotal;
  const todayDigitalTotal = todayPaymentSplit.digitalTotal;

  const handleReset = async () => {
    if (resetting || isReadOnly) return;
    setResetting(true);
    setResetMessage("");
    const result = await resetAllToCloud();
    setResetting(false);
    setConfirmReset(false);
    if (!result.ok) setResetMessage(result.error ?? t("common.save_failed"));
  };

  const resetFooter = (
    <div className="mt-8 flex flex-col items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-4 text-center text-xs font-medium text-slate-500 sm:flex-row sm:text-left">
      <span>{resetMessage || t(org.isAuthenticated ? "common.saved_cloud" : "common.saved_browser")}</span>
      <button
        type="button"
        onClick={() => setConfirmReset(true)}
        disabled={resetting || isReadOnly}
        className="rounded-full px-3 py-1.5 font-semibold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {resetting ? t("common.saving") : t("common.reset_data")}
      </button>
    </div>
  );

  const resetDialog = (
    <ConfirmDialog
      open={confirmReset}
      title={t("common.confirm_delete")}
      tone="danger"
      confirmLabel={t("common.reset_data")}
      cancelLabel={t("common.cancel")}
      loading={resetting}
      onConfirm={() => void handleReset()}
      onClose={() => setConfirmReset(false)}
    />
  );

  // ---------------------------------------------------------------------
  // Technician view: a simplified, financial-free job list. Deliberately
  // titled "Today's Jobs" rather than "My Jobs" — org_members.role
  // "technician" (the login) has no link to a specific technicians.id row
  // (the workforce roster used for job assignment), so there is no
  // reliable way to filter to "this person's" jobs specifically. Showing
  // all of today's real jobs, honestly labeled, beats guessing a filter
  // that could silently hide or misattribute work. See final report.
  // ---------------------------------------------------------------------
  if (org.sector==="ac_hvac" && canSeeJobs) return <AppShell><ProMain><HvacDashboard data={data}/></ProMain></AppShell>;
  if (isTechnician) {
    return (
      <AppShell>
        <ProMain>
          <PageHeader
            title={t("dash.tech_title")}
            description={`${dateHeading(locale)} · ${t("dash.tech_subtitle")}`}
          />
          <Card>
            <SectionHeader title={t("dash.operations_title")} action={<Link href="/schedule" className={ghostLink}>{t("schedule.title")}</Link>} />
            {stats.todayJobs.length === 0 ? (
              <EmptyState title={t("dash.tech_no_jobs")} description={t("dash.tech_no_jobs_desc")} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {stats.todayJobs.map((job) => (
                  <li key={job.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{job.customerName}</p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {jobTypeLabel(job.jobType, locale)} · {job.address}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <StatusBadge tone={job.status === "completed" || job.status === "installed" ? "positive" : "info"}>
                        {jobStatusLabel(job.status, locale)}
                      </StatusBadge>
                      {job.phone && <CallLink phone={job.phone} label={t("common.call")} variant="icon" />}
                      <NavigateLink address={job.address} label={t("common.navigate")} variant="icon" />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </ProMain>
      </AppShell>
    );
  }

  // ---------------------------------------------------------------------
  // Smart onboarding state: truly no business data yet (not just "no
  // products", the old check) — no customers, products, sales, or jobs at
  // all. Switches to the real dashboard automatically the moment any of
  // that exists; nothing to dismiss.
  // ---------------------------------------------------------------------
  const dashboardPreset = localizedDashboardPreset(org.sector, locale);
  const dashboardPrimary = canAccessShopRoute(orgRole, dashboardPreset.primaryAction.href)
    ? dashboardPreset.primaryAction
    : { href: "/sales", label: t("dash.new_sale") };
  const hasAnyData =
    data.customers.length > 0 ||
    data.products.length > 0 ||
    data.sales.length > 0 ||
    data.acJobs.length > 0 ||
    data.vehicles.length > 0;

  const onboardingLinks =
    org.sector === "textile"
      ? ["/stock", "/stock/rolls", "/textile/trade-control", "/sales"]
      : org.sector === "car_sales"
        ? ["/vehicles", "/customers", "/vehicles"]
        : ["/stock", "/customers", dashboardPrimary.href];

  // Textile keeps its compact command centre visible from day one because
  // physical rolls, cuts and dispatches live in RLS-protected sector tables
  // rather than the local-first store used by this generic empty check. Its
  // command centre progressively removes completed setup milestones.
  if (!hasAnyData && org.sector !== "textile") {
    return (
      <AppShell>
        <ProMain>
          <PageHeader title={`${dashboardPreset.title} · ${shopName}`} description={dashboardPreset.subtitle} />
          <OfflineSyncNotice />
          <EmptyState
            title={dashboardPreset.onboardingTitle}
            description={dashboardPreset.onboardingDescription}
            action={
              <div className="mx-auto max-w-md space-y-2 text-left">
                {dashboardPreset.onboardingSteps.map((step, index) => (
                  <Link
                    key={step}
                    href={onboardingLinks[index] ?? dashboardPrimary.href}
                    className="group flex min-h-11 items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 transition hover:border-teal-300 hover:bg-teal-50/40"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-100 text-xs font-bold text-teal-700">
                      {index + 1}
                    </span>
                    <span className="flex-1 text-sm font-medium text-slate-700 group-hover:text-slate-950">{step}</span>
                    <span className="text-sm font-bold text-teal-700" aria-hidden="true">→</span>
                  </Link>
                ))}
              </div>
            }
          />
        </ProMain>
      </AppShell>
    );
  }

  // Textile starts with a focused setup workspace instead of repeating
  // zero-value sales, finance, trend and attention panels. The live sector
  // command centre inside OfflineSyncNotice owns these first-run steps and
  // switches itself to operational roll intelligence as data arrives.
  if (!hasAnyData && org.sector === "textile") {
    return (
      <AppShell>
        <ProMain>
          <PageHeader
            title={`${dashboardPreset.title} · ${shopName}`}
            description={`${dashboardPreset.subtitle} · ${org.isAuthenticated ? t("dash.cloud_synced") : t("common.saved_browser")}`}
          />
          <OfflineSyncNotice />
          {resetFooter}
          {resetDialog}
        </ProMain>
      </AppShell>
    );
  }

  // ---------------------------------------------------------------------
  // Full owner/manager/data_entry/cashier dashboard.
  // ---------------------------------------------------------------------
  const vat = canSeeFinancials ? getVatQuarterSummary(data) : null;
  const incomeTax = canSeeFinancials && expenseSummary
    ? getIncomeTaxYearSummary(data, new Date(), expenseSummary.generalTotal, expenseSummary.jobLinked)
    : null;
  const marginPct = combinedTodayRevenue > 0 ? Math.round((combinedTodayProfit / combinedTodayRevenue) * 100) : 0;
  const trend = getRevenueTrend(data.sales, trendPeriod, locale, new Date());
  const trendMax = Math.max(1, ...trend.map((p) => Math.max(p.revenue, p.profit)));
  const trendRevenueTotal = trend.reduce((s, p) => s + p.revenue, 0);
  const trendProfitTotal = trend.reduce((s, p) => s + p.profit, 0);
  const trendAvgMargin = trendRevenueTotal > 0 ? Math.round((trendProfitTotal / trendRevenueTotal) * 100) : 0;

  // Dashboard state model (textile) — distinguishes "master data/rolls
  // exist but nothing has actually been sold or collected yet" from real
  // operating activity, so the top KPI row and financial snapshot below
  // don't show a wall of meaningless zeros for an org that just finished
  // fixture/onboarding setup. data.sales is the same source SectorCommandCenter
  // already uses for "Complete the first fabric sale" (see its milestones),
  // so this stays consistent with that component rather than inventing a
  // second definition of "no transactions yet".
  const textileHasCatalog =
    org.sector === "textile" &&
    (data.products.some((p) => p.sectorId === "textile" && p.active) || (textileSnapshot?.textileRolls.length ?? 0) > 0);
  const textileNoTransactions = textileHasCatalog && data.sales.length === 0;
  // Roll-inventory summary shown instead of the generic (and, before any
  // sale exists, entirely-zero) sales/profit/payments KPIs — same
  // metre/yard split SectorCommandCenter already uses, kept separate per
  // the "never add metres and yards" rule.
  const textileRollSummary = textileSnapshot ? summarizeTextileRolls(textileSnapshot) : null;

  // Needs Attention — only real, currently-true items, most severe first.
  type Alert = { key: string; title: string; description: string; actionLabel: string; actionHref: string; tone: "danger" | "warning" };
  const alerts: Alert[] = [];
  if (org.sector === "textile" && textileSnapshot) {
    for (const action of buildTextileAttentionActions(textileSnapshot, locale)) {
      alerts.push({
        key: action.key,
        title: action.title,
        description: action.detail,
        actionLabel: t("dash.view"),
        actionHref: action.href,
        tone: action.tone,
      });
    }
  }
  if (canSeeJobs && stats.todayJobsUnassignedCount > 0) {
    alerts.push({
      key: "unassigned",
      title: t("dash.attention_unassigned").replace("{count}", String(stats.todayJobsUnassignedCount)),
      description: t("dash.attention_unassigned_desc"),
      actionLabel: t("dash.action_assign"),
      actionHref: "/jobs",
      tone: "danger",
    });
  }
  if (canSeeFinancials && stats.overLimitCustomerCount > 0) {
    alerts.push({
      key: "over_limit",
      title: t("dash.attention_over_limit").replace("{count}", String(stats.overLimitCustomerCount)),
      description: t("dash.attention_over_limit_desc").replace("{amount}", stats.overLimitCustomerTotal.toLocaleString("en-LK", { maximumFractionDigits: 0 })),
      actionLabel: t("dash.action_view_customers"),
      actionHref: "/customers",
      tone: "danger",
    });
  }
  if (canSeeJobs && stats.acServiceOverdueCount > 0) {
    alerts.push({
      key: "overdue_service",
      title: t("dash.attention_services_overdue").replace("{count}", String(stats.acServiceOverdueCount)),
      description: t("dash.attention_services_due_desc"),
      actionLabel: t("dash.action_view_services"),
      actionHref: "/jobs",
      tone: "danger",
    });
  }
  if (stats.lowStockCount > 0) {
    alerts.push({
      key: "low_stock",
      title: t("dash.attention_low_stock").replace("{count}", String(stats.lowStockCount)),
      description: t("dash.attention_low_stock_desc"),
      actionLabel: t("nav.stock"),
      actionHref: "/stock",
      tone: "warning",
    });
  }
  if (canSeeJobs && stats.acServiceDueSoonCount > 0) {
    alerts.push({
      key: "due_soon",
      title: t("dash.attention_services_due").replace("{count}", String(stats.acServiceDueSoonCount)),
      description: t("dash.attention_services_due_desc"),
      actionLabel: t("dash.action_view_services"),
      actionHref: "/jobs",
      tone: "warning",
    });
  }
  if (canSeeFinancials && stats.payableOutstanding > 0) {
    alerts.push({
      key: "payables",
      title: t("dash.attention_payables").replace("{count}", String(stats.topPayables.length)),
      description: formatLkr(stats.payableOutstanding),
      actionLabel: t("dash.action_view_payables"),
      actionHref: "/suppliers",
      tone: "warning",
    });
  }
  if (canSeeFinancials && lowMarginJobs.length > 0) {
    alerts.push({
      key: "low_margin_jobs",
      title: t("dash.attention_low_margin").replace("{count}", String(lowMarginJobs.length)),
      description: t("dash.attention_low_margin_desc"),
      actionLabel: t("costing.title"),
      actionHref: "/job-costing",
      tone: "warning",
    });
  }
  if (canSeeFinancials && stats.openPurchaseOrderCount > 0) {
    alerts.push({
      key: "open_pos",
      title: t("dash.attention_open_pos").replace("{count}", String(stats.openPurchaseOrderCount)),
      description: formatLkr(stats.openPurchaseOrderValue),
      actionLabel: t("nav.suppliers"),
      actionHref: "/suppliers",
      tone: "warning",
    });
  }

  // Today's Operations table columns.
  const operationsColumns: DataTableColumn<ACJob>[] = [
    {
      key: "customer",
      header: t("common.customer"),
      render: (job) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-900">{job.customerName}</p>
          <p className="truncate text-xs text-slate-400">{job.jobNo}</p>
        </div>
      ),
    },
    {
      key: "job",
      header: t("dash.col_job"),
      render: (job) => (
        <div className="min-w-0">
          <p className="truncate text-slate-700">{jobTypeLabel(job.jobType, locale)}</p>
          {job.description && <p className="truncate text-xs text-slate-400">{job.description}</p>}
        </div>
      ),
    },
    {
      key: "team",
      header: t("dash.col_team"),
      hideOnMobile: true,
      render: (job) => {
        const name = assigneeName(job, data.technicians, data.contractors);
        return name ? <span className="text-slate-700">{name}</span> : <StatusBadge tone="warning">{t("dash.status_unassigned")}</StatusBadge>;
      },
    },
    {
      key: "status",
      header: t("common.status"),
      render: (job) => <StatusBadge tone={job.status === "completed" || job.status === "installed" ? "positive" : job.status === "service_due" ? "warning" : "info"}>{jobStatusLabel(job.status, locale)}</StatusBadge>,
    },
    // Part 9's explicit column list — Amount, financial-gated same as
    // every other money figure on this page. "Due" is deliberately not a
    // column here: stats.todayJobs is already filtered to
    // scheduledDate === today (actions.ts), so a due-date column on a
    // today-only list would just repeat "today" on every row.
    ...(canSeeFinancials
      ? [
          {
            key: "amount",
            header: t("common.total"),
            align: "right" as const,
            hideOnMobile: true,
            render: (job: ACJob) => <span className="font-mono tabular-nums text-slate-900">{formatLkr(job.quotedAmount)}</span>,
          },
        ]
      : []),
    {
      key: "action",
      header: t("dash.col_action"),
      hideOnMobile: true,
      align: "right",
      render: () => <span className={ghostLink}>{t("dash.view")} →</span>,
    },
  ];

  // Teams Today — grouped by real assignee (technician/contractor), not
  // the largely-unpopulated crew_id (see docs/IMPLEMENTATION_PROGRESS.md,
  // Phase 6 known gap, and the note on assigneeName() above).
  type TeamGroup = { key: string; name: string; jobs: ACJob[] };
  const teamGroups = new Map<string, TeamGroup>();
  for (const job of stats.todayJobs) {
    const name = assigneeName(job, data.technicians, data.contractors);
    const key = job.assigneeType && job.assigneeId ? `${job.assigneeType}:${job.assigneeId}` : "unassigned";
    const existing = teamGroups.get(key);
    if (existing) existing.jobs.push(job);
    else teamGroups.set(key, { key, name: name ?? t("dash.status_unassigned"), jobs: [job] });
  }
  const teamGroupList = Array.from(teamGroups.values()).sort((a, b) => (a.key === "unassigned" ? 1 : b.key === "unassigned" ? -1 : b.jobs.length - a.jobs.length));

  return (
    <AppShell>
      <ProMain>
        <PageHeader
          title={`${dashboardPreset.title} · ${shopName}`}
          description={`${dashboardPreset.subtitle} · ${dateHeading(locale)}${org.isAuthenticated ? ` · ${t("dash.cloud_synced")}` : ` · ${t("common.saved_browser")}`}${isReadOnly ? ` · ${t("sub.read_only")}` : ""}`}
          actions={
            <>
              <Link href={dashboardPrimary.href} className={primaryButton}>
                + {textileNoTransactions
                  ? locale === "si"
                    ? "පළමු රෙදි අලෙවිය සම්පූර්ණ කරන්න"
                    : locale === "ta"
                      ? "முதல் துணி விற்பனையை முடிக்கவும்"
                      : "Complete first fabric sale"
                  : dashboardPrimary.label}
              </Link>
              {canSeeJobs && <Link href="/jobs" className={primaryButton}>{t("jobs.new")}</Link>}
              <ActionMenu
                label={t("dash.more")}
                items={[
                  { label: t("dash.add_stock"), onSelect: () => router.push("/stock") },
                  { label: t("cust.add"), onSelect: () => router.push("/customers") },
                  ...(canSeeFinancials ? [{ label: t("expenses.add"), onSelect: () => router.push("/expenses") }] : []),
                  ...(canExport && canSeeFinancials
                    ? [
                        {
                          label: t("export.accountant_pack"),
                          onSelect: () =>
                            exportAccountantPack(
                              data.business,
                              { sales: data.sales, products: data.products, customers: data.customers },
                              {
                                includeProfit: true,
                                includeBuyPrice: true,
                                salesLabels: {
                                  billNo: t("bills.bill_no"),
                                  date: t("common.date"),
                                  customer: t("common.customer"),
                                  payment: t("common.payment"),
                                  items: t("common.items"),
                                  discount: t("sales.discount"),
                                  subtotal: t("vat.subtotal"),
                                  vat: t("vat.output_vat"),
                                  total: t("common.total"),
                                  profit: t("common.profit"),
                                },
                                stockLabels: {
                                  name: t("common.name"),
                                  sku: t("stock.sku"),
                                  category: t("stock.category"),
                                  condition: t("stock.condition"),
                                  qty: t("common.qty"),
                                  sellPrice: t("stock.sell_price"),
                                  buyPrice: t("stock.buy_price"),
                                  reorderLevel: t("stock.reorder_level"),
                                },
                                customerLabels: {
                                  name: t("common.name"),
                                  type: t("cust.contact_type"),
                                  contactPerson: t("cust.contact_person"),
                                  phone: t("common.phone"),
                                  address: t("common.address"),
                                  vatNumber: t("cust.vat_number"),
                                  creditBalance: t("cust.credit_owed"),
                                  creditLimit: t("cust.credit_limit"),
                                },
                                paymentLabel: (m) => paymentLabel(t, m),
                                typeLabel: (type) => t(contactTypeI18nKey(type)),
                                conditionLabel: (c) => t(c === "used" ? "stock.condition_used" : "stock.condition_new"),
                              },
                            ),
                        },
                      ]
                    : []),
                ]}
              />
            </>
          }
          metrics={
            textileNoTransactions ? (
              // inventory_ready_no_transactions: rolls/products/customers
              // exist but nothing has been sold yet, so "Today's sales",
              // "Today's profit" and "Payments received" would all be
              // real, correctly-computed zeros — meaningless clutter on a
              // dashboard that just finished setup. Show what's actually
              // true instead: operational roll inventory.
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard label={tt(locale, "සක්‍රීය Rolls", "Active rolls", "செயலில் உள்ள Rolls")} value={textileRollSummary ? String(textileRollSummary.activeRolls) : "—"} hint={tt(locale, "විකිණීමට ඇති Rolls", "Available rolls", "கிடைக்கும் Rolls")} />
                <MetricCard label={tt(locale, "මීටර් ශේෂය", "Metre balance", "மீட்டர் இருப்பு")} value={textileRollSummary ? textileRollSummary.metres.toFixed(3) : "—"} hint={tt(locale, "ඉතිරි මීටර්", "Remaining metres", "மீதமுள்ள மீட்டர்கள்")} />
                <MetricCard label={tt(locale, "යාර්ඩ් ශේෂය", "Yard balance", "யார்டு இருப்பு")} value={textileRollSummary ? textileRollSummary.yards.toFixed(3) : "—"} hint={tt(locale, "ඉතිරි යාර්ඩ්", "Remaining yards", "மீதமுள்ள யார்டுகள்")} />
                <MetricCard
                  label={tt(locale, "ඉතිරි කැබලි", "Remnants", "மீதிகள்")}
                  value={textileRollSummary ? String(textileRollSummary.remnants) : "—"}
                  hint={tt(locale, "සමාලෝචනය කරන්න", "Worth reviewing", "மறுபரிசீலனை செய்யத் தகுந்தது")}
                  tone={textileRollSummary && textileRollSummary.remnants > 0 ? "warning" : "default"}
                />
              </div>
            ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard
                label={showAcJobs && canSeeFinancials ? t("dash.today_revenue") : t("dash.today_sales")}
                value={formatLkr(combinedTodayRevenue)}
                hint={
                  showAcJobs && canSeeFinancials
                    ? t("dash.sales_jobs_hint").replace("{sales}", String(stats.saleCount)).replace("{jobs}", String(todayJobs.length))
                    : `${stats.saleCount} ${t("dash.sales_today")}`
                }
              />
              {canSeeFinancials ? (
                <MetricCard
                  label={t("dash.today_profit")}
                  value={formatLkr(combinedTodayProfit)}
                  hint={combinedTodayRevenue > 0 ? t("dash.kpi_margin").replace("{pct}", String(marginPct)) : "—"}
                  tone="positive"
                />
              ) : (
                // Non-financial roles (data_entry/cashier) don't get bank
                // balance either — canUseBankingModule uses the same
                // FINANCIAL_ROLES gate as canSeeFinancials. Low stock is a
                // real operational number every role can already see on
                // /stock, so it fills this slot instead.
                <MetricCard
                  label={t("dash.low_stock")}
                  value={String(stats.lowStockCount)}
                  hint={t("nav.stock")}
                  tone={stats.lowStockCount > 0 ? "warning" : "default"}
                />
              )}
              <MetricCard
                label={t("dash.kpi_payments_received")}
                value={formatLkr(stats.paymentsReceivedToday)}
                hint={
                  todayCashTotal > 0 || todayDigitalTotal > 0
                    ? `${tt(locale, "මුදල්", "Cash", "பணம்")} ${formatLkr(todayCashTotal)} · ${tt(locale, "බැංකු/කාඩ්", "Bank/Card", "வங்கி/அட்டை")} ${formatLkr(todayDigitalTotal)}`
                    : t("dash.kpi_payments_count").replace("{count}", String(stats.paymentsReceivedCount))
                }
              />
              {canSeeJobs ? (
                <MetricCard
                  label={t("dash.kpi_jobs_today")}
                  value={String(stats.todayJobsCount)}
                  hint={t("dash.kpi_jobs_breakdown").replace("{completed}", String(stats.todayJobsCompletedCount)).replace("{remaining}", String(stats.todayJobsRemainingCount))}
                  tone={stats.todayJobsUnassignedCount > 0 ? "warning" : "default"}
                />
              ) : canSeeFinancials ? (
                <MetricCard
                  label={tt(locale, "අයවිය යුතු (ණය)", "To Collect (Naya)", "வசூலிக்க (கடன்)")}
                  value={formatLkr(stats.creditOutstanding)}
                  hint={`${tt(locale, "සැපයුම්කරු ණය", "To Pay", "செலுத்த")}: ${formatLkr(stats.payableOutstanding)}`}
                  tone={stats.creditOutstanding > 0 ? "warning" : "positive"}
                />
              ) : (
                <MetricCard
                  label={t("dash.low_stock")}
                  value={String(stats.lowStockCount)}
                  hint={t("nav.stock")}
                  tone={stats.lowStockCount > 0 ? "warning" : "default"}
                />
              )}
            </div>
            )
          }
        />

        {/* Indian-style 1-Tap Owner Quick Action Bar */}
        {!textileNoTransactions && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Link
              href="/sales"
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-teal-700"
            >
              <span>+ {tt(locale, "නව බිල (POS)", "New Bill (POS)", "புதிய பில் (POS)")}</span>
            </Link>
            <Link
              href="/stock"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 shadow-sm transition hover:border-teal-300 hover:bg-teal-50/40"
            >
              <span>+ {tt(locale, "තොග ලබාගන්න", "Receive Stock", "சரக்கு பெறு")}</span>
              {stats.lowStockCount > 0 && (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-black text-amber-800">
                  {stats.lowStockCount}
                </span>
              )}
            </Link>
            <Link
              href="/customers"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 shadow-sm transition hover:border-amber-300 hover:bg-amber-50/40"
            >
              <span>+ {tt(locale, "ණය එකතු කරන්න", "Collect Naya", "கடன் வசூலி")}</span>
              {canSeeFinancials && stats.creditOutstanding > 0 && (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-black text-amber-900">
                  {formatLkr(stats.creditOutstanding)}
                </span>
              )}
            </Link>
            {canSeeFinancials && (
              <Link
                href="/expenses"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
              >
                <span>+ {tt(locale, "වියදමක් එක් කරන්න", "Add Expense", "செலவு சேர்")}</span>
              </Link>
            )}
            <Link
              href="/reports"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 shadow-sm transition hover:border-teal-300 hover:bg-teal-50/40"
            >
              <span>{tt(locale, "වාර්තා සහ අංශ", "Reports & Departments", "அறிக்கைகள்")}</span>
            </Link>
          </div>
        )}

        <OfflineSyncNotice />

        {/* Today's Operations — the main section. */}
        {canSeeJobs && (
          <Card className="mb-4">
            <SectionHeader
              title={t("dash.operations_title")}
              action={<Link href="/schedule" className={ghostLink}>{t("schedule.title")}</Link>}
            />
            <p className="-mt-2 mb-3 text-xs text-slate-500">{t("dash.operations_subtitle")}</p>
            <DataTable
              columns={operationsColumns}
              rows={stats.todayJobs}
              onRowClick={() => router.push("/jobs")}
              emptyState={<EmptyState title={t("dash.operations_empty_title")} description={t("dash.operations_empty_desc")} />}
            />
          </Card>
        )}

        {/* Poultry & Meat Quick List for Grocery / Farm Shops */}
        {org.sector === "grocery" && (() => {
          const poultryProducts = data.products
            .filter((p) => p.active && isGenuinePoultryProduct(p.name, p))
            .sort((a, b) => b.stockQty - a.stockQty || a.name.localeCompare(b.name));
          if (poultryProducts.length === 0) return null;
          const todayIso = new Date().toISOString().slice(0, 10);
          const todayDept = buildDepartmentRevenueReport(
            data.sales.filter((s) => s.date.startsWith(todayIso)),
            data.products,
          );
          const todayChickenRev =
            todayDept.departments.find((d) => d.meta.id === "chicken")?.revenue ?? 0;
          const todayGrindingRev =
            todayDept.departments.find((d) => d.meta.id === "grinding")?.revenue ?? 0;
          return (
            <Card className="mb-4 border-amber-200/80 bg-gradient-to-br from-amber-50/40 via-white to-white">
              <SectionHeader
                title={tt(
                  locale,
                  "🍗 කුකුල් මස් සහ මස් වර්ග (ඉක්මන් ලැයිස්තුව)",
                  "🍗 Poultry & Meat Quick List (Broiler, Drumsticks, Breast & Parts)",
                  "🍗 கோழி & இறைச்சி விரைவுப் பட்டியல்",
                )}
                action={
                  <div className="flex items-center gap-3">
                    <Link href="/reports" className={ghostLink}>
                      {tt(locale, "අංශ ආදායම →", "Chicken & Grinding Revenue →", "துறை வருமானம் →")}
                    </Link>
                    <Link href="/sales" className={primaryButton}>
                      {tt(locale, "POS විකිණුම්", "Open POS", "POS திற")}
                    </Link>
                  </div>
                }
              />
              {canSeeFinancials && (
                <div className="mb-3 flex flex-wrap gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-bold text-amber-950">
                    🍗 {tt(locale, "අද කුකුල් මස් ආදායම:", "Today Chicken Revenue:", "இன்றைய கோழி வருமானம்:")}{" "}
                    <span className="font-mono font-black">{formatLkr(todayChickenRev)}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 font-bold text-teal-950">
                    ⚙️ {tt(locale, "අද ඇඹරුම් ආදායම:", "Today Grinding Revenue:", "இன்றைய அரைவை வருமானம்:")}{" "}
                    <span className="font-mono font-black">{formatLkr(todayGrindingRev)}</span>
                  </span>
                </div>
              )}
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {poultryProducts.slice(0, 12).map((item) => {
                  const low = item.stockQty <= (item.reorderLevel ?? 5);
                  const unit = String(item.customFields.unit ?? "kg");
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm transition hover:border-amber-300"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">{item.name}</p>
                        <div className="mt-0.5 flex items-center gap-2 text-xs">
                          <span className="font-mono font-extrabold text-teal-700">
                            {formatLkr(item.sellPrice)}/{unit}
                          </span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                              item.stockQty <= 0
                                ? "bg-rose-50 text-rose-700"
                                : low
                                  ? "bg-amber-50 text-amber-800"
                                  : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {Math.round(item.stockQty * 100) / 100} {unit}
                          </span>
                        </div>
                      </div>
                      <Link
                        href={`/stock?q=${encodeURIComponent(item.name)}`}
                        className="shrink-0 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-bold text-slate-600 hover:border-teal-300 hover:text-teal-700"
                      >
                        {tt(locale, "තොග", "Stock", "சரக்கு")}
                      </Link>
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })()}

        {/* Needs Attention. */}
        <Card className="mb-4">
          <SectionHeader title={t("dash.attention_title")} />
          {alerts.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 py-3 text-sm text-slate-500">
              {t("dash.attention_all_clear")}
            </p>
          ) : (
            <div className="space-y-2">
              {alerts.map((a) => (
                <AttentionRow key={a.key} title={a.title} description={a.description} actionLabel={a.actionLabel} actionHref={a.actionHref} tone={a.tone} />
              ))}
            </div>
          )}
        </Card>

        {/* Financial Snapshot is omitted entirely for non-financial roles —
            without it, the chart alone should take the full row, not sit
            in a lopsided two-column grid with an empty second track. It is
            also replaced (not just hidden) for a textile org that has no
            genuine financial activity yet: real zero bank/receivable/VAT
            balances are not useful before any sale or collection exists. */}
        <div className={`grid gap-4 ${canSeeFinancials && (vat && incomeTax || textileNoTransactions) ? "lg:grid-cols-[1fr_1.3fr]" : ""}`}>
          {canSeeFinancials && textileNoTransactions ? (
            <Card className="flex flex-col justify-center gap-2">
              <SectionHeader title={t("dash.financial_title")} />
              <Link
                href="/settings/team"
                className="flex min-h-11 items-center justify-between rounded-lg border border-dashed border-slate-300 px-3 py-2.5 text-sm font-medium text-slate-600 transition hover:border-teal-300 hover:bg-teal-50/40 hover:text-slate-900"
              >
                <span>{tt(locale, "බැංකු සහ බදු තොරතුරු සකසන්න", "Set up banking and tax", "வங்கி மற்றும் வரி தகவலை அமைக்கவும்")}</span>
                <span aria-hidden="true">→</span>
              </Link>
              <p className="text-xs text-slate-400">
                {tt(
                  locale,
                  "පළමු අලෙවියෙන් සහ එකතු කිරීමෙන් පසු මෙම කොටස ස්වයංක්‍රීයව සක්‍රීය වේ.",
                  "This section activates automatically once the first sale and collection exist.",
                  "முதல் விற்பனை மற்றும் வசூலிப்பு நடந்தவுடன் இந்தப் பகுதி தானாகவே செயல்படும்.",
                )}
              </p>
            </Card>
          ) : null}
          {/* Financial Snapshot — compact, VAT/tax no longer dominant. */}
          {canSeeFinancials && vat && incomeTax && !textileNoTransactions && (
            <Card>
              <SectionHeader title={t("dash.financial_title")} />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{t("dash.bank_balance")}</p>
                  <p className="mt-1 font-mono text-lg font-bold text-slate-900">{formatLkr(stats.bankBalance)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{t("dash.receivables")}</p>
                  <p className="mt-1 font-mono text-lg font-bold text-slate-900">{formatLkr(stats.creditOutstanding)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{t("dash.supplier_pay")}</p>
                  <p className="mt-1 font-mono text-lg font-bold text-slate-900">{formatLkr(stats.payableOutstanding)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{t("dash.vat_due")}</p>
                  {vat.enabled ? (
                    <>
                      <p className="mt-1 font-mono text-lg font-bold text-slate-900">{formatLkr(vat.netPayable)}</p>
                      <p className="text-xs text-slate-400">{vat.bounds.label}</p>
                    </>
                  ) : (
                    <p className="mt-1 text-sm text-slate-400">{t("vat.enable_hint")}</p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowIncomeTax((v) => !v)}
                className="mt-4 flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-600 hover:bg-slate-50"
                aria-expanded={showIncomeTax}
              >
                {t("tax.income_meter")}
                <span aria-hidden="true">{showIncomeTax ? "▲" : "▼"}</span>
              </button>
              {showIncomeTax && (
                <div className="mt-2 rounded-lg bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">
                    {t("tax.income_meter")} · {incomeTax.ratePct}%
                  </p>
                  <p className="mt-1 font-mono text-xl font-bold text-slate-900">{formatLkr(incomeTax.estimatedTax)}</p>
                  <p className="mt-1 text-xs text-slate-400">{incomeTax.bounds.label}</p>
                  <p className="mt-2 text-xs text-slate-400">{t("tax.owner_only")}</p>
                </div>
              )}
            </Card>
          )}

          {/* Business Performance — one dual-series trend. */}
          <Card>
            <SectionHeader
              title={t("dash.performance_title")}
              action={
                <div className="flex gap-1 rounded-lg border border-slate-200 p-0.5">
                  {(["30d", "3m", "6m", "12m"] as TrendPeriod[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setTrendPeriod(p)}
                      className={`rounded-md px-2 py-1 text-xs font-semibold ${trendPeriod === p ? "bg-teal-600 text-white" : "text-slate-500 hover:bg-slate-100"}`}
                    >
                      {t(`dash.period_${p}`)}
                    </button>
                  ))}
                </div>
              }
            />
            {trendRevenueTotal === 0 ? (
              <EmptyState title={t("dash.performance_empty")} />
            ) : (
              <>
                <div className="flex h-36 items-end gap-1.5">
                  {trend.map((p) => (
                    <div key={p.key} className="flex flex-1 flex-col items-center justify-end gap-1">
                      <div className="flex w-full flex-1 items-end justify-center gap-0.5">
                        <div
                          title={`${t("dash.today_sales")}: ${formatLkr(p.revenue)}`}
                          className={canSeeFinancials ? "w-1/2 rounded-t bg-teal-500" : "w-full rounded-t bg-teal-500"}
                          style={{ height: `${Math.max(2, (p.revenue / trendMax) * 100)}%` }}
                        />
                        {/* Profit bar is financial data — never rendered for
                            a role canSeeFinancials excludes (see the P1
                            fix note below the stats row). */}
                        {canSeeFinancials && (
                          <div
                            title={`${t("dash.gross_profit")}: ${formatLkr(p.profit)}`}
                            className="w-1/2 rounded-t bg-emerald-300"
                            style={{ height: `${Math.max(2, (p.profit / trendMax) * 100)}%` }}
                          />
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400">{p.label}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex items-center gap-4 text-xs">
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-teal-500" />{t("dash.today_sales")}</span>
                  {canSeeFinancials && (
                    <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-emerald-300" />{t("dash.gross_profit")}</span>
                  )}
                </div>
                {/* Gross profit / margin are financial data — this whole
                    stat row was previously unconditional, showing them to
                    every role regardless of canSeeFinancials. Only the
                    revenue stat is safe to keep for non-financial roles. */}
                <div className={`mt-3 grid gap-2 border-t border-slate-100 pt-3 text-sm ${canSeeFinancials ? "grid-cols-3" : "grid-cols-1"}`}>
                  <div>
                    <p className="text-xs text-slate-500">{t("dash.today_sales")}</p>
                    <p className="font-mono font-semibold text-slate-900">{formatLkr(trendRevenueTotal)}</p>
                  </div>
                  {canSeeFinancials && (
                    <>
                      <div>
                        <p className="text-xs text-slate-500">{t("dash.gross_profit")}</p>
                        <p className="font-mono font-semibold text-slate-900">{formatLkr(trendProfitTotal)}</p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">{t("dash.avg_margin")}</p>
                        <p className="font-mono font-semibold text-slate-900">{trendAvgMargin}%</p>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </Card>
        </div>

        {/* Teams Today — gated on route access, not just canSeeJobs:
            data_entry has canSeeJobs=true (only cashier is excluded) but
            DATA_ENTRY_ROUTES doesn't include /teams, so the link would
            bounce that role straight back here via ShopRouteGuard. */}
        {canSeeJobs && canAccessShopRoute(orgRole, "/teams") && (
          <Card className="mt-4">
            <SectionHeader title={t("dash.teams_title")} action={<Link href="/teams" className={ghostLink}>{t("nav.field_teams")}</Link>} />
            <p className="-mt-2 mb-3 text-xs text-slate-500">{t("dash.teams_subtitle")}</p>
            {teamGroupList.length === 0 ? (
              <EmptyState title={t("dash.teams_empty")} />
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {teamGroupList.map((g) => {
                  const completed = g.jobs.filter((j) => j.status === "completed" || j.status === "installed").length;
                  const remaining = g.jobs.length - completed;
                  const nextJob = g.jobs.find((j) => j.status !== "completed" && j.status !== "installed");
                  return (
                    <div key={g.key} className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3">
                      {/* Part 9's "use initials or uploaded staff avatars,
                       * don't require profile photography" — this app has
                       * no staff photo field, so initials (from the real
                       * assignee name, "?" only for the unassigned bucket)
                       * are the honest choice, not a placeholder photo. */}
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          g.key === "unassigned" ? "bg-amber-100 text-amber-800" : "bg-teal-100 text-teal-800"
                        }`}
                      >
                        {g.key === "unassigned" ? "?" : initialsFor(g.name)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-sm font-semibold ${g.key === "unassigned" ? "text-amber-700" : "text-slate-900"}`}>{g.name}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{t("dash.team_jobs_count").replace("{count}", String(g.jobs.length))}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          {t("dash.team_completed_remaining").replace("{completed}", String(completed)).replace("{remaining}", String(remaining))}
                        </p>
                        {nextJob && <p className="mt-1 truncate text-xs text-teal-700">{t("dash.team_next").replace("{customer}", nextJob.customerName)}</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        )}

        {/* Low stock / receivables / payables — compact, hidden when empty.
            Grid column count matches how many of the three will actually
            render (a fixed 3-col grid with 1-2 real children leaves an
            awkward empty track — Tailwind needs the literal class names
            present for its scanner, so this is a ternary, not string
            interpolation). Nothing renders at all if none apply. */}
        {(() => {
          const bottomCardCount =
            (stats.lowStockItems.length > 0 ? 1 : 0) +
            (canSeeFinancials && stats.topDebtors.length > 0 ? 1 : 0) +
            (canSeeFinancials && stats.topPayables.length > 0 ? 1 : 0);
          if (bottomCardCount === 0) return null;
          const gridClass = bottomCardCount === 3 ? "lg:grid-cols-3" : bottomCardCount === 2 ? "lg:grid-cols-2" : "lg:grid-cols-1";
          return (
        <div className={`mt-4 grid gap-4 ${gridClass}`}>
          {stats.lowStockItems.length > 0 && (
            <Card>
              <SectionHeader title={t("dash.low_stock_alert")} action={<Link href="/stock" className={ghostLink}>{t("nav.stock")}</Link>} />
              <div className="space-y-1.5">
                {stats.lowStockItems.slice(0, 5).map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2">
                    <p className="min-w-0 truncate text-sm font-medium text-slate-900">{p.name}</p>
                    <span className="shrink-0 text-xs font-semibold text-amber-700">
                      {p.stockQty <= 0
                        ? t("dash.out_of_stock")
                        : `${p.stockQty} ${String(p.customFields.unit ?? "pcs")}${p.reorderLevel != null ? ` · ${t("dash.min_short")} ${p.reorderLevel}` : ""}`}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {canSeeFinancials && stats.topDebtors.length > 0 && (
            <Card>
              <SectionHeader title={t("dash.credit_customers")} action={<Link href="/customers" className={ghostLink}>{t("dash.manage_customers")}</Link>} />
              <div className="space-y-1.5">
                {stats.topDebtors.slice(0, 5).map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2">
                    <p className="min-w-0 truncate text-sm font-medium text-slate-900">{c.name}</p>
                    <span className="shrink-0 font-mono text-xs font-semibold text-teal-700">{formatLkr(c.creditBalance)}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {canSeeFinancials && stats.topPayables.length > 0 && (
            <Card>
              <SectionHeader title={t("dash.supplier_payables")} action={<Link href="/suppliers" className={ghostLink}>{t("dash.manage_suppliers")}</Link>} />
              <div className="space-y-1.5">
                {stats.topPayables.slice(0, 5).map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2">
                    <p className="min-w-0 truncate text-sm font-medium text-slate-900">{s.name}</p>
                    <span className="shrink-0 font-mono text-xs font-semibold text-rose-700">{formatLkr(s.payableBalance)}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
          );
        })()}

        {resetFooter}
        {resetDialog}

        <AcServiceDoneDialog
          job={serviceDoneJob}
          business={data.business}
          open={!!serviceDoneJob}
          onClose={() => setServiceDoneJob(null)}
          onConfirm={async (input) => {
            if (!serviceDoneJob) return { ok: false, error: t("common.save_failed") };
            return recordACServiceToCloud(serviceDoneJob.id, input);
          }}
        />
      </ProMain>
    </AppShell>
  );
}
