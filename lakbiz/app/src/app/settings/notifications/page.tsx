"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { SettingsNav } from "@/components/settings/settings-nav";
import { PageHeader } from "@/components/ui/primitives";
import { ProMain } from "@/components/ui/pro-shell";
import { ConfirmDialog } from "@/components/ui/overlay";
import { fetchShopNotificationHistory, mergeMessageHistory } from "@/lib/supabase/notification-log-client";
import { withBasePath } from "@/lib/base-path";
import { useLocale } from "@/lib/i18n/locale-provider";
import {
  defaultNotificationSettings,
  loadNotificationLog,
  loadNotificationSettings,
  saveNotificationSettings,
  type MessageChannel,
  type NotificationLogEntry,
  type NotificationSettings,
} from "@/lib/messaging";
import { formatSlPhoneDisplay, isValidSlMobile } from "@/lib/messaging";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useWriteAccess } from "@/lib/subscription/use-can-write";
import { useSmsApiConfigured, useWhatsAppApiConfigured } from "@/lib/messaging/use-sms-api-configured";
import { sectorAllowsApiWhatsApp } from "@/lib/messaging/wasender-sectors";
import { notificationStorageScope } from "@/lib/messaging/settings";
import { notificationSettingsForSector, supportsAcServiceMessaging } from "@/lib/messaging/sector-policy";
import {
  fetchOrgNotificationSettings,
  saveOrgNotificationSettings,
} from "@/lib/supabase/org-notification-settings";

