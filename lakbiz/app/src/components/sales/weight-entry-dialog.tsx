"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "@/components/ui/overlay";
import { formatLkrFixed } from "@/lib/format";
import { useLocale } from "@/lib/i18n/locale-provider";

type EntryMode = "grams" | "kg" | "amount";

const WEIGHT_PRESETS_G = [
  { label: "100g", grams: 100 },
  { label: "250g", grams: 250 },
  { label: "500g", grams: 500 },
  { label: "750g", grams: 750 },
  { label: "1kg", grams: 1000 },
  { label: "1.5kg", grams: 1500 },
  { label: "2kg", grams: 2000 },
] as const;

interface WeightEntryDialogProps {
  open: boolean;
  productName: string;
  pricePerKg: number;
  maxStockKg: number;
  currentQtyKg?: number;
  onClose: () => void;
  onConfirm: (qtyKg: number) => void;
}

export function WeightEntryDialog({
  open,
  productName,
  pricePerKg,
  maxStockKg,
  currentQtyKg,
  onClose,
  onConfirm,
}: WeightEntryDialogProps) {
  const { locale } = useLocale();
  const inputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<EntryMode>("grams");
  const [rawValue, setRawValue] = useState("");

  useEffect(() => {
    if (!open) return;
    setMode("grams");
    if (currentQtyKg && currentQtyKg > 0) {
      setRawValue(String(Math.round(currentQtyKg * 1000)));
    } else {
      setRawValue("");
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [open, currentQtyKg]);

  const copy = useMemo(() => {
    if (locale === "si") {
      return {
        title: "බර / මුදල ඇතුළත් කරන්න",
        modeGrams: "ග්‍රෑම් (g)",
        modeKg: "කිලෝ (kg)",
        modeAmount: "රුපියල් (Rs.)",
        placeholderGrams: "උදා: 456",
        placeholderKg: "උදා: 1.456",
        placeholderAmount: "උදා: 500",
        inStock: "තොගයේ ඇත",
        overStock: "පවතින තොගයට වඩා වැඩියි",
        cancel: "අවලංගු",
        confirm: "බිලට එක් කරන්න",
        hint: "456 ටයිප් කර Enter ඔබන්න (ග්‍රෑම් 456 = 0.456 kg)",
      };
    }
    if (locale === "ta") {
      return {
        title: "எடை / தொகை உள்ளிடவும்",
        modeGrams: "கிராம் (g)",
        modeKg: "கிலோ (kg)",
        modeAmount: "ரூபாய் (Rs.)",
        placeholderGrams: "எ.கா: 456",
        placeholderKg: "எ.கா: 1.456",
        placeholderAmount: "எ.கா: 500",
        inStock: "கையிருப்பில்",
        overStock: "கையிருப்பை விட அதிகம்",
        cancel: "ரத்து",
        confirm: "பில்லில் சேர்",
        hint: "456 என தட்டச்சு செய்து Enter அழுத்தவும் (456g = 0.456 kg)",
      };
    }
    return {
      title: "Enter Weight or Amount",
      modeGrams: "Grams (g)",
      modeKg: "Kilograms (kg)",
      modeAmount: "By Rs. Amount",
      placeholderGrams: "e.g. 456",
      placeholderKg: "e.g. 1.456",
      placeholderAmount: "e.g. 500",
      inStock: "in stock",
      overStock: "Exceeds available stock",
      cancel: "Cancel",
      confirm: "Add to Bill",
      hint: "Just type 456 and press Enter (456g = 0.456 kg)",
    };
  }, [locale]);

  const numeric = Math.max(0, Number(rawValue) || 0);
  const computedKg = useMemo(() => {
    if (numeric <= 0) return 0;
    if (mode === "grams") return Math.round((numeric / 1000) * 1000) / 1000;
    if (mode === "kg") return Math.round(numeric * 1000) / 1000;
    if (pricePerKg <= 0) return 0;
    return Math.max(0.001, Math.round((numeric / pricePerKg) * 1000) / 1000);
  }, [mode, numeric, pricePerKg]);

  const computedTotal = Math.round(computedKg * pricePerKg * 100) / 100;
  const isFiniteStock = Number.isFinite(maxStockKg) && maxStockKg < 1e9;
  const overStock = isFiniteStock && computedKg > maxStockKg;

  const switchMode = (nextMode: EntryMode) => {
    if (nextMode === mode) return;
    if (computedKg > 0) {
      if (nextMode === "grams") setRawValue(String(Math.round(computedKg * 1000)));
      else if (nextMode === "kg") setRawValue(String(computedKg));
      else setRawValue(String(Math.round(computedTotal)));
    } else {
      setRawValue("");
    }
    setMode(nextMode);
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 20);
  };

  const handleKeyPress = (key: string) => {
    if (key === "C") {
      setRawValue("");
      return;
    }
    if (key === "⌫") {
      setRawValue((prev) => prev.slice(0, -1));
      return;
    }
    if (key === "." && (rawValue.includes(".") || mode === "grams")) return;
    setRawValue((prev) => `${prev}${key}`);
  };

  const submit = () => {
    if (computedKg <= 0 || overStock) return;
    onConfirm(computedKg);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={productName}
      description={`${formatLkrFixed(pricePerKg)} / kg${isFiniteStock ? ` · ${Math.round(maxStockKg * 1000) / 1000} kg ${copy.inStock}` : ""}`}
      footer={
        <div className="flex w-full items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-12 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50"
          >
            {copy.cancel}
          </button>
          <button
            type="button"
            disabled={computedKg <= 0 || overStock}
            onClick={submit}
            className="h-12 flex-1 rounded-xl bg-teal-600 px-4 text-sm font-extrabold text-white shadow-sm transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {computedKg > 0
              ? `${copy.confirm} · ${computedKg} kg (${formatLkrFixed(computedTotal)}) ↵`
              : copy.confirm}
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        {/* 3-Way Mode Toggle */}
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
          {(
            [
              ["grams", copy.modeGrams],
              ["kg", copy.modeKg],
              ["amount", copy.modeAmount],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => switchMode(id)}
              className={`rounded-lg py-2 text-xs font-extrabold transition ${
                mode === id
                  ? "bg-white text-teal-800 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Giant Auto-Focused Input */}
        <div className="relative">
          <input
            ref={inputRef}
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={rawValue}
            onChange={(e) => setRawValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={
              mode === "grams"
                ? copy.placeholderGrams
                : mode === "kg"
                  ? copy.placeholderKg
                  : copy.placeholderAmount
            }
            className="h-16 w-full rounded-2xl border-2 border-teal-300 bg-white pl-4 pr-20 text-right font-mono text-3xl font-black text-slate-950 outline-none [appearance:textfield] focus:border-teal-500 focus:ring-4 focus:ring-teal-100 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center font-mono text-base font-extrabold text-teal-700">
            {mode === "grams" ? "g" : mode === "kg" ? "kg" : "Rs."}
          </span>
        </div>

        {/* Live Calculation Preview */}
        <div
          className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 ${
            overStock
              ? "border-rose-300 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-950"
          }`}
        >
          <span className="font-mono text-xs font-bold">
            {overStock
              ? `${copy.overStock} (${Math.round(maxStockKg * 1000) / 1000} kg)`
              : computedKg > 0
                ? `${computedKg} kg (${Math.round(computedKg * 1000)} g) × ${formatLkrFixed(pricePerKg)}`
                : copy.hint}
          </span>
          <span className="font-mono text-lg font-black">{formatLkrFixed(computedTotal)}</span>
        </div>

        {/* 1-Tap Weight Preset Chips */}
        <div className="flex flex-wrap gap-1.5">
          {WEIGHT_PRESETS_G.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setMode("grams");
                setRawValue(String(preset.grams));
                inputRef.current?.focus();
              }}
              className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs font-bold transition ${
                computedKg === preset.grams / 1000
                  ? "border-teal-500 bg-teal-600 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50"
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Calculator Touch Numpad */}
        <div className="grid grid-cols-4 gap-1.5 pt-1">
          {["7", "8", "9", "⌫", "4", "5", "6", "C", "1", "2", "3", "00", "0", "."].map((key) => {
            const isAction = key === "⌫" || key === "C";
            const spanTwo = key === "0" ? "col-span-2" : "";
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleKeyPress(key)}
                className={`h-11 rounded-xl border font-mono text-base font-extrabold transition active:scale-[0.97] ${spanTwo} ${
                  isAction
                    ? "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                    : "border-slate-200 bg-slate-50 text-slate-900 hover:border-teal-300 hover:bg-white"
                }`}
              >
                {key}
              </button>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
}
