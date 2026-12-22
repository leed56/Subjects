"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { ProMain } from "@/components/ui/pro-shell";
import { PageHeader, MetricCard, StatusBadge } from "@/components/ui/primitives";
import { useAuth } from "@/components/auth-provider";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useOnlineStatus } from "@/lib/offline/connectivity";
import { notifyLocalPosChanged, POS_CHANGED, refreshLocalPosSnapshot } from "@/lib/offline/local-pos";
import {
  clearOfflineWorkspaceLicense,
  clearWorkspaceFromIdb,
  getConfiguredOfflineLicenseHours,
  loadValidOfflineWorkspaceLicense,
  setConfiguredOfflineLicenseHours,
  type OfflineWorkspaceLicense,
} from "@/lib/offline/workspace-db";
import { useAppStore } from "@/lib/store/use-app-store";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { formatLkr } from "@/lib/format";
import {
  clearSnapshot,
  listSales,
  retrySale,
  type PosSale,
} from "../../../../public/pos-offline-db.js";

const DURATION_OPTIONS = [
  { hours: 8, label: "8 hours" },
  { hours: 24, label: "24 hours (1 day)" },
  { hours: 48, label: "48 hours (2 days)" },
  { hours: 72, label: "72 hours (3 days)" },
  { hours: 168, label: "7 days (max)" },
];

