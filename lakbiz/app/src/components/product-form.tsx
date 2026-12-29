"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Product, SectorId } from "@/lib/types";
import { sectors, defaultCategoryForSector, categoriesForSector } from "@/lib/sectors";
import {
  customFieldsFromProduct,
  emptyCustomFieldsForSector,
  sectorFormFields,
} from "@/lib/sector-fields";
import { useLocale } from "@/lib/i18n/locale-provider";
import { ProductReferenceCombobox } from "@/components/product-reference-combobox";
import { BarcodeCameraScanner } from "@/components/product/barcode-camera-scanner";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import type { ProductInput } from "@/lib/store/types";
import { groceryCategoryLabel } from "@/lib/grocery-localization";
import {
  possibleProductNameMatches, productMargin, validateProductDraft,
  type ProductError, type ProductField,
} from "@/lib/product-form-validation";
import { generateInternalBarcode, normalizeBarcode } from "@/lib/barcode";

function unitsForSector(sectorId: SectorId): string[] {
  if (sectorId === "pharmacy") {
    return ["pcs", "tablet", "capsule", "strip", "box", "bottle", "tube", "vial", "ampoule", "pack", "ml"];
  }
  if (sectorId === "grocery") {
    return ["pcs", "g", "kg", "ml", "L", "pack", "bottle", "tin", "bag", "box"];
  }
  if (sectorId === "textile") {
    return ["m", "yd", "roll", "pcs", "bundle", "kg"];
  }
  return ["pcs", "kg", "m", "box", "unit", "set"];
}

type FormState = ProductInput & {
  sectorCustom: Record<string, string>;
};

const emptyForm = (sectorId: SectorId = "grocery"): FormState => ({
  name: "",
  sku: "",
  category: sectorId === "grocery" ? "" : defaultCategoryForSector(sectorId),
  sectorId,
  condition: "new",
  buyPrice: 0,
  sellPrice: 0,
  stockQty: 0,
  reorderLevel: 5,
  unit: sectorId === "textile" ? "m" : "pcs",
  active: true,
  notes: "",
  sectorCustom: Object.fromEntries(
    Object.entries(emptyCustomFieldsForSector(sectorId)).map(([k, v]) => [k, String(v)]),
  ),
});

interface ProductFormProps {
  initial?: Product;
  products?: Product[];
  defaultSectorId?: SectorId;
  /** When set (provisioned shop), sector template and categories are fixed to this shop type. */
  lockedSectorId?: SectorId;
  onSubmit: (input: ProductInput) => void | Promise<void>;
  onCancel?: () => void;
  submitLabel?: string;
}

const fieldLabel = "text-[13px] font-semibold text-slate-600";
const inputClass =
  "mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-950 shadow-[0_1px_2px_rgba(15,23,42,0.025)] outline-none transition placeholder:text-slate-400 focus:border-teal-400 focus:ring-4 focus:ring-teal-100/70";
const sectionClass =
  "rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_26px_rgba(15,23,42,0.04)]";

