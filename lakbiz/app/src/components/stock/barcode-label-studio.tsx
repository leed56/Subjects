"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ProBadge, ProButton, ProPageHeader } from "@/components/ui/pro-shell";
import { WriteDisabledHint } from "@/components/write-disabled-hint";
import { useToast } from "@/components/ui/toast";
import {
  chooseBarcodeFormat,
  findDuplicateBarcodes,
  generateInternalBarcode,
  generateInternalBarcodes,
  normalizeBarcode,
} from "@/lib/barcode";
import {
  barcodeSvg,
  buildLabelDocument,
  DEFAULT_LABEL_OPTIONS,
  formatLabelPrice,
  getLabelTemplate,
  LABEL_TEMPLATES,
  labelPageCount,
  printHtmlDocument,
  type LabelItem,
  type LabelOptions,
  type LabelTemplateId,
} from "@/lib/barcode-labels";
import { formatLkrFixed } from "@/lib/format";
import { groceryProductLabel } from "@/lib/grocery-localization";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useAppStore } from "@/lib/store/use-app-store";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useWriteAccess } from "@/lib/subscription/use-can-write";
import type { Product } from "@/lib/types";

type BarcodeFilter = "all" | "missing" | "ready" | "duplicates";

function copyFor(locale: string) {
  if (locale === "si") {
    return {
      eyebrow: "තීරු කේත සහ ලේබල් මුද්‍රණය",
      title: "බාර්කෝඩ් සහ ලේබල්",
      description: "අභ්‍යන්තර EAN-13 බාර්කෝඩ් ජනනය කරන්න, පවතින නිෂ්පාදක කේත ආරක්ෂා කරන්න, සහ Thermal හෝ A4 ලේබල් මුද්‍රණය කරන්න.",
      backToStock: "තොග වෙත",
      searchPlaceholder: "භාණ්ඩය, SKU හෝ බාර්කෝඩ් සොයන්න…",
      all: "සියල්ල",
      missing: "බාර්කෝඩ් නැති",
      ready: "බාර්කෝඩ් ඇති",
      duplicates: "ද්විත්ව කේත",
      duplicateAlert: "ද්විත්ව බාර්කෝඩ් හමුවිය. විකිණීමේදී ගැටළු වළක්වා ගැනීමට ඒවා නිවැරදි කරන්න.",
      generateOne: "බාර්කෝඩ් සාදන්න",
      generateBulk: "නැති ඒවාට බාර්කෝඩ් සාදන්න",
      generating: "සුරකිමින්…",
      copies: "පිටපත්",
      useStockQty: "තොග ප්‍රමාණය",
      clearQueue: "හිස් කරන්න",
      studioTitle: "ලේබල් පෙරදසුන සහ මුද්‍රණය",
      template: "ලේබල් ආකෘතිය",
      showName: "භාණ්ඩයේ නම",
      showPrice: "විකුණුම් මිල",
      showSku: "SKU කේතය",
      offsetTop: "ඉහළ මායිම (mm)",
      offsetLeft: "වම් මායිම (mm)",
      printLabels: "ලේබල් මුද්‍රණය කරන්න",
      noQueueTitle: "මුද්‍රණයට ලේබල් තෝරා නැත",
      noQueueDesc: "ලේබල් පෙරදසුන් කර මුද්‍රණය කිරීමට වම් ලැයිස්තුවෙන් පිටපත් ගණන එක් කරන්න.",
      labelsCount: "ලේබල්",
      pagesCount: "පිටු",
      savedBarcode: "බාර්කෝඩ් සුරැකුණා",
      bulkDone: "භාණ්ඩ සඳහා නව බාර්කෝඩ් සුරැකුණා",
      noBarcode: "බාර්කෝඩ් නැත",
      noProducts: "ගැළපෙන භාණ්ඩ හමු නොවීය.",
    };
  }
  if (locale === "ta") {
    return {
      eyebrow: "பார்கோடு & லேபிள் அச்சு",
      title: "பார்கோடுகள் & லேபிள்கள்",
      description: "உள் EAN-13 பார்கோடுகளை உருவாக்கவும், தயாரிப்பாளர் குறியீடுகளைப் பாதுகாக்கவும், தெர்மல் அல்லது A4 லேபிள்களை அச்சிடவும்.",
      backToStock: "சரக்கு பக்கம்",
      searchPlaceholder: "பொருள், SKU அல்லது பார்கோடு தேடு…",
      all: "அனைத்தும்",
      missing: "பார்கோடு இல்லாதவை",
      ready: "பார்கோடு உள்ளவை",
      duplicates: "நகல் குறியீடுகள்",
      duplicateAlert: "ஒரே பார்கோடு பல பொருட்களில் உள்ளது. விற்பனையில் சிக்கலைத் தவிர்க்க அவற்றைச் சரிசெய்யவும்.",
      generateOne: "பார்கோடு உருவாக்கு",
      generateBulk: "இல்லாதவற்றிற்கு உருவாக்கு",
      generating: "சேமிக்கிறது…",
      copies: "பிரதிகள்",
      useStockQty: "இருப்பு அளவு",
      clearQueue: "அழி",
      studioTitle: "லேபிள் முன்னோட்டம் & அச்சு",
      template: "லேபிள் அளவு",
      showName: "பொருள் பெயர்",
      showPrice: "விற்பனை விலை",
      showSku: "SKU குறியீடு",
      offsetTop: "மேல் இடைவெளி (mm)",
      offsetLeft: "இடது இடைவெளி (mm)",
      printLabels: "லேபிள்களை அச்சிடு",
      noQueueTitle: "அச்சிட லேபிள்கள் தேர்வு செய்யப்படவில்லை",
      noQueueDesc: "முன்னோட்டம் பார்த்து அச்சிட இடது பட்டியலில் பிரதி எண்ணிக்கையைச் சேர்க்கவும்.",
      labelsCount: "லேபிள்கள்",
      pagesCount: "பக்கங்கள்",
      savedBarcode: "பார்கோடு சேமிக்கப்பட்டது",
      bulkDone: "பொருட்களுக்கு புதிய பார்கோடுகள் சேமிக்கப்பட்டன",
      noBarcode: "பார்கோடு இல்லை",
      noProducts: "பொருந்தும் பொருட்கள் இல்லை.",
    };
  }
  return {
    eyebrow: "Barcode management & label printing",
    title: "Barcodes & Labels",
    description: "Generate unique internal EAN-13 barcodes, preserve manufacturer codes, and print thermal or A4 barcode labels.",
    backToStock: "Back to Stock",
    searchPlaceholder: "Search product, SKU or barcode…",
    all: "All",
    missing: "Missing barcode",
    ready: "Has barcode",
    duplicates: "Duplicates",
    duplicateAlert: "Duplicate barcodes detected across products. Fix duplicates to prevent ambiguous POS scans.",
    generateOne: "Generate EAN-13",
    generateBulk: "Generate missing",
    generating: "Saving…",
    copies: "Copies",
    useStockQty: "Match stock",
    clearQueue: "Clear",
    studioTitle: "Label Preview & Print",
    template: "Label template",
    showName: "Product name",
    showPrice: "Selling price",
    showSku: "SKU",
    offsetTop: "Top offset (mm)",
    offsetLeft: "Left offset (mm)",
    printLabels: "Print labels",
    noQueueTitle: "No labels queued",
    noQueueDesc: "Set label quantities on the left to preview and print thermal or A4 labels.",
    labelsCount: "labels",
    pagesCount: "pages",
    savedBarcode: "Barcode saved",
    bulkDone: "new barcodes saved",
    noBarcode: "No barcode",
    noProducts: "No matching products found.",
  };
}

