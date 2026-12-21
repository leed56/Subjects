"use client";

import Link from "next/link";
import NextImage from "next/image";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAuth } from "@/components/auth-provider";
import { AppShell } from "@/components/shell/app-shell";
import { SettingsNav } from "@/components/settings/settings-nav";
import { ProBadge, ProButton, ProCard, ProMain, ProPageHeader } from "@/components/ui/pro-shell";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useOnlineStatus } from "@/lib/offline/connectivity";
import { useWriteAccess } from "@/lib/subscription/use-can-write";
import { formatRelativeTime } from "@/lib/format";
import type { BusinessInfo } from "@/lib/invoice";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { fetchOrgShopSettings, getOrCreateOrgForUser } from "@/lib/supabase/org-settings";
import { useAppStore } from "@/lib/store/use-app-store";
import { appStorageScope } from "@/lib/store/storage";
import { loadShopSettings, saveShopSettings } from "@/lib/store/shop-settings";

const SAVED_AT_KEY = "lakbiz-shop-settings-saved-at-v2";

type Msg = { ok: boolean; text: string };
type BtnState = "idle" | "saving" | "saved";
type PendingSettings = { payload: BusinessInfo; baseline: string | null; timestamp: number };

function fingerprint(business: BusinessInfo): string {
  return JSON.stringify([
    business.name,
    business.nameSi ?? "",
    business.phone ?? "",
    business.email ?? "",
    business.address ?? "",
    business.tin ?? "",
    business.brNumber ?? "",
    business.invoiceFooter ?? "",
    business.logoDataUrl ?? "",
    Boolean(business.vatRegistered),
    business.vatNumber ?? "",
    business.quarterStartMonth ?? 4,
    business.companyIncomeTaxRate ?? 30,
  ]);
}

// Loose, advisory-only checks — Sri Lankan VAT/BR/TIN formats have real
// edge cases this isn't an authoritative source on, so these only ever
// produce a warning, never block a save. Better to let a genuinely valid
// number through than to reject one because this pattern is slightly off.
function looksLikeVatNumber(value: string): boolean {
  return /^\d{6,12}-?\d{3,4}$/.test(value.trim());
}
function looksLikeBrNumber(value: string): boolean {
  return /^[A-Za-z]{1,4}\s?\d{3,8}$/.test(value.trim());
}
function looksLikeTin(value: string): boolean {
  return /^\d{6,12}$/.test(value.trim());
}

function readForm(form: HTMLFormElement, logoDataUrl?: string): BusinessInfo {
  const fd = new FormData(form);
  const preset = String(fd.get("companyIncomeTaxRatePreset") ?? "30");
  const customRaw = Number(fd.get("companyIncomeTaxRateCustom"));
  const companyIncomeTaxRate = preset === "custom" ? customRaw : Number(preset);

  return {
    name: String(fd.get("name") ?? "").trim() || "My Shop",
    nameSi: String(fd.get("nameSi") ?? "").trim() || undefined,
    phone: String(fd.get("phone") ?? "").trim() || undefined,
    email: String(fd.get("email") ?? "").trim() || undefined,
    address: String(fd.get("address") ?? "").trim() || undefined,
    tin: String(fd.get("tin") ?? "").trim() || undefined,
    brNumber: String(fd.get("brNumber") ?? "").trim() || undefined,
    invoiceFooter: String(fd.get("invoiceFooter") ?? "").trim() || undefined,
    logoDataUrl: logoDataUrl || undefined,
    vatRegistered: fd.get("vatRegistered") === "on",
    vatNumber: String(fd.get("vatNumber") ?? "").trim() || undefined,
    quarterStartMonth: Number(fd.get("quarterStartMonth")) || 4,
    companyIncomeTaxRate,
  };
}

function incomeTaxPresetValue(rate: number | undefined): string {
  const normalized = rate ?? 30;
  if (normalized === 30 || normalized === 15 || normalized === 45) {
    return String(normalized);
  }
  return "custom";
}