export function ProductForm({
  initial,
  products = [],
  defaultSectorId = "grocery",
  lockedSectorId,
  onSubmit,
  onCancel,
  submitLabel,
}: ProductFormProps) {
  const { t, locale } = useLocale();
  const { canSeeFinancials } = useSubscription();
  const isSinhala = locale === "si";
  const [barcodeScannerOpen, setBarcodeScannerOpen] = useState(false);
  const shopSectorId = lockedSectorId ?? defaultSectorId;
  const [form, setForm] = useState<FormState>(() => {
    if (initial) {
      const sectorId = lockedSectorId ?? initial.sectorId;
      return {
        name: initial.name,
        sku: initial.sku ?? "",
        category: initial.category,
        sectorId,
        condition: initial.condition ?? "new",
        buyPrice: initial.buyPrice,
        sellPrice: initial.sellPrice,
        stockQty: initial.stockQty,
        reorderLevel: initial.reorderLevel ?? 5,
        unit: String(initial.customFields.unit ?? "pcs"),
        active: initial.active,
        notes: initial.notes ?? "",
        sectorCustom: customFieldsFromProduct({ ...initial, sectorId }),
      };
    }
    return emptyForm(shopSectorId);
  });
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(false);
  const submittingRef = useRef(false);
  const [categorySearch, setCategorySearch] = useState("");
  const units = useMemo(
    () => Array.from(new Set([
      ...unitsForSector(lockedSectorId ?? form.sectorId),
      form.unit,
    ].filter(Boolean))),
    [lockedSectorId, form.sectorId, form.unit],
  );
  const effectiveSectorId = lockedSectorId ?? form.sectorId;
  const conditionRelevant = effectiveSectorId !== "pharmacy" && effectiveSectorId !== "grocery";

  useEffect(() => {
    if (initial) return;
    const sectorId = lockedSectorId ?? defaultSectorId;
    setForm((current) => {
      if (current.sectorId === sectorId) {
        return current;
      }
      return emptyForm(sectorId);
    });
  }, [initial, lockedSectorId, defaultSectorId]);

  const categories = useMemo(
    () => categoriesForSector(lockedSectorId ?? form.sectorId).filter((category) =>
      (lockedSectorId ?? form.sectorId) !== "grocery" || category !== defaultCategoryForSector("grocery")),
    [lockedSectorId, form.sectorId],
  );
  const sectorFields = useMemo(() => sectorFormFields(form.sectorId), [form.sectorId]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const setSectorField = (key: string, value: string) =>
    setForm((f) => ({ ...f, sectorCustom: { ...f.sectorCustom, [key]: value } }));

  const handleSectorChange = (sectorId: SectorId) => {
    if (lockedSectorId) return;
    setForm((f) => ({
      ...f,
      sectorId,
      category: sectorId === "grocery" ? "" : defaultCategoryForSector(sectorId),
      condition: "new",
      sectorCustom: Object.fromEntries(
        Object.entries(emptyCustomFieldsForSector(sectorId)).map(([k, v]) => [k, String(v)]),
      ),
    }));
    setCategorySearch("");
  };

  const draft: ProductInput = { ...form, sectorId: effectiveSectorId, customFields: form.sectorCustom };
  const errors = validateProductDraft(draft, products, initial?.id, initial?.category);
  const matches = possibleProductNameMatches(form.name, products, initial?.id);
  const margin = canSeeFinancials ? productMargin(form.buyPrice, form.sellPrice) : null;
  const invalidCustomFields = sectorFields.filter((field) => field.type === "number" &&
    form.sectorCustom[field.key] !== "" && (!Number.isFinite(Number(form.sectorCustom[field.key])) || Number(form.sectorCustom[field.key]) < 0));
  const errorText: Record<ProductError, string> = locale === "si" ? {
    required: "මෙම අගය අවශ්‍යයි.", invalidCategory: "ලැයිස්තුවෙන් කාණ්ඩයක් තෝරන්න.",
    quantity:"ඒකකය සහ ප්‍රමාණය බලන්න. කැබලි පූර්ණ සංඛ්‍යා විය යුතුය.",
    nonNegative: "ශුන්‍ය හෝ ඊට වැඩි අගයක් ඇතුළත් කරන්න.", sellingPrice: "විකුණුම් මිල ශුන්‍යයට වඩා වැඩි විය යුතුය.",
    duplicateSku: "මෙම SKU වෙනත් භාණ්ඩයකට අයත්ය.", duplicateBarcode: "මෙම බාර්කෝඩ් වෙනත් භාණ්ඩයකට අයත්ය.",
  } : locale === "ta" ? {
    required: "இந்த மதிப்பு தேவை.", invalidCategory: "பட்டியலிலிருந்து ஒரு வகையைத் தேர்ந்தெடுக்கவும்.",
    quantity:"அளவு மற்றும் அலகைச் சரிபார்க்கவும். துண்டுகளுக்கு முழு எண்ணை இடவும்.",
    nonNegative: "பூஜ்ஜியம் அல்லது அதற்கு மேற்பட்ட மதிப்பை உள்ளிடவும்.", sellingPrice: "விற்பனை விலை பூஜ்ஜியத்தை விட அதிகமாக இருக்க வேண்டும்.",
    duplicateSku: "இந்த SKU வேறு பொருளுக்குச் சொந்தமானது.", duplicateBarcode: "இந்தப் பட்டைக் குறியீடு வேறு பொருளுக்குச் சொந்தமானது.",
  } : {
    required: "This field is required.", invalidCategory: "Choose a category from the list.",
    quantity:"Check the unit and quantity. Use whole numbers for pieces.",
    nonNegative: "Enter zero or a positive number.", sellingPrice: "An active grocery item needs a selling price above zero.",
    duplicateSku: "This SKU belongs to another product.", duplicateBarcode: "This barcode belongs to another product.",
  };
  const fieldError = (field: ProductField) => {
    const error = errors[field];
    return error && (attempted || error === "duplicateSku" || error === "duplicateBarcode")
      ? <span role="alert" className="mt-1 block text-xs font-semibold text-rose-700">{errorText[error]}</span> : null;
  };
  const categoryLabel = (category: string) => effectiveSectorId === "grocery" ? groceryCategoryLabel(category, locale) : category;
  const filteredCategories = categories.filter((category) =>
    category === form.category || [category, categoryLabel(category)].some((label) => label.toLowerCase().includes(categorySearch.trim().toLowerCase())));
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setAttempted(true);
    setSubmitError(false);
    if (Object.keys(errors).length || invalidCustomFields.length) return;
    const sectorId = lockedSectorId ?? form.sectorId;
    const { sectorCustom, ...rest } = form;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit({
      ...rest,
      name: rest.name.trim(),
      sku: rest.sku?.trim(),
      sectorId,
      category: rest.category,
      // Condition is meaningful for resale/asset sectors, not normal pharmacy
      // or grocery catalogue items. Keep the persisted invariant as `new`.
      condition: sectorId === "pharmacy" || sectorId === "grocery" ? "new" : rest.condition,
      customFields: sectorCustom,
      });
    } catch {
      setSubmitError(true);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const saveLabel = submitLabel ?? t("stock.save_item");
  const basicsTitle = isSinhala ? "භාණ්ඩ මූලික තොරතුරු" : "Item details";
  const basicsHint = isSinhala
    ? "භාණ්ඩය හඳුනාගැනීමට අවශ්‍ය මූලික තොරතුරු."
    : "The core information your team uses to find and sell this item.";
  const inventoryTitle = isSinhala ? "තොග සහ මිල" : "Inventory & pricing";
  const inventoryHint = isSinhala
    ? "තොග ප්‍රමාණය, මිල සහ අඩු තොග සීමාව පාලනය කරන්න."
    : "Control quantity, pricing and the low-stock threshold in one place.";
  const sectorTitle = isSinhala ? "අමතර භාණ්ඩ තොරතුරු" : "Additional item details";
  const sectorHint = isSinhala
    ? "ඔබේ ව්‍යාපාර වර්ගයට පමණක් අදාළ අමතර තොරතුරු."
    : "Additional identity and handling information used for this item.";
  const barcodeLabel = locale === "si" ? "බාර්කෝඩ්" : locale === "ta" ? "பார்கோடு" : "Barcode";
  const scanBarcodeLabel = locale === "si" ? "ස්කෑන් කරන්න" : locale === "ta" ? "ஸ்கேன் செய்" : "Scan";
  const barcodeHint = locale === "si"
    ? "එක් එක් භාණ්ඩය සහ පැකේජ ප්‍රමාණය සඳහා එක් වරක් ස්කෑන් කරන්න."
    : locale === "ta"
      ? "ஒவ்வொரு பொருள் மற்றும் பொதி அளவுக்கும் ஒருமுறை ஸ்கேன் செய்யவும்."
      : "Scan once for each product and pack size.";

  return (
    <form data-product-form="true" onSubmit={handleSubmit} noValidate className="space-y-5 pb-24">
      <section className={sectionClass}>
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold tracking-[-0.015em] text-slate-950">{basicsTitle}</h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">{basicsHint}</p>
          </div>
          <span className="rounded-full bg-teal-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-teal-700 ring-1 ring-inset ring-teal-100">
            {initial ? t("common.edit") : t("stock.add_new")}
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {!initial && lockedSectorId ? (
            <ProductReferenceCombobox
              label={t("stock.item_name")}
              value={form.name}
              autoFocus
              onChange={(value) => set("name", value)}
              onSelect={(suggestion) => {
                setForm((current) => ({
                  ...current,
                  name: suggestion.name,
                  sku: suggestion.sku ?? current.sku,
                  unit: suggestion.unit ?? current.unit,
                  category: suggestion.category && categoriesForSector(lockedSectorId ?? current.sectorId).includes(suggestion.category)
                    ? suggestion.category
                    : current.category,
                  sectorCustom: {
                    ...current.sectorCustom,
                    ...(suggestion.source ? { source: suggestion.source } : {}),
                    ...(suggestion.sourceUrl ? { sourceUrl: suggestion.sourceUrl } : {}),
                    ...(suggestion.packSize ? { packSize: suggestion.packSize } : {}),
                    ...(suggestion.brand ? { brand: suggestion.brand } : {}),
                    ...(suggestion.genericName ? { genericName: suggestion.genericName } : {}),
                    ...(suggestion.strength ? { strength: suggestion.strength } : {}),
                    ...(suggestion.dosageForm ? { dosageForm: suggestion.dosageForm } : {}),
                    ...(suggestion.manufacturer ? { manufacturer: suggestion.manufacturer } : {}),
                    ...(suggestion.manufacturingCountry ? { manufacturingCountry: suggestion.manufacturingCountry } : {}),
                    ...(suggestion.regulatoryRegistrationNumber ? { regulatoryRegistrationNumber: suggestion.regulatoryRegistrationNumber } : {}),
                    ...(suggestion.regulatorySource ? { regulatorySource: suggestion.regulatorySource } : {}),
                    ...(suggestion.regulatorySourceUrl ? { regulatorySourceUrl: suggestion.regulatorySourceUrl } : {}),
                  },
                }));
              }}
            />
          ) : (
            <label className="block sm:col-span-2">
              <span className={fieldLabel}>{t("stock.item_name")}</span>
              <input
                required
                autoFocus
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
                className={inputClass}
              />
            </label>
          )}
          {fieldError("name")}
          {matches.length > 0 && (
            <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 sm:col-span-2">
              {locale === "si" ? "මෙම නම ඇති භාණ්ඩයක් දැනටමත් ඇත. වෙනස් ප්‍රභේදයක් නම් ඉදිරියට යා හැක." :
                locale === "ta" ? "இதே பெயரில் பொருள் உள்ளது. வேறு வகையாக இருந்தால் தொடரலாம்." :
                  "An item with this name already exists. Continue only if this is a distinct variant."}
              {" "}{matches.slice(0, 3).map((p) => p.name).join(", ")}
            </p>
          )}

          <label className="block">
            <span className={fieldLabel}>{t("stock.sku")}</span>
            <input value={form.sku} onChange={(e) => set("sku", e.target.value)} className={inputClass} />
            {fieldError("sku")}
          </label>

          <div className="min-w-0">
            <label className="block">
              <span className={fieldLabel}>{t("stock.category")}</span>
              <input value={categorySearch} onChange={(e) => setCategorySearch(e.target.value)}
                placeholder={locale === "si" ? "කාණ්ඩ සොයන්න" : locale === "ta" ? "வகைகளைத் தேடவும்" : "Search categories"}
                className={inputClass} />
            </label>
            <select aria-label={t("stock.category")} value={form.category} onChange={(e) => set("category", e.target.value)} className={inputClass}>
              <option value="">{locale === "si" ? "කාණ්ඩයක් තෝරන්න" : locale === "ta" ? "ஒரு வகையைத் தேர்ந்தெடுக்கவும்" : "Select a category"}</option>
              {initial?.category && !categories.includes(initial.category) && <option value={initial.category}>{categoryLabel(initial.category)}</option>}
              {filteredCategories.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
            </select>
            {fieldError("category")}
          </div>

          {!lockedSectorId && (
            <label className="block">
              <span className={fieldLabel}>{t("stock.sector")}</span>
              <select value={form.sectorId} onChange={(e) => handleSectorChange(e.target.value as SectorId)} className={inputClass}>
                {sectors.map((s) => (
                  <option key={s.id} value={s.id}>{s.nameSi} / {s.nameEn}</option>
                ))}
              </select>
            </label>
          )}

          {conditionRelevant && (
            <label className="block">
              <span className={fieldLabel}>{t("stock.condition")}</span>
              <select
                value={form.condition ?? "new"}
                onChange={(e) => set("condition", e.target.value as ProductInput["condition"])}
                className={inputClass}
              >
                <option value="new">{t("stock.condition_new")}</option>
                <option value="used">{t("stock.condition_used")}</option>
              </select>
            </label>
          )}
        </div>
      </section>

      <section className={sectionClass}>
        <div className="mb-5">
          <h3 className="text-base font-semibold tracking-[-0.015em] text-slate-950">{inventoryTitle}</h3>
          <p className="mt-1 text-xs leading-5 text-slate-500">{inventoryHint}</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={fieldLabel}>{t("stock.unit")}</span>
            <select value={form.unit} onChange={(e) => set("unit", e.target.value)} className={inputClass}>
              {units.map((u) => <option key={u}>{u}</option>)}
            </select>
            {fieldError("unit")}
          </label>

          {canSeeFinancials && (
            <label className="block">
              <span className={fieldLabel}>{t("stock.buy_price")}</span>
              <input
                type="number"
                min={0}
                value={form.buyPrice || ""}
                onChange={(e) => set("buyPrice", Number(e.target.value))}
                className={inputClass}
              />
              {fieldError("buyPrice")}
            </label>
          )}

          <label className="block">
            <span className={fieldLabel}>{t("stock.sell_price")}</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={form.sellPrice || ""}
              onChange={(e) => set("sellPrice", Number(e.target.value))}
              className={inputClass}
            />
            {fieldError("sellPrice")}
          </label>

          <label className="block">
            <span className={fieldLabel}>{t("stock.current_qty")}</span>
            <input
              type="number"
              min={0}
              step="0.001"
              value={form.stockQty || ""}
              onChange={(e) => set("stockQty", Number(e.target.value))}
              className={inputClass}
            />
            {fieldError("stockQty")}
          </label>

          <label className="block">
            <span className={fieldLabel}>{t("stock.low_alert_at")}</span>
            <input
              type="number"
              min={0}
              step="0.001"
              value={form.reorderLevel ?? ""}
              onChange={(e) => set("reorderLevel", Number(e.target.value))}
              className={inputClass}
            />
            {fieldError("reorderLevel")}
          </label>

          {initial && (
            <label className="flex min-h-11 items-center gap-3 self-end rounded-xl border border-slate-200 bg-slate-50/80 px-3.5">
              <input
                type="checkbox"
                checked={form.active ?? true}
                onChange={(e) => set("active", e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-teal-600"
              />
              <span className="text-sm font-medium text-slate-700">{t("stock.active_item")}</span>
            </label>
          )}
        </div>
        {canSeeFinancials && (
          <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
            {margin
              ? (locale === "si" ? "දළ ලාභය / ආන්තිකය" : locale === "ta" ? "மொத்த இலாபம் / விளிம்பு" : "Gross profit / margin") +
                ` · Rs. ${margin.profit.toFixed(2)} / ${margin.margin.toFixed(1)}%`
              : locale === "si" ? "ලාභය ගණනයට ගැනුම් සහ විකුණුම් මිල අවශ්‍යයි." :
                locale === "ta" ? "இலாபத்தைக் கணக்கிட கொள்முதல் மற்றும் விற்பனை விலைகள் தேவை." :
                  "Enter purchase and selling prices to calculate gross profit and margin."}
          </p>
        )}
      </section>

      {submitError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
        {locale === "si" ? "භාණ්ඩය සුරැකිය නොහැක. නැවත උත්සාහ කරන්න." : locale === "ta" ? "பொருளைச் சேமிக்க முடியவில்லை. மீண்டும் முயலவும்." : "The item could not be saved. Please try again."}
      </p>}

      {sectorFields.length > 0 && (
        <section className={sectionClass}>
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold tracking-[-0.015em] text-slate-950">{sectorTitle}</h3>
              <p className="mt-1 text-xs leading-5 text-slate-500">{sectorHint}</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {sectorFields.map((field) =>
              field.key === "barcode" && effectiveSectorId === "grocery" ? (
                <div key={field.key} className="min-w-0">
                  <label htmlFor="product-barcode" className="block">
                    <span className={fieldLabel}>{barcodeLabel}</span>
                  </label>
                  <div className="mt-1.5 flex min-w-0 gap-2">
                    <input
                      id="product-barcode"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      value={form.sectorCustom[field.key] ?? ""}
                      placeholder="EAN / UPC"
                      onChange={(e) => setSectorField(field.key, e.target.value)}
                      className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-950 shadow-[0_1px_2px_rgba(15,23,42,0.025)] outline-none transition placeholder:text-slate-400 focus:border-teal-400 focus:ring-4 focus:ring-teal-100/70"
                    />
                    <button
                      type="button"
                      onClick={() => setBarcodeScannerOpen(true)}
                      className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-sm font-bold text-emerald-800 transition hover:border-emerald-300 hover:bg-emerald-100 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                      aria-label={scanBarcodeLabel}
                    >
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-4 w-4" stroke="currentColor" strokeWidth="1.8">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4 7V5a1 1 0 0 1 1-1h2m10 0h2a1 1 0 0 1 1 1v2M4 17v2a1 1 0 0 0 1 1h2m10 0h2a1 1 0 0 0 1-1v-2M8 8v8m3-8v8m3-8v8m3-8v8" />
                      </svg>
                      {scanBarcodeLabel}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean((form.sectorCustom[field.key] ?? "").trim())}
                      onClick={() => {
                        const existingCodes = products.flatMap((p) => {
                          const codes: string[] = [];
                          const bc = normalizeBarcode(p.customFields?.barcode);
                          if (bc) codes.push(bc);
                          if (p.sku?.trim()) codes.push(p.sku.trim());
                          return codes;
                        });
                        setSectorField(field.key, generateInternalBarcode(existingCodes));
                      }}
                      title={
                        (form.sectorCustom[field.key] ?? "").trim()
                          ? (locale === "si" ? "පවතින බාර්කෝඩ් ඉවත් කර නව කේතයක් සාදන්න" : locale === "ta" ? "புதிய குறியீடு உருவாக்க தற்போதையதை அழிக்கவும்" : "Clear existing barcode first to generate an internal EAN-13")
                          : (locale === "si" ? "අභ්‍යන්තර EAN-13 බාර්කෝඩ් සාදන්න" : locale === "ta" ? "உள் EAN-13 பார்கோடு உருவாக்கு" : "Generate unique internal EAN-13 barcode")
                      }
                      className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-teal-200 bg-teal-50 px-3 text-xs font-bold text-teal-800 transition hover:border-teal-300 hover:bg-teal-100 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {locale === "si" ? "සාදන්න" : locale === "ta" ? "உருவாக்கு" : "Generate"}
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs leading-5 text-slate-500">{barcodeHint}</p>
                  {fieldError("barcode")}
                </div>
              ) : field.type === "boolean" ? (
                <label key={field.key} className="flex min-h-11 items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={form.sectorCustom[field.key] === "true"}
                    onChange={(e) => setSectorField(field.key, e.target.checked ? "true" : "false")}
                    className="h-4 w-4 rounded border-slate-300 accent-teal-600"
                  />
                  <span className="text-sm font-medium text-slate-700">{isSinhala ? field.labelSi : field.labelEn}</span>
                </label>
              ) : (
                <label key={field.key} className="block">
                  <span className={fieldLabel}>{isSinhala ? field.labelSi : field.labelEn}</span>
                  <input
                    type={field.type === "number" ? "number" : field.type}
                    min={field.type === "number" ? 0 : undefined}
                    value={form.sectorCustom[field.key] ?? ""}
                    placeholder={field.placeholder}
                    onChange={(e) => setSectorField(field.key, e.target.value)}
                    className={inputClass}
                  />
                  {field.type === "number" && attempted && invalidCustomFields.some((f) => f.key === field.key) &&
                    <span role="alert" className="mt-1 block text-xs font-semibold text-rose-700">{errorText.nonNegative}</span>}
                </label>
              ),
            )}
          </div>
        </section>
      )}

      <section className={sectionClass}>
        <label className="block">
          <span className={fieldLabel}>{t("stock.notes")}</span>
          <textarea
            value={form.notes ?? ""}
            onChange={(e) => set("notes", e.target.value)}
            rows={3}
            className={`${inputClass} resize-none`}
          />
        </label>
      </section>

      {barcodeScannerOpen && (
        <BarcodeCameraScanner
          locale={locale}
          onDetected={(value) => {
            setSectorField("barcode", value);
            setBarcodeScannerOpen(false);
          }}
          onClose={() => setBarcodeScannerOpen(false)}
        />
      )}

      <div className="sticky bottom-[-1.25rem] z-20 -mx-5 -mb-5 flex items-center justify-between gap-3 border-t border-slate-200/80 bg-white/96 px-5 py-4 shadow-[0_-12px_30px_rgba(15,23,42,0.055)] backdrop-blur-xl">
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
          >
            {t("common.cancel")}
          </button>
        ) : <span />}
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-teal-600 px-5 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(13,148,136,0.2)] transition hover:bg-teal-700 hover:shadow-[0_10px_24px_rgba(13,148,136,0.24)]"
        >
          {saveLabel}
        </button>
      </div>
    </form>
  );
}