export default function SyncRecoveryPage() {
  const isOnline = useOnlineStatus();
  const { user } = useAuth();
  const { locale } = useLocale();
  const { org, can, canSeeFinancials, refreshOrg } = useSubscription();
  const {
    data,
    cloudSyncing,
    cloudSyncError,
    offlinePendingSync,
    offlinePendingChangeCount,
    syncConflict,
    retryCloudSync,
  } = useAppStore();

  const [license, setLicense] = useState<OfflineWorkspaceLicense | null>(null);
  const [posSales, setPosSales] = useState<PosSale[]>([]);
  const [durationHours, setDurationHours] = useState(24);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadState = useCallback(async () => {
    if (!user?.id || !org.id) return;
    setDurationHours(getConfiguredOfflineLicenseHours(org.id));
    const [lic, sales] = await Promise.all([
      loadValidOfflineWorkspaceLicense(user.id).catch(() => null),
      listSales(org.id, user.id).catch(() => [] as PosSale[]),
    ]);
    setLicense(lic);
    setPosSales(sales);
  }, [org.id, user?.id]);

  useEffect(() => {
    void loadState();
    const onChanged = () => void loadState();
    window.addEventListener(POS_CHANGED, onChanged);
    return () => window.removeEventListener(POS_CHANGED, onChanged);
  }, [loadState]);

  const handleDurationChange = async (hours: number) => {
    if (!org.id) return;
    const saved = setConfiguredOfflineLicenseHours(org.id, hours);
    setDurationHours(saved);
    if (isOnline) {
      await refreshOrg();
      await loadState();
    }
    setFeedback(
      locale === "si"
        ? `නොබැඳි බලපත්‍ර කාලය පැය ${saved} ලෙස සුරකින ලදී.`
        : `Offline licence duration updated to ${saved} hours (always bounded by subscription expiry).`,
    );
  };

  const handleSyncNow = async () => {
    if (!isOnline) {
      setFeedback("Connect to the internet first to synchronize pending records.");
      return;
    }
    setRefreshing(true);
    setFeedback(null);
    try {
      retryCloudSync();
      await refreshOrg();
      if (user?.id && org.id && org.sector === "grocery" && can("offline")) {
        await refreshLocalPosSnapshot(user.id, org.id).catch(() => {});
      }
      notifyLocalPosChanged();
      await loadState();
      setFeedback("Synchronization triggered. Pending items will clear automatically.");
    } finally {
      setRefreshing(false);
    }
  };

  const handleRetryPosSale = async (id: string) => {
    await retrySale(id);
    notifyLocalPosChanged();
    await loadState();
  };

  const handleExportBackup = () => {
    if (!data) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      organization: { id: org.id, name: org.name, sector: org.sector },
      pendingOfflinePosSales: posSales,
      workspace: data,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lakbiz-offline-backup-${(org.name || "shop").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLockDevice = async () => {
    if (posSales.length > 0 || offlinePendingSync) {
      const ok = window.confirm(
        "There are unsynced offline records on this device. Locking clears the offline licence and cached catalogue (pending sales stay protected until synced). Continue?",
      );
      if (!ok) return;
    }
    await clearSnapshot().catch(() => {});
    await clearOfflineWorkspaceLicense().catch(() => {});
    if (org.id) await clearWorkspaceFromIdb(org.id).catch(() => {});
    await loadState();
    setFeedback("Offline cache & licence cleared on this device.");
  };

  const blockedSales = posSales.filter((s) => s.status === "blocked");
  const pendingSales = posSales.filter((s) => s.status === "pending");
  const needsAttention = Boolean(cloudSyncError || syncConflict || blockedSales.length > 0);

  return (
    <AppShell>
      <ProMain>
        <PageHeader
          title={locale === "si" ? "සමමුහුර්ත තත්ත්වය සහ ප්‍රතිසාධනය" : locale === "ta" ? "ஒத்திசைவு நிலை & மீட்பு" : "Sync Status & Offline Recovery"}
          description={`${org.name || "LakBiz"} · ${isOnline ? "Online" : "Offline"}`}
          actions={
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleSyncNow()}
                disabled={!isOnline || refreshing || cloudSyncing}
                className="inline-flex h-10 items-center rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {refreshing || cloudSyncing ? "Syncing…" : "Sync now"}
              </button>
              {canSeeFinancials && (
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="inline-flex h-10 items-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Export offline backup
                </button>
              )}
            </div>
          }
          metrics={
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard
                label="Connection"
                value={needsAttention ? "Needs attention" : !isOnline ? "Offline" : cloudSyncing ? "Syncing" : "Online"}
                tone={needsAttention ? "danger" : !isOnline ? "warning" : "positive"}
              />
              <MetricCard
                label="Offline POS Queue"
                value={String(posSales.length)}
                hint={blockedSales.length > 0 ? `${blockedSales.length} blocked` : `${pendingSales.length} pending`}
                tone={blockedSales.length > 0 ? "danger" : posSales.length > 0 ? "warning" : "default"}
              />
              <MetricCard
                label="Workspace Edits"
                value={String(offlinePendingSync ? Math.max(offlinePendingChangeCount, 1) : 0)}
                hint={syncConflict ? "Conflict detected" : offlinePendingSync ? "Waiting to sync" : "Up to date"}
                tone={syncConflict ? "danger" : offlinePendingSync ? "warning" : "positive"}
              />
              <MetricCard
                label="Cached Products"
                value={String(data?.products.length ?? 0)}
                hint={`${data?.sales.length ?? 0} bills · ${data?.acJobs.length ?? 0} jobs`}
              />
            </div>
          }
        />

        {feedback && (
          <p role="status" className="mb-4 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-900">
            {feedback}
          </p>
        )}

        {cloudSyncError && (
          <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
            <strong>Cloud sync error:</strong> {cloudSyncError}
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">Offline Licence & Security</h2>
              <StatusBadge tone={license ? "positive" : "warning"}>
                {license ? "Active offline licence" : can("offline") ? "Online activation needed" : "Pro plan required"}
              </StatusBadge>
            </div>
            <dl className="mt-4 space-y-2 text-sm text-slate-600">
              <div className="flex justify-between gap-3">
                <dt>Sector</dt>
                <dd className="font-semibold text-slate-900">{org.sector}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>Valid until</dt>
                <dd className="font-semibold text-slate-900">
                  {license ? new Date(license.expiresAt).toLocaleString("en-LK") : "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>Revocation rule</dt>
                <dd className="text-right text-xs text-slate-500">
                  Revoked immediately on reconnect; pending bills stay preserved for reconciliation.
                </dd>
              </div>
            </dl>

            {canSeeFinancials && can("offline") && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                  Offline licence duration (bounded by subscription expiry)
                </label>
                <select
                  value={durationHours}
                  onChange={(e) => void handleDurationChange(Number(e.target.value))}
                  className="mt-2 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                >
                  {DURATION_OPTIONS.map((opt) => (
                    <option key={opt.hours} value={opt.hours}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="mt-4 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => void handleLockDevice()}
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
              >
                Lock device & clear offline cache
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-bold text-slate-900">Pending & Blocked Offline Sales</h2>
            {posSales.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No pending offline POS sales on this device. All bills are synced.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100">
                {posSales.map((sale) => (
                  <li key={sale.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs font-bold text-slate-900">
                        OFF-{sale.id.replace(/^sale-/, "").slice(0, 8).toUpperCase()}
                      </p>
                      <p className="text-xs text-slate-500">
                        {new Date(sale.createdAt).toLocaleString("en-LK")} · {sale.payload.lines.length} items ·{" "}
                        {formatLkr(sale.payload.tenders?.[0]?.amount ?? 0)}
                      </p>
                      {sale.error && <p className="mt-1 text-xs font-semibold text-rose-600">{sale.error}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <StatusBadge tone={sale.status === "blocked" ? "danger" : "warning"}>
                        {sale.status}
                      </StatusBadge>
                      {sale.status === "blocked" && (
                        <button
                          type="button"
                          onClick={() => void handleRetryPosSale(sale.id)}
                          className="rounded-lg bg-teal-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-teal-700"
                        >
                          Retry
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </ProMain>
    </AppShell>
  );
}