export default function NotificationsSettingsPage() {
  const { t, locale } = useLocale();
  const { org, orgRole, can, ready } = useSubscription();
  const w = (en: string, si: string, ta: string) => (locale === "si" ? si : locale === "ta" ? ta : en);
  const scopeRef = useRef("");
  const writeAccess = useWriteAccess();
  const canWrite = writeAccess.canWrite && orgRole === "owner";
  const disabledHint =
    writeAccess.disabledHint ?? (orgRole !== "owner" ? "Shop owner access required" : null);
  const showAcControls = supportsAcServiceMessaging(org.sector) && can("ac_jobs");
  const storageScope = notificationStorageScope(org.id, org.sector);
  scopeRef.current = storageScope;
  const [settings, setSettings] = useState<NotificationSettings>(defaultNotificationSettings());
  const [customRemindDay, setCustomRemindDay] = useState("");
  const [log, setLog] = useState<NotificationLogEntry[]>([]);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  const [historyReady, setHistoryReady] = useState(false);
  const [showFailed, setShowFailed] = useState(false);
  const [confirmBatch, setConfirmBatch] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  // Owner/technician phone previously had a placeholder but zero
  // validation — anything typed persisted on blur, so a malformed number
  // silently broke SMS delivery with no indication why. Blocking (not
  // just warning) here: unlike VAT/BR/TIN, the LK mobile pattern isn't
  // uncertain, and reusing the app's own isValidSlMobile (already the
  // real send-eligibility check in message-composer.tsx) means this
  // can't reject a number the send path would have accepted anyway.
  const [ownerPhoneError, setOwnerPhoneError] = useState(false);
  const [technicianPhoneError, setTechnicianPhoneError] = useState(false);
  const [batchResult, setBatchResult] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const smsApiConfigured = useSmsApiConfigured();
  const apiEnabled = smsApiConfigured === true;
  const canApiSms = can("bulk_messaging");
  const smsInputsDisabled = mounted && smsApiConfigured !== true;
  // "Auto WhatsApp" (api_whatsapp) was added as a real channel everywhere
  // else -- message-composer.tsx's CHANNELS list, dispatchMessage -- but
  // this dropdown was never updated to offer it, so nobody could ever set
  // it as their default: every composer kept opening on manual "WhatsApp"
  // (a wa.me deep link) even for an org with the real API fully
  // configured and enabled, forcing an extra manual tab-click every time.
  const whatsappApiConfigured = useWhatsAppApiConfigured();
  const whatsappApiEnabled = whatsappApiConfigured === true;
  const canApiWhatsApp = can("bulk_messaging") && sectorAllowsApiWhatsApp(org.sector);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const local = notificationSettingsForSector(loadNotificationSettings(storageScope), org.sector);
    setSettings(local);
    setLog(loadNotificationLog(storageScope));
    setDirty(false);
    setCloudError(null);
    setSaved(false);
    setHistoryReady(false);
    setLoaded(!org.isAuthenticated);
    if (!org.id || !org.isAuthenticated) return;
    let cancelled = false;
    void fetchOrgNotificationSettings(org.id).then((cloud) => {
      if (cancelled) return;
      if (!cloud) {
        setCloudError(
          locale === "si"
            ? "වලාකුළු සැකසුම් පූරණය කළ නොහැක."
            : locale === "ta"
              ? "மேக அமைப்புகளை ஏற்ற முடியவில்லை."
              : "Cloud preferences unavailable. Reload before editing.",
        );
        return;
      }
      const effective = notificationSettingsForSector(cloud, org.sector);
      setSettings(effective);
      saveNotificationSettings(effective, storageScope);
      setLoaded(true);
    });
    if (orgRole === "owner" || orgRole === "manager") {
      void fetchShopNotificationHistory(org.id)
        .then((rows) => {
          if (cancelled || !rows) return;
          setLog(mergeMessageHistory(loadNotificationLog(storageScope), rows));
          setHistoryReady(true);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [ready, org.id, org.isAuthenticated, org.sector, orgRole, storageScope, reload, locale]);

  const persist = useCallback(
    (next: NotificationSettings) => {
      if (!canWrite || !loaded || saving) return;
      setSettings(notificationSettingsForSector(next, org.sector));
      setSaved(false);
      setDirty(true);
    },
    [canWrite, loaded, saving, org.sector],
  );

  const saveNow = async () => {
    if (!canWrite || !loaded || saving || !dirty) return;
    if (
      (settings.ownerPhone && !isValidSlMobile(settings.ownerPhone)) ||
      (settings.technicianPhone && !isValidSlMobile(settings.technicianPhone))
    ) {
      setOwnerPhoneError(!!settings.ownerPhone && !isValidSlMobile(settings.ownerPhone));
      setTechnicianPhoneError(!!settings.technicianPhone && !isValidSlMobile(settings.technicianPhone));
      return;
    }
    const scope = storageScope;
    setSaving(true);
    setCloudError(null);
    try {
      const effective = notificationSettingsForSector(settings, org.sector);
      if (org.id && org.isAuthenticated) {
        const error = await saveOrgNotificationSettings(org.id, effective);
        if (error) throw new Error(error);
      }
      if (scopeRef.current !== scope) return;
      saveNotificationSettings(effective, scope);
      setSettings(effective);
      setDirty(false);
      setSaved(true);
    } catch (error) {
      if (scopeRef.current === scope)
        setCloudError(error instanceof Error ? error.message : t("common.save_failed"));
    } finally {
      if (scopeRef.current === scope) setSaving(false);
    }
  };

  const runBatchNow = async () => {
    if (!canWrite || !showAcControls || !org.isAuthenticated || dirty || !loaded || saving || batchRunning)
      return;
    setConfirmBatch(false);
    setBatchRunning(true);
    setBatchResult(null);
    try {
      const res = await fetch(withBasePath("/api/cron/service-due-reminders"), {
        method: "POST",
      });
      const data = (await res.json()) as {
        sent?: number;
        failed?: number;
        skippedDuplicate?: number;
        skippedNoPhone?: number;
        jobsMatched?: number;
        orgsScanned?: number;
        errors?: string[];
        error?: string;
        skippedReason?: string;
      };
      if (!res.ok) {
        setBatchResult(data.error ?? data.skippedReason ?? "Failed");
        return;
      }
      const skipped = (data.skippedDuplicate ?? 0) + (data.skippedNoPhone ?? 0);
      const matched = data.jobsMatched ?? 0;
      let message = t("msg.send_service_due_result")
        .replace("{{sent}}", String(data.sent ?? 0))
        .replace("{{failed}}", String(data.failed ?? 0))
        .replace("{{skipped}}", String(skipped));

      message += ` · ${t("msg.send_service_due_matched").replace("{{matched}}", String(matched))}`;

      if (matched === 0 && (data.sent ?? 0) === 0) {
        const remindDays =
          settings.serviceDueRemindDays.length > 0
            ? settings.serviceDueRemindDays
                .map((day) =>
                  day === 0
                    ? t("msg.remind_day_of")
                    : t("msg.remind_days_before").replace("{{days}}", String(day)),
                )
                .join(", ")
            : "—";
        message += `. ${t("msg.send_service_due_none").replace("{{days}}", remindDays)}`;
      }

      if ((data.errors?.length ?? 0) > 0) {
        message += ` ${data.errors![0]}`;
      }

      setBatchResult(message);
      if (org.id) {
        const rows = await fetchShopNotificationHistory(org.id);
        if (rows && scopeRef.current === storageScope) {
          setLog(mergeMessageHistory(loadNotificationLog(storageScope), rows));
          setHistoryReady(true);
        }
      }
    } catch {
      setBatchResult("Network error");
    } finally {
      setBatchRunning(false);
    }
  };

  return (
    <AppShell>
      <ProMain>
        <PageHeader title={t("msg.settings_title")} description={t("msg.settings_subtitle")} />
        <SettingsNav />

        <div className="max-w-full">
          <section className="hv-panel mb-5">
            <div className="hv-head">
              <div>
                <h2>{w("Messaging status", "පණිවිඩ තත්ත්වය", "செய்தி நிலை")}</h2>
                <p>
                  {w(
                    "Review channels and saved preferences.",
                    "සැකසුම් පරීක්ෂා කරන්න.",
                    "அமைப்புகளைச் சரிபார்க்கவும்.",
                  )}
                </p>
              </div>
              <button
                className="hv-btn primary"
                disabled={!canWrite || !loaded || !dirty || saving}
                onClick={() => void saveNow()}
              >
                {saving ? t("common.saving") : t("common.save")}
              </button>
            </div>
            <div className="mt-3 hv-strip">
              <span>
                SMS{" "}
                <b>
                  {smsApiConfigured === null
                    ? w("Checking", "පරීක්ෂා කරයි", "சரிபார்க்கிறது")
                    : apiEnabled
                      ? w("Configured", "සකසා ඇත", "அமைக்கப்பட்டது")
                      : w("Manual / unavailable", "අතින් / නොමැත", "கைமுறை / இல்லை")}
                </b>
              </span>
              <span>
                WhatsApp{" "}
                <b>
                  {whatsappApiEnabled && canApiWhatsApp
                    ? w("API configured", "API සකසා ඇත", "API அமைக்கப்பட்டது")
                    : w("Manual", "අතින්", "கைமுறை")}
                </b>
              </span>
              {showAcControls && (
                <span>
                  {w("Auto reminders", "ස්වයංක්‍රීය මතක් කිරීම්", "தானியங்கி நினைவூட்டல்கள்")}{" "}
                  <b className={dirty || !loaded ? "hv-warn" : ""}>
                    {!loaded
                      ? w("Unverified", "තහවුරු කර නැත", "சரிபார்க்கப்படவில்லை")
                      : dirty
                        ? w("Unsaved", "සුරැකී නැත", "சேமிக்கவில்லை")
                        : !settings.autoSendServiceDueSms
                          ? w("Off", "අක්‍රීය", "முடக்கப்பட்டது")
                          : !apiEnabled || !canApiSms
                            ? w("Unavailable", "නොමැත", "கிடைக்கவில்லை")
                            : !settings.serviceDueRemindDays.length
                              ? w("No schedule", "කාලසටහනක් නැත", "அட்டவணை இல்லை")
                              : !(settings.notifyCustomerOnServiceDue || settings.notifyOwnerOnServiceDue || settings.notifyTechnicianOnServiceDue)
                                ? w("No recipients", "ලබන්නන් නැත", "பெறுநர்கள் இல்லை")
                                : w("Enabled", "සක්‍රීය", "இயக்கப்பட்டது")}
                  </b>
                </span>
              )}
              <span>
                {w("Preferences", "මනාප", "விருப்பங்கள்")}{" "}
                <b>
                  {dirty
                    ? w("Unsaved", "සුරැකී නැත", "சேமிக்கவில்லை")
                    : loaded
                      ? w("Loaded", "පූරණය කර ඇත", "ஏற்றப்பட்டது")
                      : "—"}
                </b>
              </span>
            </div>
          </section>

          {saving && (
            <div className="mb-4 rounded-lg bg-slate-100 px-4 py-3 text-sm text-slate-700">
              {t("common.saving")}
            </div>
          )}
          {saved && !saving && !dirty && (
            <div className="mb-4 rounded-lg bg-teal-50 px-4 py-3 text-sm text-teal-800">
              {t("msg.settings_saved")}
            </div>
          )}
          {cloudError && (
            <div role="alert" className="hv-note mb-4">
              {cloudError}{" "}
              {!loaded && (
                <button type="button" className="hv-btn ml-2" onClick={() => setReload((n) => n + 1)}>
                  {w("Retry", "නැවත උත්සාහ කරන්න", "மீண்டும் முயற்சி")}
                </button>
              )}
            </div>
          )}

          {!canWrite && (
            <p role="status" className="mb-4 text-sm font-semibold text-amber-800">
              {disabledHint}
            </p>
          )}
          <fieldset disabled={!canWrite || !loaded || saving} className="contents">
            <section className="hv-panel mb-5 msg-settings">
              <h2 className="font-semibold text-slate-900">{t("msg.prefs_title")}</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  {t("msg.default_channel")}
                  <select
                    value={settings.defaultChannel}
                    onChange={(e) =>
                      persist({
                        ...settings,
                        defaultChannel: e.target.value as MessageChannel,
                      })
                    }
                    className="hv-field mt-1 w-full"
                  >
                    <option value="whatsapp">{t("msg.whatsapp")}</option>
                    <option value="sms">{t("msg.sms")}</option>
                    {apiEnabled && canApiSms && <option value="api_sms">{t("msg.api_sms")}</option>}
                    {whatsappApiEnabled && canApiWhatsApp && (
                      <option value="api_whatsapp">{t("msg.api_whatsapp")}</option>
                    )}
                  </select>
                </label>

                <label className="block text-sm">
                  {t("msg.default_language")}
                  <select
                    value={settings.preferredLanguage}
                    onChange={(e) =>
                      persist({
                        ...settings,
                        preferredLanguage: e.target.value as "si" | "en",
                      })
                    }
                    className="hv-field mt-1 w-full"
                  >
                    <option value="si">සිංහල</option>
                    <option value="en">English</option>
                  </select>
                </label>

                {showAcControls && (
                  <label className="flex items-center gap-3 text-sm sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={settings.autoPromptOnJobStatus}
                      onChange={(e) =>
                        persist({
                          ...settings,
                          autoPromptOnJobStatus: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 accent-teal-700"
                    />
                    {t("msg.auto_prompt_jobs")}
                  </label>
                )}
              </div>
            </section>

            {showAcControls && (
              <section data-ui="ac-service-notification-settings" className="hv-panel msg-settings mb-5">
                <h2 className="font-semibold text-slate-900">{t("msg.auto_service_due_title")}</h2>
                <p className="mt-2 text-sm text-slate-600">{t("msg.auto_service_due_desc")}</p>
                <div className="mt-4 space-y-4">
                  <label className="flex items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      checked={settings.autoSendServiceDueSms}
                      onChange={(e) =>
                        persist({
                          ...settings,
                          autoSendServiceDueSms: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 accent-teal-700"
                      disabled={smsInputsDisabled}
                    />
                    {t("msg.auto_send_service_due")}
                  </label>

                  <div className="pt-2">
                    <p className="text-sm font-medium text-slate-800">{t("msg.remind_schedule")}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {[14, 7, 2, 0].map((day) => {
                        const active = settings.serviceDueRemindDays.includes(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() => {
                              const next = active
                                ? settings.serviceDueRemindDays.filter((d) => d !== day)
                                : [...settings.serviceDueRemindDays, day];
                              persist({
                                ...settings,
                                serviceDueRemindDays: [...new Set(next)].sort((a, b) => b - a),
                              });
                            }}
                            className={`rounded-full px-3 py-1.5 text-sm ${
                              active
                                ? "bg-teal-700 text-white"
                                : "border border-slate-200 bg-white text-slate-700"
                            }`}
                          >
                            {day === 0
                              ? t("msg.remind_day_of")
                              : t("msg.remind_days_before").replace("{{days}}", String(day))}
                          </button>
                        );
                      })}
                    </div>
                    <div className="mt-3 flex flex-wrap items-end gap-2">
                      <label className="block text-sm">
                        {t("msg.remind_custom_days")}
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={customRemindDay}
                          onChange={(e) => setCustomRemindDay(e.target.value)}
                          placeholder="2"
                          className="hv-field mt-1 block w-24"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const day = Number(customRemindDay);
                          if (!Number.isInteger(day) || day < 1 || day > 365) return;
                          if (settings.serviceDueRemindDays.includes(day)) return;
                          persist({
                            ...settings,
                            serviceDueRemindDays: [...settings.serviceDueRemindDays, day].sort(
                              (a, b) => b - a,
                            ),
                          });
                          setCustomRemindDay("");
                        }}
                        className="rounded-lg border px-3 py-2 text-sm hover:bg-slate-50"
                      >
                        {t("msg.remind_add_day")}
                      </button>
                    </div>
                    {/* Custom-added days (anything outside the 14/7/2/0 preset
                  chips above) had no chip of their own to toggle off with —
                  once added via "Add" there was no way to remove one short
                  of clearing the whole list. Rendering them here as their
                  own removable chips, right next to the raw list they used
                  to be dumped into unformatted ("Active reminders: 3, 0" —
                  settings.serviceDueRemindDays.join(", ") with no label),
                  fixes both: the value is now a real label, not a bare
                  array, and every entry has an actual remove control. */}
                    {settings.serviceDueRemindDays.some((d) => ![14, 7, 2, 0].includes(d)) && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-slate-500">
                          {t("msg.remind_custom_active")}:
                        </span>
                        {settings.serviceDueRemindDays
                          .filter((d) => ![14, 7, 2, 0].includes(d))
                          .map((day) => (
                            <button
                              key={day}
                              type="button"
                              onClick={() =>
                                persist({
                                  ...settings,
                                  serviceDueRemindDays: settings.serviceDueRemindDays.filter(
                                    (d) => d !== day,
                                  ),
                                })
                              }
                              title={t("msg.remind_remove_day")}
                              className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:border-teal-300 hover:bg-teal-100"
                            >
                              {t("msg.remind_days_before").replace("{{days}}", String(day))}
                              <span aria-hidden="true">×</span>
                            </button>
                          ))}
                      </div>
                    )}
                    {settings.serviceDueRemindDays.length > 0 && (
                      <p className="mt-2 text-xs text-slate-500">
                        {t("msg.remind_active")}:{" "}
                        {settings.serviceDueRemindDays
                          .map((day) =>
                            day === 0
                              ? t("msg.remind_day_of")
                              : t("msg.remind_days_before").replace("{{days}}", String(day)),
                          )
                          .join(", ")}
                      </p>
                    )}
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2 pt-2">
                    <label className="block text-sm">
                      {t("msg.default_service_interval")}
                      <select
                        value={settings.defaultServiceIntervalDays}
                        onChange={(e) =>
                          persist({
                            ...settings,
                            defaultServiceIntervalDays: Number(e.target.value),
                          })
                        }
                        className="hv-field mt-1 w-full"
                      >
                        <option value={90}>90 {t("jobs.days")}</option>
                        <option value={180}>180 {t("jobs.days")}</option>
                        <option value={365}>365 {t("jobs.days")}</option>
                      </select>
                    </label>
                  </div>

                  <label className="mt-2 flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={settings.autoSendOnServiceComplete}
                      onChange={(e) =>
                        persist({
                          ...settings,
                          autoSendOnServiceComplete: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 accent-teal-700"
                      disabled={smsInputsDisabled}
                    />
                    {t("msg.auto_send_on_service_complete")}
                  </label>

                  <div className="grid gap-4 sm:grid-cols-2 pt-2">
                    <label className="block text-sm">
                      {t("msg.owner_phone")}
                      <input
                        type="tel"
                        value={settings.ownerPhone}
                        onChange={(e) => {
                          if (ownerPhoneError) setOwnerPhoneError(false);
                          persist({ ...settings, ownerPhone: e.target.value });
                        }}
                        onBlur={(e) => {
                          const ownerPhone = e.target.value.trim();
                          if (ownerPhone !== "" && !isValidSlMobile(ownerPhone)) {
                            setOwnerPhoneError(true);
                            return;
                          }
                          setOwnerPhoneError(false);
                          persist({ ...settings, ownerPhone });
                        }}
                        aria-invalid={ownerPhoneError}
                        className={`mt-1 w-full rounded-lg border px-3 py-2 ${ownerPhoneError ? "border-rose-300 focus:border-rose-400" : ""}`}
                        placeholder="07XXXXXXXX"
                      />
                      {ownerPhoneError && (
                        <span className="mt-1 block text-xs font-semibold text-rose-600">
                          {t("msg.phone_format_hint")}
                        </span>
                      )}
                    </label>
                    <label className="block text-sm">
                      {t("msg.technician_phone")}
                      <input
                        type="tel"
                        value={settings.technicianPhone}
                        onChange={(e) => {
                          if (technicianPhoneError) setTechnicianPhoneError(false);
                          persist({ ...settings, technicianPhone: e.target.value });
                        }}
                        onBlur={(e) => {
                          const technicianPhone = e.target.value.trim();
                          if (technicianPhone !== "" && !isValidSlMobile(technicianPhone)) {
                            setTechnicianPhoneError(true);
                            return;
                          }
                          setTechnicianPhoneError(false);
                          persist({ ...settings, technicianPhone });
                        }}
                        aria-invalid={technicianPhoneError}
                        className={`mt-1 w-full rounded-lg border px-3 py-2 ${technicianPhoneError ? "border-rose-300 focus:border-rose-400" : ""}`}
                        placeholder="07XXXXXXXX"
                      />
                      {technicianPhoneError && (
                        <span className="mt-1 block text-xs font-semibold text-rose-600">
                          {t("msg.phone_format_hint")}
                        </span>
                      )}
                    </label>
                  </div>

                  <label className="mt-4 flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={settings.notifyCustomerOnServiceDue}
                      onChange={(e) =>
                        persist({
                          ...settings,
                          notifyCustomerOnServiceDue: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 accent-teal-700"
                    />
                    {t("msg.notify_customer_service_due")}
                  </label>

                  <label className="mt-2 flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={settings.notifyOwnerOnServiceDue}
                      onChange={(e) =>
                        persist({
                          ...settings,
                          notifyOwnerOnServiceDue: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 accent-teal-700"
                    />
                    {t("msg.notify_owner_service_due")}
                  </label>

                  <label className="mt-2 flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={settings.notifyTechnicianOnServiceDue}
                      onChange={(e) =>
                        persist({
                          ...settings,
                          notifyTechnicianOnServiceDue: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 accent-teal-700"
                    />
                    {t("msg.notify_technician_service_due")}
                  </label>

                  {apiEnabled && org.id && (
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setConfirmBatch(true)}
                        disabled={batchRunning || dirty || !loaded || saving}
                        className="rounded-lg bg-cyan-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                      >
                        {batchRunning ? t("msg.send_service_due_running") : t("msg.send_service_due_now")}
                      </button>
                      {batchResult && <span className="text-sm text-slate-600">{batchResult}</span>}
                    </div>
                  )}
                </div>
              </section>
            )}
            <div className="mb-5 flex items-center justify-end">
              <button
                type="button"
                className="hv-btn primary"
                disabled={!dirty || saving}
                onClick={() => void saveNow()}
              >
                {t("common.save")}
              </button>
            </div>
          </fieldset>
          <ConfirmDialog
            open={confirmBatch}
            onClose={() => setConfirmBatch(false)}
            onConfirm={() => void runBatchNow()}
            loading={batchRunning}
            title={w(
              "Send service reminders now?",
              "සේවා මතක් කිරීම් දැන් යවන්නද?",
              "சேவை நினைவூட்டல்களை இப்போது அனுப்பவா?",
            )}
            description={w(
              "Sends eligible SMS using the saved reminder schedule.",
              "සුරකින ලද සැලසුම අනුව SMS යවයි.",
              "சேமித்த அட்டவணையின்படி SMS அனுப்பும்.",
            )}
            confirmLabel={w("Send SMS", "SMS යවන්න", "SMS அனுப்பு")}
            cancelLabel={t("common.cancel")}
          />

          <section className="hv-panel mb-5 msg-settings">
            <h2 className="font-semibold text-slate-900">{t("msg.api_title")}</h2>
            <p className="mt-2 text-sm text-slate-600">
              {showAcControls
                ? t("msg.api_desc")
                : locale === "si"
                  ? "LakBiz හරහා ගනුදෙනුකරුවන්ට බිල්පත් සහ ගෙවීම් පණිවිඩ SMS මඟින් යවන්න."
                  : locale === "ta"
                    ? "LakBiz மூலம் வாடிக்கையாளர்களுக்கு பில்கள் மற்றும் கட்டணச் செய்திகளை SMS வழியாக அனுப்புங்கள்."
                    : "Send billing and payment messages to customers by SMS from LakBiz."}
            </p>
            <p
              className={`mt-3 text-sm ${
                !mounted || smsApiConfigured === null
                  ? "text-slate-500"
                  : apiEnabled
                    ? "text-emerald-700"
                    : "text-amber-700"
              }`}
            >
              {!mounted || smsApiConfigured === null
                ? t("msg.api_checking")
                : apiEnabled
                  ? locale === "si"
                    ? "SMS API සකසා ඇත. පණිවිඩ බෙදාහැරීම තහවුරු කර නැත."
                    : locale === "ta"
                      ? "SMS API அமைக்கப்பட்டுள்ளது. செய்தி விநியோகம் உறுதிப்படுத்தப்படவில்லை."
                      : "SMS API configured. Delivery has not been verified."
                  : t("msg.api_inactive")}
            </p>
            {apiEnabled && (
              <a
                href="https://app.text.lk/senderid"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-block text-sm font-medium text-teal-700 hover:underline"
              >
                Text.lk Sender ID →
              </a>
            )}
          </section>

          <section className="hv-panel">
            <div className="hv-head">
              <div>
                <h2>{t("msg.log_title")}</h2>
                <small>
                  {org.isAuthenticated
                    ? historyReady
                      ? w("Cloud and device history", "වලාකුළු සහ උපාංග ඉතිහාසය", "மேகம் மற்றும் சாதன வரலாறு")
                      : w(
                          "Cloud history unavailable; device history only",
                          "උපාංග ඉතිහාසය පෙන්වයි",
                          "சாதன வரலாறு காட்டப்படுகிறது",
                        )
                    : w("Device history", "උපාංග ඉතිහාසය", "சாதன வரலாறு")}
                </small>
              </div>
              <button
                className="hv-btn"
                type="button"
                aria-pressed={showFailed}
                onClick={() => setShowFailed((v) => !v)}
              >
                {w("Failed only", "අසාර්ථක පමණි", "தோல்விகள் மட்டும்")}
              </button>
            </div>
            <p className="mt-3 text-sm text-slate-700">
              {w("Recent provider accepts", "මෑතදී පිළිගත්", "சமீபத்திய ஏற்றல்கள்")} ·{" "}
              {log.filter((x) => x.delivery === "api_sent").length} &nbsp; {w("Failed", "අසාර්ථක", "தோல்வி")}{" "}
              · {log.filter((x) => x.delivery === "api_failed").length}
            </p>
            {!log.some((entry) => !showFailed || entry.delivery === "api_failed") ? (
              <p className="mt-3 text-sm text-slate-500">
                {showAcControls
                  ? t("msg.log_empty")
                  : locale === "si"
                    ? "තවම පණිවිඩ නැත. ගනුදෙනුකරුවන් හෝ බිල්පත් වෙතින් පණිවිඩ යවන්න."
                    : locale === "ta"
                      ? "இன்னும் செய்திகள் இல்லை. வாடிக்கையாளர்கள் அல்லது பில்களிலிருந்து செய்திகளை அனுப்புங்கள்."
                      : "No messages yet. Send from Customers or Bills."}
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {log
                  .filter((entry) => !showFailed || entry.delivery === "api_failed")
                  .slice(0, 15)
                  .map((entry) => (
                    <li
                      key={entry.id}
                      className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-slate-800">{entry.recipientName}</span>
                        <span
                          className={`rounded-full px-2 py-1 text-xs font-semibold ${entry.delivery === "api_failed" ? "bg-rose-50 text-rose-700" : entry.delivery === "api_sent" ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}
                        >
                          {entry.channel.replace("api_", "").toUpperCase()} ·{" "}
                          {entry.delivery === "api_sent"
                            ? w("Accepted", "පිළිගත්", "ஏற்கப்பட்டது")
                            : entry.delivery === "api_failed"
                              ? w("Failed", "අසාර්ථක", "தோல்வி")
                              : w("Opened", "විවෘත කළ", "திறக்கப்பட்டது")}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {formatSlPhoneDisplay(entry.recipientPhone)} ·{" "}
                        {new Date(entry.sentAt).toLocaleString("en-LK")}
                      </p>
                      <p className="mt-1 line-clamp-2 text-xs text-slate-600">{entry.messageBody}</p>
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
