"use client";

import Link from "next/link";
import { AppShell } from "@/components/shell/app-shell";
import { SettingsNav } from "@/components/settings/settings-nav";
import {
  ProBadge,
  ProButton,
  ProCard,
  ProMain,
  ProPageHeader,
  ProStatCard,
} from "@/components/ui/pro-shell";
import { useLocale } from "@/lib/i18n/locale-provider";
import { PLANS, formatLkrPrice, getPlan, planPrice, relevantAddons } from "@/lib/subscription/plans";
import { useSubscription } from "@/lib/subscription/subscription-provider";

function formatPlanDate(value: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return parts ? `${parts[3]}/${parts[2]}/${parts[1]}` : value;
}

export default function PlansPage() {
  const { locale, t } = useLocale();
  const { subscription, org, daysLeftInTrial, isReadOnly } = useSubscription();
  const currentPlan = getPlan(subscription.planId);
  const addons = relevantAddons(org.sector, subscription.planId);
  const statusTone =
    subscription.status === "active"
      ? "emerald"
      : subscription.status === "trialing"
        ? "teal"
        : isReadOnly
          ? "amber"
          : "slate";
  const periodEnd = subscription.currentPeriodEnd ?? subscription.trialEndsAt;
  const showTrialEnd = Boolean(subscription.trialEndsAt) &&
    (!subscription.currentPeriodEnd || subscription.currentPeriodEnd === subscription.trialEndsAt);
  const planName = locale === "si" ? currentPlan.nameSi : locale === "ta" ? currentPlan.nameTa : currentPlan.nameEn;
  const billingLabel =
    subscription.billingCycle === "annual" ? t("sub.annual") : t("sub.monthly");
  const currentPrice = planPrice(currentPlan, subscription.billingCycle);

  return (
    <AppShell>
      <ProMain>
        <ProPageHeader
          eyebrow={t("sub.plans_eyebrow")}
          title={t("sub.plans_page_title")}
          description={t("sub.plans_page_desc")}
          actions={
            <ProButton href="/dashboard" variant="secondary">
              {locale === "si" ? "ප්‍රධාන පුවරුව" : locale === "ta" ? "முகப்புப் பலகை" : "Dashboard"}
            </ProButton>
          }
        />
        <SettingsNav />
        {isReadOnly && (
          <div role="status" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-900">
            {locale === "si" ? "ගිණුම කියවීමට පමණි. වෙනස්කම් කිරීමට LakBiz සහාය අමතන්න." : locale === "ta" ? "கணக்கு பார்வைக்கு மட்டும் உள்ளது. மாற்றங்களுக்கு LakBiz ஆதரவைத் தொடர்புகொள்ளவும்." : "This account is view-only. Contact LakBiz support to restore access."}
          </div>
        )}

        {/* Real content here — a plan name, a shop name like "LakBiz
            Pharmacy Demo" — is longer than the numeric/short-label values
            other ProStatCard grids in this app usually carry. Jumping
            straight from 2 to 5 columns left each card ~180px wide at the
            xl breakpoint; a 3-column step in between gives long values
            room to wrap across a couple of lines before 5-up. */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
          <ProStatCard
            label={t("sub.plans_stat_plan")}
            value={planName}
            hint={t("sub.plans_assigned_hint")}
            icon="◈"
            tone="teal"
          />
          <ProStatCard
            label={t("sub.plans_stat_status")}
            value={t(`sub.status_${subscription.status}`)}
            hint={
              daysLeftInTrial != null
                ? t("sub.trial_days_left").replace("{days}", String(daysLeftInTrial))
                : t("sub.plans_managed_account")
            }
            icon="✓"
            tone={statusTone}
          />
          <ProStatCard
            label={t("sub.plans_stat_billing")}
            value={billingLabel}
            hint={
              subscription.billingCycle === "annual"
                ? t("sub.annual_save")
                : t("sub.plans_reference_price")
            }
            icon="▣"
            tone="slate"
          />
          <ProStatCard
            label={t("sub.plans_stat_business")}
            value={org.name}
            hint={org.isAuthenticated ? t("sub.db_connected") : t("sub.login_demo")}
            icon="⌂"
            tone="blue"
          />
          <ProStatCard
            label={t("sub.plans_stat_period")}
            value={
              periodEnd
                ? formatPlanDate(periodEnd)
                : t("sub.plans_manual_period")
            }
            hint={showTrialEnd ? (locale === "si" ? "අත්හදා බැලීම අවසන් වන දිනය" : locale === "ta" ? "சோதனைக் கால முடிவு" : "Trial end") : t("sub.plans_updated_by")}
            icon="◷"
            tone="amber"
          />
        </section>

        <section className="mt-6 grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <ProCard
            title={t("sub.plans_managed_title")}
            eyebrow={t("sub.plans_managed_eyebrow")}
            action={<ProBadge tone="teal">{t("sub.plans_managed_badge")}</ProBadge>}
          >
            <div className="space-y-4 text-sm font-semibold leading-6 text-slate-600">
              <p>{t("sub.plans_managed_p1")}</p>
              <p>{t("sub.plans_managed_p2")}</p>
              <p>{t("sub.plans_managed_p3")}</p>
            </div>
            <div className="mt-5 rounded-2xl border border-teal-100 bg-teal-50 p-4 text-sm font-bold text-teal-900">
              {t("sub.plans_managed_note")}
            </div>
          </ProCard>

          <ProCard title={t("sub.plans_current_eyebrow")} eyebrow={t("sub.current_plan")}>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                {planName}
              </p>
              <p className="mt-2 text-3xl font-bold text-slate-950">
                {formatLkrPrice(currentPrice)}
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-500">
                {subscription.billingCycle === "annual"
                  ? t("sub.plans_reference_annual")
                  : t("sub.plans_reference_price")}
              </p>
              {subscription.billingCycle === "annual" && (
                <p className="mt-1 text-xs font-semibold text-teal-700">
                  {t("sub.annual_save")}
                </p>
              )}
            </div>
            <div className="mt-4 grid gap-2 text-sm font-semibold text-slate-600">
              <p>
                {t("sub.users")}: {currentPlan.maxUsers}
              </p>
              <p>
                {t("sub.branches")}: {currentPlan.maxBranches}
              </p>
              <p>
                {t("sub.products_cap")}:{" "}
                {currentPlan.maxProducts == null ? t("sub.unlimited_products") : currentPlan.maxProducts}
              </p>
            </div>
          </ProCard>
        </section>

        <section className="mt-6">
          <ProCard title={t("sub.choose_plan")} eyebrow={t("sub.plans_packages_eyebrow")}>
            <div className="grid gap-4 md:grid-cols-3">
              {PLANS.map((plan) => {
                const name = locale === "si" ? plan.nameSi : locale === "ta" ? plan.nameTa : plan.nameEn;
                const monthly = plan.priceMonthlyLkr;
                const annual = plan.priceAnnualLkr;
                return (
                  <div
                    key={plan.id}
                    className={`rounded-[1.25rem] border p-4 ${
                      plan.id === subscription.planId
                        ? "border-teal-300 bg-teal-50 ring-2 ring-teal-500 ring-offset-2"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-lg font-bold text-slate-950">{name}</p>
                      {plan.id === subscription.planId && (
                        <ProBadge tone="teal">
                          <span className="mr-1 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-teal-600 text-[8px] text-white">✓</span>
                          {t("sub.plans_current_badge")}
                        </ProBadge>
                      )}
                    </div>
                    <p className="mt-2 font-mono text-xl font-bold text-teal-700">
                      {formatLkrPrice(monthly)}
                      <span className="text-sm font-semibold text-slate-500">
                        /{t("sub.month")}
                      </span>
                    </p>
                    <p className="mt-1 font-mono text-sm font-bold text-slate-600">
                      {formatLkrPrice(annual)}/{t("sub.annual")}{" "}
                      <span className="text-xs font-semibold text-teal-700">
                        ({t("sub.annual_save")})
                      </span>
                    </p>
                    <p className="mt-2 text-xs font-semibold text-slate-500">
                      {t("sub.plans_plan_changes")}
                    </p>
                  </div>
                );
              })}
            </div>
          </ProCard>
        </section>

        {addons.length > 0 && (
          <section className="mt-6">
            <ProCard title={t("sub.addons")} eyebrow={t("sub.plans_addons_eyebrow")}>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {addons.map((addon) => (
                  <div
                    key={addon.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 text-sm"
                  >
                    <p className="font-bold text-slate-950">
                      {locale === "si" ? addon.nameSi : locale === "ta" ? addon.id === "extra_user" ? "கூடுதல் பயனர்" : addon.id === "extra_branch" ? "கூடுதல் கிளை" : addon.nameEn : addon.nameEn}
                    </p>
                    <p className="mt-1 font-mono font-bold text-teal-700">
                      {formatLkrPrice(addon.priceMonthlyLkr)}/{t("sub.month")}
                    </p>
                    <p className="mt-2 text-xs font-semibold text-slate-500">
                      {t("sub.plans_contact_activate")}
                    </p>
                    {/* "Contact LakBiz to activate" had no actual contact
                        mechanism anywhere on the page — per your decision,
                        a direct mailto link, reusing the same support
                        address the marketing site already uses everywhere
                        (hello@lakbiz.app), not a new one invented here. */}
                    <a
                      href={`mailto:hello@lakbiz.app?subject=${encodeURIComponent(
                        `Activate ${locale === "si" ? addon.nameSi : addon.nameEn} — ${org.name}`,
                      )}`}
                      className="mt-3 inline-flex min-h-9 items-center justify-center rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-bold text-teal-800 hover:bg-teal-100"
                    >
                      {t("sub.plans_contact_support")}
                    </a>
                  </div>
                ))}
              </div>
            </ProCard>
          </section>
        )}

        <p className="mt-6 text-center text-sm font-semibold text-slate-500">
          <Link href="/dashboard" className="text-teal-700 underline">
            {t("sub.plans_back")}
          </Link>
        </p>
      </ProMain>
    </AppShell>
  );
}
