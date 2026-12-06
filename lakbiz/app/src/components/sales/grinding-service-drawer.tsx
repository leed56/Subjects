"use client";

import { useEffect, useMemo, useState } from "react";
import { Drawer } from "@/components/ui/overlay";
import { formatLkr } from "@/lib/format";
import { useLocale } from "@/lib/i18n/locale-provider";

export interface GrindingAddPayload {
  itemKey: string;
  itemName: string;
  weightKg: number;
  ratePerKg: number;
  totalCharge: number;
  billingMode: "per_kg" | "flat";
}

interface GrindingPreset {
  key: string;
  en: string;
  si: string;
  ta: string;
}

const GRINDING_PRESETS: readonly GrindingPreset[] = [
  { key: "rice", en: "Rice Grinding", si: "හාල් ඇඹරීම", ta: "அரிசி அரைவை" },
  { key: "red_chilli", en: "Red Dried Chillies Grinding", si: "වියළි මිරිස් ඇඹරීම", ta: "காய்ந்த மிளகாய் அரைவை" },
  { key: "coffee", en: "Coffee Seeds Grinding", si: "කෝපි ඇට ඇඹරීම", ta: "காப்பி விதை அரைவை" },
  { key: "curry_mix", en: "Coriander / Curry Mix Grinding", si: "කොත්තමල්ලි / තුනපහ ඇඹරීම", ta: "மல்லி / கறித்தூள் அரைவை" },
  { key: "turmeric", en: "Turmeric Grinding", si: "කහ ඇඹරීම", ta: "மஞ்சள் அரைவை" },
  { key: "pepper", en: "Black Pepper Grinding", si: "ගම්මිරිස් ඇඹරීම", ta: "மிளகு அரைவை" },
  { key: "kurakkan", en: "Kurakkan Grinding", si: "කුරක්කන් ඇඹරීම", ta: "குரக்கன் அரைவை" },
  { key: "custom", en: "Other Grinding Service", si: "වෙනත් ඇඹරුම් සේවාවක්", ta: "பிற அரைவை சேவை" },
];

const WEIGHT_CHIPS_GRAMS = [100, 250, 500, 1000, 2000, 5000] as const;

function rateStorageKey(orgId: string) {
  return `lakbiz-grinding-rates:${orgId || "default"}`;
}