function fillForm(form: HTMLFormElement, s: Partial<BusinessInfo>) {
  const set = (name: string, value: string) => {
    const el = form.elements.namedItem(name);
    if (
      el instanceof HTMLInputElement ||
      el instanceof HTMLSelectElement ||
      el instanceof HTMLTextAreaElement
    )
      el.value = value;
  };
  set("name", s.name ?? "");
  set("nameSi", s.nameSi ?? "");
  set("phone", s.phone ?? "");
  set("email", s.email ?? "");
  set("address", s.address ?? "");
  set("tin", s.tin ?? "");
  set("brNumber", s.brNumber ?? "");
  set("invoiceFooter", s.invoiceFooter ?? "");
  set("vatNumber", s.vatNumber ?? "");
  set("quarterStartMonth", String(s.quarterStartMonth ?? 4));
  set("companyIncomeTaxRatePreset", incomeTaxPresetValue(s.companyIncomeTaxRate));
  set(
    "companyIncomeTaxRateCustom",
    incomeTaxPresetValue(s.companyIncomeTaxRate) === "custom" ? String(s.companyIncomeTaxRate ?? 30) : "",
  );
  const cb = form.elements.namedItem("vatRegistered");
  if (cb instanceof HTMLInputElement) cb.checked = s.vatRegistered ?? false;
}

async function fileToLogoDataUrl(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("read failed"));
    reader.readAsDataURL(file);
  });

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const max = 256;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function fieldClass(hasError = false) {
  const border = hasError
    ? "border-rose-300 focus:border-rose-400 focus:ring-rose-100"
    : "border-slate-200 focus:border-teal-300 focus:ring-teal-100";
  return `mt-2 h-12 w-full rounded-2xl border ${border} bg-white px-4 text-sm font-semibold text-slate-900 outline-none transition focus:ring-4`;
}

function labelClass() {
  return "block text-sm font-bold text-slate-700";
}