export function BarcodeLabelStudio() {
  const { data, saveProductToCloud } = useAppStore();
  const { org } = useSubscription();
  const { canWrite, disabledHint } = useWriteAccess();
  const { locale } = useLocale();
  const { toast } = useToast();
  const c = copyFor(locale);
  const groceryPos = org.sector === "grocery";

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<BarcodeFilter>("all");
  const [copiesByProduct, setCopiesByProduct] = useState<Record<string, number>>({});
  const [options, setOptions] = useState<LabelOptions>(DEFAULT_LABEL_OPTIONS);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [bulkSaving, setBulkSaving] = useState(false);

  const products = useMemo(
    () => (data?.products ?? []).filter((p) => p.active),
    [data?.products],
  );

  const duplicateMap = useMemo(
    () =>
      findDuplicateBarcodes(
        products.map((p) => ({ id: p.id, barcode: normalizeBarcode(p.customFields.barcode) })),
      ),
    [products],
  );

  const duplicateProductIds = useMemo(() => {
    const ids = new Set<string>();
    for (const list of duplicateMap.values()) for (const id of list) ids.add(id);
    return ids;
  }, [duplicateMap]);

  const allExistingIdentifiers = useMemo(() => {
    const list: string[] = [];
    for (const p of data?.products ?? []) {
      const bc = normalizeBarcode(p.customFields.barcode);
      if (bc) list.push(bc);
      if (p.sku?.trim()) list.push(p.sku.trim());
    }
    return list;
  }, [data?.products]);

  const counts = useMemo(() => {
    let missing = 0;
    let ready = 0;
    for (const p of products) {
      if (normalizeBarcode(p.customFields.barcode)) ready += 1;
      else missing += 1;
    }
    return { all: products.length, missing, ready, duplicates: duplicateProductIds.size };
  }, [products, duplicateProductIds]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        const bc = normalizeBarcode(p.customFields.barcode);
        if (filter === "missing" && bc) return false;
        if (filter === "ready" && !bc) return false;
        if (filter === "duplicates" && !duplicateProductIds.has(p.id)) return false;
        if (!q) return true;
        const label = groceryPos ? groceryProductLabel(p, locale) : p.name;
        return (
          p.name.toLowerCase().includes(q) ||
          label.toLowerCase().includes(q) ||
          (p.sku ?? "").toLowerCase().includes(q) ||
          bc.toLowerCase().includes(q)
        );
      })
      .slice(0, 120);
  }, [products, search, filter, duplicateProductIds, groceryPos, locale]);

  const labelQueue = useMemo<LabelItem[]>(() => {
    const items: LabelItem[] = [];
    for (const p of products) {
      const copies = copiesByProduct[p.id] ?? 0;
      if (copies <= 0) continue;
      const bc = normalizeBarcode(p.customFields.barcode);
      if (!bc) continue;
      items.push({
        productId: p.id,
        name: groceryPos ? groceryProductLabel(p, locale) : p.name,
        barcode: bc,
        sku: p.sku || undefined,
        price: p.sellPrice,
        copies,
      });
    }
    return items;
  }, [products, copiesByProduct, groceryPos, locale]);

  const totalLabels = labelQueue.reduce((sum, item) => sum + item.copies, 0);
  const totalPages = labelPageCount(totalLabels, options.template);
  const activeTemplate = getLabelTemplate(options.template);
  const previewItem = labelQueue[0] ?? null;

  const setCopies = (productId: string, next: number) => {
    const clamped = Math.max(0, Math.min(500, Math.floor(Number.isFinite(next) ? next : 0)));
    setCopiesByProduct((current) => {
      if (clamped === 0) {
        const copy = { ...current };
        delete copy[productId];
        return copy;
      }
      return { ...current, [productId]: clamped };
    });
  };

  const assignBarcodeToProduct = async (product: Product, code: string) => {
    const res = await saveProductToCloud(
      {
        name: product.name,
        sku: product.sku,
        category: product.category,
        sectorId: product.sectorId,
        condition: product.condition ?? "new",
        buyPrice: product.buyPrice,
        sellPrice: product.sellPrice,
        stockQty: product.stockQty,
        reorderLevel: product.reorderLevel,
        unit: String(product.customFields.unit ?? "pcs"),
        active: product.active,
        notes: product.notes,
        customFields: {
          ...product.customFields,
          barcode: code,
        },
      },
      product.id,
    );
    return res;
  };

  const handleGenerateSingle = async (product: Product) => {
    if (!canWrite || savingId || bulkSaving) return;
    if (normalizeBarcode(product.customFields.barcode)) return;
    setSavingId(product.id);
    const code = generateInternalBarcode(allExistingIdentifiers);
    const res = await assignBarcodeToProduct(product, code);
    setSavingId(null);
    if (!res.ok) {
      toast({ tone: "error", title: res.error ?? "Failed to save barcode." });
      return;
    }
    toast({ tone: "success", title: `${c.savedBarcode}: ${code}` });
    setCopies(product.id, Math.max(1, copiesByProduct[product.id] ?? 1));
  };

  const handleGenerateMissingBatch = async () => {
    if (!canWrite || bulkSaving || savingId) return;
    const targets = filtered.filter((p) => !normalizeBarcode(p.customFields.barcode)).slice(0, 25);
    if (targets.length === 0) return;
    setBulkSaving(true);
    const codes = generateInternalBarcodes(allExistingIdentifiers, targets.length);
    let savedCount = 0;
    let firstError: string | null = null;
    for (let i = 0; i < targets.length; i += 1) {
      const res = await assignBarcodeToProduct(targets[i], codes[i]);
      if (res.ok) {
        savedCount += 1;
      } else if (!firstError) {
        firstError = res.error ?? "Failed to save barcode.";
      }
    }
    setBulkSaving(false);
    if (savedCount > 0) {
      toast({ tone: "success", title: `${savedCount} ${c.bulkDone}` });
    }
    if (firstError) {
      toast({ tone: "error", title: firstError });
    }
  };

  const handlePrint = () => {
    if (labelQueue.length === 0) return;
    const html = buildLabelDocument(labelQueue, options);
    printHtmlDocument(html);
  };

  const missingInView = filtered.filter((p) => !normalizeBarcode(p.customFields.barcode)).length;

  return (
    <div className="space-y-4">
      <ProPageHeader
        eyebrow={c.eyebrow}
        title={c.title}
        description={c.description}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ProButton href="/stock" variant="secondary">
              {c.backToStock}
            </ProButton>
            {missingInView > 0 && canWrite && (
              <button
                type="button"
                disabled={bulkSaving || Boolean(savingId)}
                onClick={() => void handleGenerateMissingBatch()}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white transition hover:bg-teal-800 disabled:opacity-50"
              >
                {bulkSaving ? c.generating : `${c.generateBulk} (${Math.min(25, missingInView)})`}
              </button>
            )}
          </div>
        }
      />

      <WriteDisabledHint />

      {duplicateMap.size > 0 && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-950">
          {c.duplicateAlert} ({duplicateMap.size})
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* Left: Product Barcode Catalogue & Print Queue Selection */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="space-y-2.5 border-b border-slate-100 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={c.searchPlaceholder}
                className="h-10 min-w-[200px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              />
              {totalLabels > 0 && (
                <button
                  type="button"
                  onClick={() => setCopiesByProduct({})}
                  className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  {c.clearQueue} ({totalLabels})
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", c.all, counts.all],
                  ["missing", c.missing, counts.missing],
                  ["ready", c.ready, counts.ready],
                  ...(counts.duplicates > 0 ? [["duplicates", c.duplicates, counts.duplicates] as const] : []),
                ] as const
              ).map(([id, label, count]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id as BarcodeFilter)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                    filter === id
                      ? "border-teal-700 bg-teal-700 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-teal-300"
                  }`}
                >
                  {label} <span className="ml-1 opacity-75">{count}</span>
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm font-medium text-slate-500">{c.noProducts}</p>
          ) : (
            <div className="max-h-[65vh] divide-y divide-slate-100 overflow-y-auto">
              {filtered.map((product) => {
                const bc = normalizeBarcode(product.customFields.barcode);
                const format = bc ? chooseBarcodeFormat(bc) : null;
                const isDup = duplicateProductIds.has(product.id);
                const copies = copiesByProduct[product.id] ?? 0;
                const label = groceryPos ? groceryProductLabel(product, locale) : product.name;
                return (
                  <div
                    key={product.id}
                    className={`flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 ${
                      copies > 0 ? "bg-teal-50/35" : "hover:bg-slate-50/70"
                    }`}
                  >
                    <div className="min-w-0 flex-1 basis-[210px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-bold text-slate-950">{label}</p>
                        {isDup && <ProBadge tone="amber">Duplicate</ProBadge>}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                        <span className="font-mono font-bold text-slate-800">
                          {formatLkrFixed(product.sellPrice)}
                        </span>
                        {product.sku && <span className="font-mono text-[11px]">SKU: {product.sku}</span>}
                        {bc ? (
                          <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                            {bc}
                            {format && (
                              <span className="text-[10px] font-semibold uppercase text-teal-700">
                                · {format === "ean13" ? "EAN-13" : "C128"}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold text-amber-700">{c.noBarcode}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {!bc ? (
                        <button
                          type="button"
                          disabled={!canWrite || savingId === product.id || bulkSaving}
                          title={!canWrite ? (disabledHint ?? undefined) : undefined}
                          onClick={() => void handleGenerateSingle(product)}
                          className="h-8 rounded-lg border border-teal-300 bg-teal-50 px-2.5 text-xs font-bold text-teal-800 transition hover:bg-teal-100 disabled:opacity-50"
                        >
                          {savingId === product.id ? c.generating : c.generateOne}
                        </button>
                      ) : (
                        <>
                          <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-200 bg-white">
                            <button
                              type="button"
                              aria-label={`Decrease copies for ${label}`}
                              onClick={() => setCopies(product.id, copies - 1)}
                              className="flex h-8 w-8 items-center justify-center text-sm font-bold text-slate-600 hover:bg-slate-100"
                            >
                              −
                            </button>
                            <input
                              type="number"
                              min={0}
                              max={500}
                              aria-label={`${c.copies} ${label}`}
                              value={copies || ""}
                              placeholder="0"
                              onChange={(e) => setCopies(product.id, Number(e.target.value))}
                              className="h-8 w-12 border-x border-slate-200 bg-white text-center font-mono text-xs font-bold text-slate-900 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                            />
                            <button
                              type="button"
                              aria-label={`Increase copies for ${label}`}
                              onClick={() => setCopies(product.id, copies + 1)}
                              className="flex h-8 w-8 items-center justify-center text-sm font-bold text-teal-700 hover:bg-teal-50"
                            >
                              +
                            </button>
                          </div>
                          {product.stockQty > 0 && (
                            <button
                              type="button"
                              onClick={() => setCopies(product.id, Math.max(1, Math.round(product.stockQty)))}
                              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-bold text-slate-600 hover:border-teal-300 hover:text-teal-800"
                              title={`${c.useStockQty} (${Math.round(product.stockQty)})`}
                            >
                              ×{Math.min(500, Math.max(1, Math.round(product.stockQty)))}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Label Template Settings, Live SVG Preview & Print */}
        <aside className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:sticky lg:top-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <h2 className="text-sm font-extrabold text-slate-950">{c.studioTitle}</h2>
            <span className="rounded-full bg-teal-50 px-2.5 py-0.5 font-mono text-xs font-bold text-teal-800">
              {totalLabels} {c.labelsCount} · {totalPages} {c.pagesCount}
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <label className="block font-bold text-slate-700">
              {c.template}
              <select
                value={options.template}
                onChange={(e) =>
                  setOptions((cur) => ({ ...cur, template: e.target.value as LabelTemplateId }))
                }
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-900 outline-none focus:border-teal-500"
              >
                {LABEL_TEMPLATES.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex flex-wrap gap-3">
              <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={options.showName}
                  onChange={(e) => setOptions((cur) => ({ ...cur, showName: e.target.checked }))}
                  className="h-3.5 w-3.5 accent-teal-600"
                />
                {c.showName}
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={options.showPrice}
                  onChange={(e) => setOptions((cur) => ({ ...cur, showPrice: e.target.checked }))}
                  className="h-3.5 w-3.5 accent-teal-600"
                />
                {c.showPrice}
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={options.showSku}
                  onChange={(e) => setOptions((cur) => ({ ...cur, showSku: e.target.checked }))}
                  className="h-3.5 w-3.5 accent-teal-600"
                />
                {c.showSku}
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block font-semibold text-slate-600">
                {c.offsetTop}
                <input
                  type="number"
                  step="0.5"
                  min={-15}
                  max={25}
                  value={options.offsetTopMm}
                  onChange={(e) =>
                    setOptions((cur) => ({ ...cur, offsetTopMm: Number(e.target.value) || 0 }))
                  }
                  className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-xs font-bold text-slate-900 outline-none focus:border-teal-500"
                />
              </label>
              <label className="block font-semibold text-slate-600">
                {c.offsetLeft}
                <input
                  type="number"
                  step="0.5"
                  min={-15}
                  max={25}
                  value={options.offsetLeftMm}
                  onChange={(e) =>
                    setOptions((cur) => ({ ...cur, offsetLeftMm: Number(e.target.value) || 0 }))
                  }
                  className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-xs font-bold text-slate-900 outline-none focus:border-teal-500"
                />
              </label>
            </div>
          </div>

          {/* Live Label Preview */}
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
            {previewItem && chooseBarcodeFormat(previewItem.barcode) ? (
              <div className="mx-auto flex max-w-[260px] flex-col justify-between rounded-lg border border-slate-300 bg-white p-3 shadow-xs">
                {options.showName && (
                  <p className="truncate text-xs font-bold text-slate-950">{previewItem.name}</p>
                )}
                <div
                  className="my-2"
                  dangerouslySetInnerHTML={{ __html: barcodeSvg(previewItem.barcode, 14) }}
                />
                <p className="text-center font-mono text-[10px] tracking-[0.12em] text-slate-800">
                  {previewItem.barcode}
                </p>
                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-[10px] text-slate-500">
                    {options.showSku && previewItem.sku ? previewItem.sku : ""}
                  </span>
                  {options.showPrice && (
                    <span className="font-mono text-sm font-black text-slate-950">
                      {formatLabelPrice(previewItem.price, options.currencyLabel)}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="py-6 text-center">
                <p className="text-xs font-bold text-slate-700">{c.noQueueTitle}</p>
                <p className="mt-1 text-[11px] text-slate-500">{c.noQueueDesc}</p>
              </div>
            )}
            <p className="mt-2.5 text-center font-mono text-[10px] text-slate-500">
              {activeTemplate.labelWidthMm} × {activeTemplate.labelHeightMm} mm ({activeTemplate.kind})
            </p>
          </div>

          <button
            type="button"
            disabled={totalLabels === 0}
            onClick={handlePrint}
            className="h-11 w-full rounded-xl bg-teal-700 px-4 text-sm font-extrabold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
          >
            {c.printLabels} {totalLabels > 0 ? `(${totalLabels})` : ""}
          </button>

          <p className="text-center text-[11px] text-slate-500">
            <Link href="/sales" className="font-semibold text-teal-700 hover:underline">
              POS / Billing →
            </Link>
          </p>
        </aside>
      </div>
    </div>
  );
}
