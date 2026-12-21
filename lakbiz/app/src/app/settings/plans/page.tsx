"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { resolveSubscriptionStatus } from "@/lib/subscription/can";
import { AppShell } from "@/components/shell/app-shell";
import { SettingsNav } from "@/components/settings/settings-nav";
import { ProBadge, ProButton, ProCard, ProMain, ProPageHeader } from "@/components/ui/pro-shell";
import { useLocale } from "@/lib/i18n/locale-provider";
import { PLANS, formatLkrPrice, getPlan, planPrice, relevantAddons } from "@/lib/subscription/plans";
import { useSubscription } from "@/lib/subscription/subscription-provider";

function formatPlanDate(value: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return parts ? `${parts[3]}/${parts[2]}/${parts[1]}` : value;
}

export default function PlansPage() {
  const { locale, t } = useLocale();
  const { subscription, org, daysLeftInTrial, isReadOnly, canManageTeam, ready } = useSubscription();
  const w = (en: string, si: string, ta: string) => (locale === "si" ? si : locale === "ta" ? ta : en);
  const [usage, setUsage] = useState<{ orgId: string | null; count: number } | null>(null);
  useEffect(() => {
    if (!ready || !org.id || !org.isAuthenticated || !canManageTeam) return;
    let alive = true;
    void fetch(withBasePath("/api/settings/team"), { credentials: "same-origin" })
      .then((r) => r.json())
      .then((r: { ok?: boolean; members?: unknown[] }) => {
        if (alive && r.ok && Array.isArray(r.members)) setUsage({ orgId: org.id, count: r.members.length });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [org.id, org.isAuthenticated, canManageTeam, ready]);
  const memberCount = usage?.orgId === org.id && usage ? usage.count : null;
  const currentPlan = getPlan(subscription.planId);
  const addons = relevantAddons(org.sector, subscription.planId);
  const status = resolveSubscriptionStatus(subscription);
  const userLimit = currentPlan.maxUsers + subscription.addons.filter((a) => a === "extra_user").length;
  const branchLimit =
    currentPlan.maxBranches + subscription.addons.filter((a) => a === "extra_branch").length;
  const statusTone =
    status === "active" ? "emerald" : status === "trialing" ? "teal" : isReadOnly ? "amber" : "slate";
  const showTrialEnd = status === "trialing";
  const periodEnd = showTrialEnd ? subscription.trialEndsAt : subscription.currentPeriodEnd;
  const planName =
    locale === "si" ? currentPlan.nameSi : locale === "ta" ? currentPlan.nameTa : currentPlan.nameEn;
  const billingLabel = subscription.billingCycle === "annual" ? t("sub.annual") : t("sub.monthly");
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
          <div
            role="status"
            className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-900"
          >
            {locale === "si"
              ? "ගිණුම කියවීමට පමණි. වෙනස්කම් කිරීමට LakBiz සහාය අමතන්න."
              : locale === "ta"
                ? "கணக்கு பார்வைக்கு மட்டும் உள்ளது. மாற்றங்களுக்கு LakBiz ஆதரவைத் தொடர்புகொள்ளவும்."
                : "This account is view-only. Contact LakBiz support to restore access."}
          </div>
        )}

        <section className="hv-panel">
          <div className="hv-head items-center">
            <div>
              <small>
                {org.name} · {t("sub.plans_managed_badge")}
              </small>
              <h2 className="mt-1">
                {planName} <ProBadge tone={statusTone}>{t(`sub.status_${status}`)}</ProBadge>
              </h2>
              <p className="mt-1">
                {billingLabel} ·{" "}
                {subscription.billingCycle === "annual"
                  ? t("sub.annual_save")
                  : t("sub.plans_reference_price")}{" "}
              </p>
            </div>
            <div className="text-left sm:text-right">
              <small>{t(subscription.billingCycle === "annual" ? "sub.plans_reference_annual" : "sub.plans_reference_price")}</small>
              <strong className="block text-3xl tracking-tight text-slate-950">
                {formatLkrPrice(currentPrice)}
              </strong>
            </div>
          </div>
          <div className="mt-5 hv-strip">
            <span>
              {showTrialEnd
                ? w("Trial ends", "අත්හදා බැලීම අවසන්", "சோதனை முடிவு")
                : w("Period ends", "කාලය අවසන්", "காலம் முடிவு")}{" "}
              <b>
                {periodEnd
                  ? formatPlanDate(periodEnd)
                  : w("Not specified", "සඳහන් කර නැත", "குறிப்பிடப்படவில்லை")}
              </b>
            </span>
            <span>
              {w("Members / allowance", "සාමාජිකයන් / සීමාව", "உறுப்பினர்கள் / வரம்பு")}{" "}
              <b>
                {memberCount == null ? "—" : memberCount} / {userLimit}
              </b>
            </span>
            <span>
              {w("Branch allowance", "ශාඛා සීමාව", "கிளை வரம்பு")} <b>{branchLimit}</b>
            </span>
            <span>
              {t("sub.products_cap")}{" "}
              <b>
                {currentPlan.maxProducts == null
                  ? w("Unlimited", "අසීමිත", "வரம்பற்ற")
                  : currentPlan.maxProducts}
              </b>
            </span>
          </div>
          {showTrialEnd && daysLeftInTrial != null && (
            <p className="mt-3 text-sm text-slate-600">
              {t("sub.trial_days_left").replace("{days}", String(daysLeftInTrial))}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <div>
              <p className="text-sm text-slate-700">{t("sub.plans_managed_p3")}</p>
              <small>{t("sub.plans_managed_p2")}</small>
            </div>
            <a
              className="hv-btn"
              href={`mailto:hello@lakbiz.app?subject=${encodeURIComponent("LakBiz plan — " + org.name)}`}
            >
              {t("sub.plans_contact_support")}
            </a>
          </div>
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
                    className={`rounded-xl border p-4 ${
                      plan.id === subscription.planId
                        ? "border-teal-600 bg-teal-50"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-lg font-bold text-slate-950">{name}</p>
                      {plan.id === subscription.planId && (
                        <ProBadge tone="teal">
                          <span className="mr-1 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-teal-600 text-[8px] text-white">
                            ✓
                          </span>
                          {t("sub.plans_current_badge")}
                        </ProBadge>
                      )}
                    </div>
                    <p className="mt-2 text-xl font-bold tabular-nums text-teal-700">
                      {formatLkrPrice(monthly)}
                      <span className="text-sm font-semibold text-slate-500">/{t("sub.month")}</span>
                    </p>
                    <p className="mt-1 text-sm font-semibold tabular-nums text-slate-600">
                      {formatLkrPrice(annual)}/{t("sub.annual")}{" "}
                      <span className="text-xs font-semibold text-teal-700">({t("sub.annual_save")})</span>
                    </p>
                    <div className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-sm text-slate-700">
                      <p>
                        {plan.maxUsers} {t("sub.users")}
                      </p>
                      <p>
                        {plan.maxBranches} {t("sub.branches")}
                      </p>
                      <p>
                        {plan.maxProducts == null
                          ? t("sub.unlimited_products")
                          : `${plan.maxProducts} ${t("sub.products_cap")}`}
                      </p>
                    </div>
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
                  <div key={addon.id} className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
                    <p className="font-bold text-slate-950">
                      {locale === "si"
                        ? addon.nameSi
                        : locale === "ta"
                          ? addon.id === "extra_user"
                            ? "கூடுதல் பயனர்"
                            : addon.id === "extra_branch"
                              ? "கூடுதல் கிளை"
                              : addon.nameEn
                          : addon.nameEn}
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