function readSavedRates(orgId: string): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(rateStorageKey(orgId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeSavedRate(orgId: string, key: string, rate: string) {
  if (typeof window === "undefined") return;
  try {
    const current = readSavedRates(orgId);
    current[key] = rate;
    window.localStorage.setItem(rateStorageKey(orgId), JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}

interface GrindingServiceDrawerProps {
  open: boolean;
  orgId: string;
  saving?: boolean;
  onClose: () => void;
  onAddToBill: (payload: GrindingAddPayload) => Promise<void>;
}

export function GrindingServiceDrawer({
  open,
  orgId,
  saving = false,
  onClose,
  onAddToBill,
}: GrindingServiceDrawerProps) {
  const { locale } = useLocale();
  const [selectedKey, setSelectedKey] = useState<string>("rice");
  const [customItemName, setCustomItemName] = useState("");
  const [billingMode, setBillingMode] = useState<"per_kg" | "flat">("per_kg");
  const [weightGrams, setWeightGrams] = useState("1000");
  const [ratePerKg, setRatePerKg] = useState("");
  const [flatCharge, setFlatCharge] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    const saved = readSavedRates(orgId);
    setRatePerKg(saved[selectedKey] ?? "");
  }, [open, orgId, selectedKey]);

  const copy = useMemo(() => {
    if (locale === "si") {
      return {
        title: "ඇඹරුම් සේවා (Grinding Mill Service)",
        subtitle: "පාරිභෝගිකයන් ගෙනෙන හාල්, වියළි මිරිස්, කෝපි ඇට ආදිය ඇඹරීමේ ගාස්තු බිල්පතට එක් කරන්න.",
        selectItem: "ඇඹරීමට ගෙනා ද්‍රව්‍යය",
        customNameLabel: "වෙනත් ද්‍රව්‍යයේ නම",
        customNamePlaceholder: "උදා: ඉඟුරු, උඳු, තල ඇඹරීම",
        modePerKg: "කිලෝ / ග්‍රෑම් ගාස්තුව",
        modeFlat: "සෘජු මුදල (රු.)",
        weightLabel: "බර (ග්‍රෑම් — 1000g = 1kg)",
        rateLabel: "කිලෝ 1ක ඇඹරුම් ගාස්තුව (රු.)",
        rateHint: "ඔබ ඇතුළත් කරන ගාස්තුව ඊළඟ වතාව සඳහා මතක තබා ගනී.",
        flatLabel: "ඇඹරුම් ගාස්තුව (රු.)",
        totalLabel: "මුළු ඇඹරුම් ගාස්තුව",
        addBtn: "බිල්පතට එක් කරන්න",
        adding: "එක් කරමින්…",
        errRate: "වලංගු කිලෝ ගාස්තුවක් ඇතුළත් කරන්න.",
        errWeight: "වලංගු බරක් ඇතුළත් කරන්න (> 0).",
        errFlat: "වලංගු මුදලක් ඇතුළත් කරන්න (> 0).",
        errName: "ඇඹරුම් ද්‍රව්‍යයේ නම ඇතුළත් කරන්න.",
      };
    }
    if (locale === "ta") {
      return {
        title: "அரைவை சேவை (Grinding Mill Service)",
        subtitle: "வாடிக்கையாளர்கள் கொண்டு வரும் அரிசி, காய்ந்த மிளகாய், காப்பி விதை அரைவைக் கட்டணத்தை பில்லில் சேர்க்கவும்.",
        selectItem: "அரைக்கக் கொண்டு வந்த பொருள்",
        customNameLabel: "பிற பொருளின் பெயர்",
        customNamePlaceholder: "எ.கா: உளுந்து, சுக்கு அரைவை",
        modePerKg: "கிலோ / கிராம் வீதம்",
        modeFlat: "நேரடி கட்டணம் (ரூ.)",
        weightLabel: "எடை (கிராம் — 1000g = 1kg)",
        rateLabel: "1 கிலோ அரைவைக் கட்டணம் (ரூ.)",
        rateHint: "நீங்கள் உள்ளிடும் கட்டணம் அடுத்த முறைக்காக தானாக நினைவில் வைக்கப்படும்.",
        flatLabel: "அரைவைக் கட்டணம் (ரூ.)",
        totalLabel: "மொத்த அரைவைக் கட்டணம்",
        addBtn: "பில்லில் சேர்",
        adding: "சேர்க்கிறது…",
        errRate: "சரியான கிலோ கட்டணத்தை உள்ளிடவும்.",
        errWeight: "சரியான எடையை உள்ளிடவும் (> 0).",
        errFlat: "சரியான கட்டணத்தை உள்ளிடவும் (> 0).",
        errName: "பொருளின் பெயரை உள்ளிடவும்.",
      };
    }
    return {
      title: "Grinding Mill Service",
      subtitle: "Charge customers for grinding their own rice, red dried chillies, coffee seeds, or spices by weight or flat fee.",
      selectItem: "Item Being Ground",
      customNameLabel: "Custom Grinding Item Name",
      customNamePlaceholder: "e.g. Undu, Ginger, Roast Mix Grinding",
      modePerKg: "By Weight (kg / g)",
      modeFlat: "Direct Rs. Charge",
      weightLabel: "Weight in Grams (1000g = 1 kg)",
      rateLabel: "Your Grinding Rate per 1 kg (LKR)",
      rateHint: "Enter your own rate — LakBiz remembers your last rate for each item.",
      flatLabel: "Grinding Fee (LKR)",
      totalLabel: "Total Grinding Charge",
      addBtn: "Add Grinding Service to Bill",
      adding: "Adding…",
      errRate: "Enter your grinding rate per kg (> 0).",
      errWeight: "Enter a valid weight in grams (> 0).",
      errFlat: "Enter a valid grinding charge (> 0).",
      errName: "Enter a name for the grinding item.",
    };
  }, [locale]);

  const preset = GRINDING_PRESETS.find((p) => p.key === selectedKey) ?? GRINDING_PRESETS[0];
  const gramsNum = Math.max(0, Number(weightGrams) || 0);
  const kgNum = Math.round((gramsNum / 1000) * 1000) / 1000;
  const rateNum = Math.max(0, Number(ratePerKg) || 0);
  const flatNum = Math.max(0, Number(flatCharge) || 0);
  const computedTotal =
    billingMode === "per_kg"
      ? Math.round(kgNum * rateNum * 100) / 100
      : Math.round(flatNum * 100) / 100;

  const handleSubmit = async () => {
    setError("");
    const finalName =
      selectedKey === "custom"
        ? customItemName.trim()
        : preset.en;

    if (!finalName) {
      setError(copy.errName);
      return;
    }

    if (billingMode === "per_kg") {
      if (gramsNum <= 0) {
        setError(copy.errWeight);
        return;
      }
      if (rateNum <= 0) {
        setError(copy.errRate);
        return;
      }
      writeSavedRate(orgId, selectedKey, String(rateNum));
      await onAddToBill({
        itemKey: selectedKey === "custom" ? finalName.toLowerCase().replace(/[^a-z0-9]+/g, "_") : selectedKey,
        itemName: finalName.toLowerCase().includes("grind") ? finalName : `${finalName} Grinding`,
        weightKg: kgNum,
        ratePerKg: rateNum,
        totalCharge: computedTotal,
        billingMode: "per_kg",
      });
      return;
    }

    if (flatNum <= 0) {
      setError(copy.errFlat);
      return;
    }
    await onAddToBill({
      itemKey: selectedKey === "custom" ? finalName.toLowerCase().replace(/[^a-z0-9]+/g, "_") : selectedKey,
      itemName: finalName.toLowerCase().includes("grind") ? finalName : `${finalName} Grinding`,
      weightKg: 1,
      ratePerKg: flatNum,
      totalCharge: flatNum,
      billingMode: "flat",
    });
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={copy.title}
      description={copy.subtitle}
      widthClassName="max-w-lg"
    >
      <div className="space-y-4">
        {/* Preset chips */}
        <div>
          <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-slate-600">
            {copy.selectItem}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {GRINDING_PRESETS.map((item) => {
              const active = selectedKey === item.key;
              const label = locale === "si" ? item.si : locale === "ta" ? item.ta : item.en;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSelectedKey(item.key)}
                  className={`rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition ${
                    active
                      ? "border-amber-500 bg-amber-50 text-amber-950 shadow-sm"
                      : "border-slate-200 bg-white text-slate-700 hover:border-amber-300"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {selectedKey === "custom" && (
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">{copy.customNameLabel}</label>
            <input
              type="text"
              value={customItemName}
              onChange={(e) => setCustomItemName(e.target.value)}
              placeholder={copy.customNamePlaceholder}
              className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 outline-none focus:border-amber-500"
            />
          </div>
        )}

        {/* Billing mode switch */}
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setBillingMode("per_kg")}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              billingMode === "per_kg" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
            }`}
          >
            {copy.modePerKg}
          </button>
          <button
            type="button"
            onClick={() => setBillingMode("flat")}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              billingMode === "flat" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
            }`}
          >
            {copy.modeFlat}
          </button>
        </div>

        {billingMode === "per_kg" ? (
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">{copy.weightLabel}</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  step="any"
                  value={weightGrams}
                  onChange={(e) => setWeightGrams(e.target.value)}
                  className="h-11 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-base font-bold text-slate-900 outline-none focus:border-amber-500"
                />
                <span className="rounded-xl bg-slate-100 px-3 py-2.5 font-mono text-xs font-bold text-slate-700">
                  = {kgNum} kg
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {WEIGHT_CHIPS_GRAMS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setWeightGrams(String(g))}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                      gramsNum === g
                        ? "border-amber-500 bg-amber-50 text-amber-900"
                        : "border-slate-200 bg-white text-slate-700 hover:border-amber-300"
                    }`}
                  >
                    {g >= 1000 ? `${g / 1000} kg` : `${g} g`}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">{copy.rateLabel}</label>
              <input
                type="number"
                min={1}
                step="any"
                value={ratePerKg}
                onChange={(e) => setRatePerKg(e.target.value)}
                placeholder="e.g. 250"
                className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-base font-bold text-slate-900 outline-none focus:border-amber-500"
              />
              <p className="mt-1 text-[11px] text-slate-500">{copy.rateHint}</p>
            </div>
          </div>
        ) : (
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">{copy.flatLabel}</label>
            <input
              type="number"
              min={1}
              step="any"
              value={flatCharge}
              onChange={(e) => setFlatCharge(e.target.value)}
              placeholder="e.g. 150"
              className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-lg font-black text-slate-900 outline-none focus:border-amber-500"
            />
          </div>
        )}

        {/* Total preview */}
        <div className="flex items-center justify-between rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
          <span className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
            {copy.totalLabel}
          </span>
          <span className="font-mono text-2xl font-black text-amber-950">
            {formatLkr(computedTotal)}
          </span>
        </div>

        {error && (
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">{error}</p>
        )}

        <button
          type="button"
          disabled={saving || computedTotal <= 0}
          onClick={() => void handleSubmit()}
          className="h-12 w-full rounded-xl bg-amber-600 text-sm font-extrabold text-white shadow-sm transition hover:bg-amber-700 disabled:opacity-40"
        >
          {saving ? copy.adding : copy.addBtn}
        </button>
      </div>
    </Drawer>
  );
}