export default function ShopSettingsPage() {
  const formRef = useRef<HTMLFormElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const resetBtnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [btnState, setBtnState] = useState<BtnState>("idle");
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [draft, setDraft] = useState<Partial<BusinessInfo>>({});
  const [pending, setPending] = useState<PendingSettings | null>(null);
  const [cloudVerified, setCloudVerified] = useState(false);
  const pendingRef = useRef<PendingSettings | null>(null);
  pendingRef.current = pending;
  const dirty = useRef(false);
  const baseline = useRef<string | null>(null);
  const attempted = useRef<number | null>(null);
  const syncing = useRef(false);
  const [logoDataUrl, setLogoDataUrl] = useState<string | undefined>(undefined);
  const [incomeTaxPreset, setIncomeTaxPreset] = useState("30");
  const [nameError, setNameError] = useState(false);
  const [vatNumberError, setVatNumberError] = useState(false);
  const [vatFormatWarning, setVatFormatWarning] = useState(false);
  const [brFormatWarning, setBrFormatWarning] = useState(false);
  const [tinFormatWarning, setTinFormatWarning] = useState(false);
  // Persisted across visits (not just this session) — "returning user
  // can't tell if that sync happened moments ago or days ago" needs a
  // timestamp that survives a reload, not one reset to null on mount.
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [, forceTick] = useState(0);

  const { user } = useAuth();
  const { org, orgRole, ready: subscriptionReady } = useSubscription();
  const writeAccess = useWriteAccess();
  const canWrite = writeAccess.canWrite && orgRole === "owner";
  const disabledHint =
    writeAccess.disabledHint ?? (orgRole !== "owner" ? "Shop owner access required" : null);
  const storageScope = appStorageScope(org.id, org.sector);
  const savedAtKey = `${SAVED_AT_KEY}-${storageScope}`;
  const { updateBusinessToCloud } = useAppStore();
  const { t, locale } = useLocale();
  const w = (en: string, si: string, ta: string) => (locale === "si" ? si : locale === "ta" ? ta : en);
  const online = useOnlineStatus();
  const cloudReady = org.isAuthenticated && !!org.id && isSupabaseConfigured();
  const pendingKey = savedAtKey + "-pending";
  const scopeRef = useRef(storageScope);
  scopeRef.current = storageScope;
  const orgIdRef = useRef(org.id);
  const userRef = useRef(user);
  orgIdRef.current = org.id;
  userRef.current = user;

  const showMsg = (next: Msg, button: BtnState) => {
    flushSync(() => {
      setMsg(next);
      setBtnState(button);
    });
    statusRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const resetButtonLater = () => {
    if (resetBtnTimerRef.current) clearTimeout(resetBtnTimerRef.current);
    resetBtnTimerRef.current = setTimeout(() => flushSync(() => setBtnState("idle")), 2500);
  };

  useEffect(() => {
    if (!subscriptionReady) return;
    const form = formRef.current;
    if (!form) return;
    dirty.current = false;
    baseline.current = null;
    attempted.current = null;
    setCloudVerified(false);
    setMsg(null);
    setBtnState("idle");
    const local = loadShopSettings(storageScope);
    if (local.name === "My Shop") local.name = org.name;
    let queued: PendingSettings | null = null;
    try {
      const raw = localStorage.getItem(pendingKey);
      if (raw) queued = JSON.parse(raw);
      const stored = localStorage.getItem(savedAtKey);
      setLastSavedAt(stored ? Number(stored) : null);
    } catch {}
    setPending(queued);
    const initial = queued?.payload ?? local;
    fillForm(form, initial);
    setDraft(initial);
    setLogoDataUrl(initial.logoDataUrl);
    setIncomeTaxPreset(incomeTaxPresetValue(initial.companyIncomeTaxRate));
    if (!cloudReady || !org.id) return;
    let cancelled = false;
    void fetchOrgShopSettings(org.id)
      .then((cloud) => {
        if (cancelled || !cloud) return;
        baseline.current = fingerprint(cloud);
        setCloudVerified(true);
        // Respect local edits already made while the network request was loading.
        if (!queued && !dirty.current && formRef.current) {
          fillForm(formRef.current, cloud);
          setDraft(cloud);
          setLogoDataUrl(cloud.logoDataUrl);
          setIncomeTaxPreset(incomeTaxPresetValue(cloud.companyIncomeTaxRate));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [subscriptionReady, storageScope, savedAtKey, pendingKey, org.id, org.name, cloudReady]);

  useEffect(() => {
    if (lastSavedAt == null) return;
    const id = setInterval(() => forceTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, [lastSavedAt]);

  const confirmCloud = useCallback(
    (payload: BusinessInfo) => {
      baseline.current = fingerprint(payload);
      setCloudVerified(true);
      setPending(null);
      const savedAt = Date.now();
      setLastSavedAt(savedAt);
      try {
        localStorage.removeItem(pendingKey);
        localStorage.setItem(savedAtKey, String(savedAt));
      } catch {}
    },
    [pendingKey, savedAtKey],
  );

  useEffect(() => {
    if (!online) {
      attempted.current = null;
      return;
    }
    if (
      !pending ||
      !cloudReady ||
      !canWrite ||
      !org.id ||
      syncing.current ||
      attempted.current === pending.timestamp
    )
      return;
    attempted.current = pending.timestamp;
    const scope = storageScope;
    void (async () => {
      const cloud = await fetchOrgShopSettings(org.id!);
      if (
        scopeRef.current !== scope ||
        !cloud ||
        syncing.current ||
        pendingRef.current?.timestamp !== pending.timestamp
      )
        return;
      if (fingerprint(pending.payload) === fingerprint(cloud)) {
        confirmCloud(cloud);
        return;
      }
      if (!pending.baseline || fingerprint(cloud) !== pending.baseline) return;
      syncing.current = true;
      setBtnState("saving");
      try {
        const result = await updateBusinessToCloud(pending.payload);
        if (scopeRef.current !== scope) return;
        if (result.ok && navigator.onLine) confirmCloud(pending.payload);
        else setMsg({ ok: false, text: result.error ?? t("vat.cloud_sync_note") });
      } finally {
        syncing.current = false;
        if (scopeRef.current === scope) setBtnState("idle");
      }
    })().catch(() => {
      syncing.current = false;
      if (scopeRef.current === scope) setBtnState("idle");
    });
  }, [pending, online, cloudReady, canWrite, org.id, storageScope, updateBusinessToCloud, confirmCloud, t]);

  useEffect(
    () => () => {
      if (resetBtnTimerRef.current) clearTimeout(resetBtnTimerRef.current);
    },
    [],
  );

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canWrite || syncing.current) return;
    const form = e.currentTarget;
    const fd = new FormData(form);
    const rawName = String(fd.get("name") ?? "").trim();
    const rawVatRegistered = fd.get("vatRegistered") === "on";
    const rawVatNumber = String(fd.get("vatNumber") ?? "").trim();
    const rawBrNumber = String(fd.get("brNumber") ?? "").trim();
    const rawTin = String(fd.get("tin") ?? "").trim();

    // Required fields: block and show inline state rather than the old
    // behavior of silently substituting "My Shop" for an empty name with
    // no indication anything was wrong.
    const nameMissing = rawName === "";
    const vatNumberMissing = rawVatRegistered && rawVatNumber === "";
    setNameError(nameMissing);
    setVatNumberError(vatNumberMissing);
    if (nameMissing || vatNumberMissing) {
      showMsg({ ok: false, text: t("shop.fix_errors_hint") }, "idle");
      const target = form.elements.namedItem(nameMissing ? "name" : "vatNumber");
      if (target instanceof HTMLInputElement) target.focus();
      return;
    }

    // Format warnings — advisory only (confirmed: warn, don't block), so
    // these never prevent the save below from happening.
    setVatFormatWarning(rawVatNumber !== "" && !looksLikeVatNumber(rawVatNumber));
    setBrFormatWarning(rawBrNumber !== "" && !looksLikeBrNumber(rawBrNumber));
    setTinFormatWarning(rawTin !== "" && !looksLikeTin(rawTin));

    const payload = readForm(form, logoDataUrl);
    setDraft(payload);
    showMsg({ ok: true, text: t("vat.saving") }, "saving");

    try {
      saveShopSettings(payload, storageScope);
    } catch {
      showMsg({ ok: false, text: "Save failed — browser storage blocked." }, "idle");
      return;
    }

    const scope = storageScope;
    syncing.current = true;
    const queued = { payload, baseline: baseline.current, timestamp: Date.now() };
    if (cloudReady) {
      setPending(queued);
      attempted.current = online ? queued.timestamp : null;
      try {
        localStorage.setItem(pendingKey, JSON.stringify(queued));
      } catch {}
    }

    try {
      const currentUser = userRef.current;
      if (currentUser && isSupabaseConfigured() && !orgIdRef.current) {
        const created = await getOrCreateOrgForUser(currentUser.id, payload);
        if (created.error) throw new Error(created.error);
        orgIdRef.current = created.orgId;
      }
      const result = await updateBusinessToCloud(payload);
      if (scopeRef.current !== scope) return;
      if (cloudReady && result.ok && online && navigator.onLine) {
        confirmCloud(payload);
        dirty.current = false;
        showMsg({ ok: true, text: t("vat.settings_saved_cloud") }, "saved");
      } else if (!cloudReady) {
        dirty.current = false;
        showMsg(
          {
            ok: true,
            text: w("Saved on this device", "මෙම උපාංගයේ සුරකින ලදී", "இந்த சாதனத்தில் சேமிக்கப்பட்டது"),
          },
          "saved",
        );
      } else {
        dirty.current = false;
        showMsg(
          {
            ok: false,
            text:
              result.error ??
              w(
                "Saved locally. Waiting for cloud sync.",
                "උපාංගයේ සුරකින ලදී. වලාකුළ සමමුහුර්ත කිරීම සඳහා රැඳී ඇත.",
                "உள்ளூரில் சேமிக்கப்பட்டது. மேக ஒத்திசைவு நிலுவையில் உள்ளது.",
              ),
          },
          "idle",
        );
      }
      resetButtonLater();
    } catch (error) {
      if (scopeRef.current === scope)
        showMsg(
          { ok: false, text: error instanceof Error ? error.message : t("common.save_failed") },
          "idle",
        );
    } finally {
      syncing.current = false;
    }
  }

  const saveLabel =
    btnState === "saving"
      ? t("vat.saving")
      : btnState === "saved"
        ? t("vat.saved_success")
        : t("common.save");
  const syncLabel =
    dirty.current && !pending
      ? w("Unsaved changes", "සුරැකී නැති වෙනස්කම්", "சேமிக்காத மாற்றங்கள்")
      : pending
        ? w("Sync pending", "සමමුහුර්ත කිරීම රැඳී ඇත", "ஒத்திசைவு நிலுவை")
        : cloudReady && cloudVerified
          ? w("Cloud verified", "වලාකුළ තහවුරුයි", "மேகம் உறுதிசெய்யப்பட்டது")
          : cloudReady
            ? w("Checking cloud", "වලාකුළ පරීක්ෂා කරයි", "மேகத்தைச் சரிபார்க்கிறது")
            : w("Local device", "මෙම උපාංගය", "இந்த சாதனம்");

  return (
    <AppShell>
      <ProMain>
        <ProPageHeader
          eyebrow="Business identity"
          title={t("vat.shop_settings")}
          description={w("Business identity, invoice branding and tax preferences.","ව්‍යාපාර අනන්‍යතාව, ඉන්වොයිසි සහ බදු සැකසුම්.","வணிக அடையாளம், விலைப்பட்டியல் மற்றும் வரி அமைப்புகள்.")}
          actions={
            <>
              <ProButton href="/vat" variant="secondary">
                {t("vat.view_return")}
              </ProButton>
              <button type="submit" form="shop-settings-form" className="hv-btn primary" disabled={!canWrite || btnState==="saving"}>{saveLabel}</button>
            </>
          }
        />
        <SettingsNav />

        <section className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <ProCard
            title={t("vat.shop_settings")}
            eyebrow={w("Business details", "ව්‍යාපාර විස්තර", "வணிக விவரங்கள்")}
          >
            <form
              ref={formRef}
              id="shop-settings-form"
              onSubmit={handleSubmit}
              onChange={(e) => {
                dirty.current = true;
                setDraft(readForm(e.currentTarget, logoDataUrl));
              }}
              noValidate
            >
              {!canWrite && (
                <p role="status" className="mb-4 text-sm font-semibold text-amber-800">
                  {disabledHint}
                </p>
              )}
              <fieldset disabled={!canWrite || btnState === "saving"} className="contents">
                <h3 className="mb-3 text-sm font-bold text-slate-900">
                  {w("Business identity", "ව්‍යාපාර අනන්‍යතාව", "வணிக அடையாளம்")}
                </h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className={`${labelClass()} sm:col-span-2`}>
                    {t("shop.logo")}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
                          showMsg(
                            {
                              ok: false,
                              text: w(
                                "Choose an image smaller than 5 MB.",
                                "5 MB ට අඩු රූපයක් තෝරන්න.",
                                "5 MB க்கு குறைவான படத்தைத் தேர்ந்தெடுக்கவும்.",
                              ),
                            },
                            "idle",
                          );
                          return;
                        }
                        try {
                          setLogoDataUrl(await fileToLogoDataUrl(file));
                          dirty.current = true;
                        } catch {
                          showMsg({ ok: false, text: t("common.save_failed") }, "idle");
                        }
                      }}
                      className="mt-2 block w-full text-xs font-semibold text-slate-500 file:mr-3 file:rounded-xl file:border-0 file:bg-teal-50 file:px-3 file:py-2 file:text-sm file:font-bold file:text-teal-700"
                    />
                    {logoDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          dirty.current = true;
                          setLogoDataUrl(undefined);
                        }}
                        className="mt-2 text-xs font-bold text-rose-600 hover:underline"
                      >
                        {t("shop.remove_logo")}
                      </button>
                    )}
                  </label>

                  <label className={`${labelClass()} sm:col-span-2`}>
                    {t("vat.shop_name")} *
                    <input
                      name="name"
                      required
                      autoComplete="organization"
                      aria-invalid={nameError}
                      onInput={() => nameError && setNameError(false)}
                      className={fieldClass(nameError)}
                    />
                    {nameError && (
                      <span className="mt-1 block text-xs font-semibold text-rose-600">
                        {t("shop.name_required")}
                      </span>
                    )}
                  </label>
                  <label className={labelClass()}>
                    {t("shop.name_si")}
                    <input name="nameSi" className={fieldClass()} />
                  </label>
                  <label className={labelClass()}>
                    {t("common.phone")}
                    <input name="phone" autoComplete="tel" className={fieldClass()} />
                  </label>
                  <label className={labelClass()}>
                    {t("shop.email")}
                    <input name="email" type="email" autoComplete="email" className={fieldClass()} />
                  </label>
                  <label className={labelClass()}>
                    {t("common.address")}
                    <input name="address" autoComplete="street-address" className={fieldClass()} />
                  </label>
                  <label className={labelClass()}>
                    {t("shop.br_number")}
                    <input
                      name="brNumber"
                      placeholder={t("shop.br_placeholder")}
                      onInput={() => brFormatWarning && setBrFormatWarning(false)}
                      className={fieldClass()}
                    />
                    {brFormatWarning && (
                      <span className="mt-1 block text-xs font-semibold text-amber-600">
                        {t("shop.br_format_hint")}
                      </span>
                    )}
                  </label>
                  <label className={labelClass()}>
                    {t("shop.tin")}
                    <input
                      name="tin"
                      placeholder={t("shop.tin_placeholder")}
                      onInput={() => tinFormatWarning && setTinFormatWarning(false)}
                      className={fieldClass()}
                    />
                    {tinFormatWarning && (
                      <span className="mt-1 block text-xs font-semibold text-amber-600">
                        {t("shop.tin_format_hint")}
                      </span>
                    )}
                  </label>
                  <label className={`${labelClass()} sm:col-span-2`}>
                    {t("shop.invoice_footer")}
                    <textarea
                      name="invoiceFooter"
                      rows={3}
                      placeholder={t("shop.invoice_footer_placeholder")}
                      className="mt-2 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-teal-300 focus:ring-4 focus:ring-teal-100"
                    />
                  </label>
                </div>

                <div className="mt-6 border-t border-slate-200 pt-4">
                  <h3 className="mb-3 text-sm font-bold text-slate-900">
                    {w("VAT and fiscal year", "වැට් සහ මූල්‍ය වර්ෂය", "VAT மற்றும் நிதியாண்டு")}
                  </h3>
                  <label className="flex items-center gap-3 text-sm font-bold text-slate-700">
                    <input name="vatRegistered" type="checkbox" className="h-4 w-4 accent-teal-600" />
                    {t("vat.registered")}
                  </label>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <label className={labelClass()}>
                      {t("vat.vat_number")}
                      <input
                        name="vatNumber"
                        placeholder={t("vat.vat_number_placeholder")}
                        aria-invalid={vatNumberError}
                        onInput={() => {
                          if (vatNumberError) setVatNumberError(false);
                          if (vatFormatWarning) setVatFormatWarning(false);
                        }}
                        className={fieldClass(vatNumberError)}
                      />
                      {vatNumberError && (
                        <span className="mt-1 block text-xs font-semibold text-rose-600">
                          {t("shop.vat_number_required")}
                        </span>
                      )}
                      {!vatNumberError && vatFormatWarning && (
                        <span className="mt-1 block text-xs font-semibold text-amber-600">
                          {t("shop.vat_format_hint")}
                        </span>
                      )}
                    </label>
                    <label className={labelClass()}>
                      {t("vat.quarter_start")}
                      <select name="quarterStartMonth" defaultValue="4" className={fieldClass()}>
                        <option value="1">{t("vat.month_jan")}</option>
                        <option value="4">{t("vat.month_apr")}</option>
                        <option value="7">{t("vat.month_jul")}</option>
                        <option value="10">{t("vat.month_oct")}</option>
                      </select>
                    </label>
                  </div>
                </div>

                <div className="mt-6 border-t border-slate-200 pt-4">
                  <p className="text-sm font-bold text-slate-800">{t("tax.rate_setting")}</p>
                  <p className="mt-1 text-xs font-semibold leading-5 text-slate-600">
                    {t("tax.rate_setting_hint")}
                  </p>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <label className={labelClass()}>
                      {t("tax.income_rate")}
                      <select
                        name="companyIncomeTaxRatePreset"
                        value={incomeTaxPreset}
                        onChange={(e) => setIncomeTaxPreset(e.target.value)}
                        className={fieldClass()}
                      >
                        <option value="30">{t("tax.rate_standard")}</option>
                        <option value="15">{t("tax.rate_export")}</option>
                        <option value="45">{t("tax.rate_special")}</option>
                        <option value="custom">{t("tax.rate_custom")}</option>
                      </select>
                    </label>
                    {incomeTaxPreset === "custom" && (
                      <label className={labelClass()}>
                        {t("tax.rate_custom_value")}
                        <input
                          name="companyIncomeTaxRateCustom"
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          defaultValue="30"
                          className={fieldClass()}
                        />
                      </label>
                    )}
                  </div>
                </div>

                <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_1.2fr]">
                  <button
                    type="submit"
                    disabled={!canWrite || btnState === "saving"}
                    className={`rounded-2xl px-5 py-3 text-sm font-bold text-white shadow-lg transition disabled:cursor-not-allowed disabled:opacity-50 ${btnState === "saved" ? "bg-emerald-600 shadow-emerald-700/20" : btnState === "saving" ? "cursor-wait bg-teal-600 shadow-teal-700/20" : "bg-teal-600 shadow-teal-700/20 hover:bg-teal-700"}`}
                  >
                    {saveLabel}
                  </button>
                  <div
                    ref={statusRef}
                    role="status"
                    aria-live="polite"
                    className={`rounded-2xl px-4 py-3 text-sm font-bold ${msg ? (msg.ok ? "border border-teal-200 bg-teal-50 text-teal-900" : "border border-amber-200 bg-amber-50 text-amber-900") : "border border-dashed border-slate-200 bg-slate-50 text-slate-400"}`}
                  >
                    {msg?.text ?? syncLabel}
                  </div>
                </div>
              </fieldset>
            </form>
          </ProCard>
          <aside className="order-first self-start lg:order-none lg:sticky lg:top-5">
            <button type="button" className="hv-btn hv-preview-toggle mb-2 w-full lg:hidden" aria-expanded={mobilePreviewOpen} onClick={()=>setMobilePreviewOpen(v=>!v)}>{w("Invoice preview","ඉන්වොයිසි පෙරදසුන","விலைப்பட்டியல் முன்னோட்டம்")} <span>{syncLabel} {mobilePreviewOpen?"−":"+"}</span></button>
            <div className={mobilePreviewOpen?"block":"hidden lg:block"}>
            <ProCard
              title={w("Invoice preview", "ඉන්වොයිසි පෙරදසුන", "விலைப்பட்டியல் முன்னோட்டம்")}
              action={
                <ProBadge tone={pending || dirty.current ? "amber" : cloudVerified ? "emerald" : "slate"}>
                  {syncLabel}
                </ProBadge>
              }
            >
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-5 text-center">
                {logoDataUrl && (
                  <NextImage
                    unoptimized
                    src={logoDataUrl}
                    alt={t("shop.logo")}
                    width={144}
                    height={80}
                    className="mx-auto mb-3 max-h-20 max-w-[70%] object-contain"
                  />
                )}
                <p className="break-words text-lg font-bold text-slate-950">{draft.name || org.name}</p>
                {draft.nameSi && <p className="text-sm text-slate-600">{draft.nameSi}</p>}
                {[draft.address, draft.phone, draft.email].filter(Boolean).map((value, i) => (
                  <p key={i} className="break-words text-xs text-slate-600">
                    {value}
                  </p>
                ))}
                <div className="my-4 border-y border-dashed border-slate-300 py-3 text-sm font-semibold">
                  {t("inv.invoice")}
                </div>
                {draft.brNumber && <p className="text-xs text-slate-600">BR · {draft.brNumber}</p>}
                {draft.tin && <p className="text-xs text-slate-600">TIN · {draft.tin}</p>}
                {draft.vatRegistered && draft.vatNumber && (
                  <p className="text-xs text-slate-600">VAT · {draft.vatNumber}</p>
                )}
                {draft.invoiceFooter && (
                  <p className="mt-3 break-words text-xs text-slate-600">{draft.invoiceFooter}</p>
                )}
              </div>
              <p className="mt-3 text-xs text-slate-600">
                {w(
                  "Preview updates as you edit.",
                  "ඔබ සංස්කරණය කරන විට පෙරදසුන වෙනස් වේ.",
                  "திருத்தும்போது முன்னோட்டம் புதுப்பிக்கப்படும்.",
                )}
              </p>
              {pending && (
                <div role="status" className="mt-4 hv-note">
                  {w(
                    "Local changes are waiting to sync. Reconnection retries if the cloud profile is unchanged. Save again to confirm any newer changes.",
                    "දේශීය වෙනස්කම් සමමුහුර්ත කිරීමට රැඳී ඇත. අවශ්‍ය නම් නැවත සුරකින්න.",
                    "உள்ளூர் மாற்றங்கள் ஒத்திசைவு நிலுவையில் உள்ளன. தேவைப்பட்டால் மீண்டும் சேமிக்கவும்.",
                  )}
                </div>
              )}
              {cloudVerified && !pending && !dirty.current && lastSavedAt != null && (
                <p className="mt-4 text-xs text-slate-700">
                  {t("shop.last_synced")} · {formatRelativeTime(lastSavedAt)}
                </p>
              )}
            </ProCard>
            </div>
          </aside>
        </section>

        <p className="mt-6 text-center text-sm font-semibold text-slate-500">
          <Link href="/vat" className="text-teal-700 underline">
            {t("vat.view_return")}
          </Link>
          {" · "}
          <Link href="/dashboard" className="text-teal-700 underline">
            {t("nav.dashboard")}
          </Link>
        </p>
      </ProMain>
    </AppShell>
  );
}
