"use client";

import { useMemo, useState } from "react";
import { Dialog } from "@/components/ui/overlay";
import { reviewCatalogueIntegrity, type IntegrityKind } from "@/lib/catalogue-integrity";
import { useLocale } from "@/lib/i18n/locale-provider";
import { productPackageDescription, productSellingUnit } from "@/lib/product-units";
import type { Product } from "@/lib/types";

const copy = {
  en: {
    title: "Catalogue integrity review", description: "Review identifiers and possible product inconsistencies. No records are changed automatically.",
    confirmed: "Confirmed identifier collision", possible: "Possible issue", information: "Information",
    all: "All findings", search: "Search products or identifiers", empty: "No findings match this view.",
    edit: "Edit item", inactive: "Inactive", more: "Show more", note: "A shared identifier needs review. Matching names can be legitimate variants.",
    kinds: { barcode: "Duplicate barcode", sku: "Duplicate SKU", name: "Matching product names", missing: "Missing identifiers", package: "Package size differs from name", variant: "Conflicting variant details" },
  },
  si: {
    title: "නාමාවලි දත්ත පරීක්ෂාව", description: "හඳුනාගැනීම් සහ භාණ්ඩ අතර විය හැකි නොගැළපීම් පරීක්ෂා කරන්න. වාර්තා ස්වයංක්‍රීයව වෙනස් නොවේ.",
    confirmed: "තහවුරු කළ හඳුනාගැනීමේ ගැටුම", possible: "විය හැකි ගැටලුවක්", information: "තොරතුරු",
    all: "සියලු සොයාගැනීම්", search: "භාණ්ඩ හෝ හඳුනාගැනීම් සොයන්න", empty: "මෙම දර්ශනයට ගැළපෙන ප්‍රතිඵල නැත.",
    edit: "භාණ්ඩය සංස්කරණය", inactive: "අක්‍රිය", more: "තවත් පෙන්වන්න", note: "එකම හඳුනාගැනීමක් පරීක්ෂා කළ යුතුය. එකම නම ඇති භාණ්ඩ වෙනස් ප්‍රභේද විය හැක.",
    kinds: { barcode: "අනුපිටපත් තීරු කේතය", sku: "අනුපිටපත් SKU", name: "සමාන භාණ්ඩ නම්", missing: "හඳුනාගැනීම් අස්ථානගතයි", package: "ඇසුරුම් ප්‍රමාණය නමට නොගැළපේ", variant: "ප්‍රභේද විස්තර නොගැළපේ" },
  },
  ta: {
    title: "பட்டியல் ஒருமைப்பாட்டு ஆய்வு", description: "அடையாளங்களையும் பொருள் முரண்பாடுகளையும் ஆய்வு செய்யவும். பதிவுகள் தானாக மாறாது.",
    confirmed: "உறுதியான அடையாள முரண்பாடு", possible: "சாத்தியமான சிக்கல்", information: "தகவல்",
    all: "அனைத்து முடிவுகள்", search: "பொருட்கள் அல்லது அடையாளங்களைத் தேடவும்", empty: "இந்தக் காட்சிக்குப் பொருந்தும் முடிவுகள் இல்லை.",
    edit: "பொருளைத் திருத்து", inactive: "செயலற்றது", more: "மேலும் காட்டு", note: "பகிரப்பட்ட அடையாளத்தை ஆய்வு செய்ய வேண்டும். ஒரே பெயரில் வெவ்வேறு வகைகள் இருக்கலாம்.",
    kinds: { barcode: "நகல் பட்டைக் குறியீடு", sku: "நகல் SKU", name: "ஒரே பொருள் பெயர்கள்", missing: "அடையாளங்கள் இல்லை", package: "பொதி அளவு பெயருடன் பொருந்தவில்லை", variant: "வகை விவரங்கள் முரண்படுகின்றன" },
  },
} satisfies Record<string, { title: string; description: string; confirmed: string; possible: string; information: string; all: string; search: string; empty: string; edit: string; inactive: string; more: string; note: string; kinds: Record<IntegrityKind, string> }>;

export function CatalogueIntegrityReview({ open, onClose, products, onEdit }: {
  open: boolean;
  onClose: () => void;
  products: Product[];
  onEdit: (product: Product) => void;
}) {
  const { locale } = useLocale();
  const c = copy[locale];
  const [filter, setFilter] = useState<"all" | "confirmed" | "possible" | "information">("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(40);
  const issues = useMemo(() => open ? reviewCatalogueIntegrity(products) : [], [open, products]);
  const search = query.trim().toLowerCase();
  const visible = issues.filter((issue) => (filter === "all" || issue.severity === filter) &&
    (!search || [issue.value, ...issue.products.flatMap((p) => [p.name, p.sku ?? "", String(p.customFields.barcode ?? "")])].some((value) => value.toLowerCase().includes(search))));

  function close() {
    setFilter("all");
    setQuery("");
    setLimit(40);
    onClose();
  }

  return <Dialog open={open} onClose={close} title={c.title} description={c.description} size="lg">
    <div className="min-h-0 space-y-4 overflow-y-auto p-5">
      <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">{c.note}</p>
      <div className="flex flex-wrap gap-2">
        {(["all", "confirmed", "possible", "information"] as const).map((key) => {
          const count = key === "all" ? issues.length : issues.filter((i) => i.severity === key).length;
          return <button key={key} type="button" aria-pressed={filter === key} onClick={() => { setFilter(key); setLimit(40); }}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold ${filter === key ? "border-teal-600 bg-teal-50 text-teal-800" : "border-slate-200 bg-white text-slate-700"}`}>
            {c[key]} · {count}
          </button>;
        })}
      </div>
      <input type="search" aria-label={c.search} placeholder={c.search} value={query}
        onChange={(event) => { setQuery(event.target.value); setLimit(40); }}
        className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-teal-500" />
      {!visible.length && <p role="status" className="text-sm text-slate-600">{c.empty}</p>}
      {visible.slice(0, limit).map((issue) => <article key={issue.key} className="space-y-2 rounded-xl border border-slate-200 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">{c.kinds[issue.kind]}</h3>
          <span className={`rounded-full px-2 py-1 text-xs font-semibold ${issue.severity === "confirmed" ? "bg-rose-50 text-rose-800" : issue.severity === "possible" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-700"}`}>{c[issue.severity]}</span>
        </div>
        <p className="break-all font-mono text-xs text-slate-600">{issue.value}</p>
        {issue.products.map((product) => <div key={product.id} className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2">
          <div className="min-w-0">
            <p className="break-words text-sm font-semibold text-slate-900">{product.name} {!product.active && <span className="text-xs text-slate-500">· {c.inactive}</span>}</p>
            <p className="break-all text-xs text-slate-500">{product.sku || "—"} · {String(product.customFields.barcode || "—")}</p>
            {(issue.kind === "variant" || issue.kind === "package") && <p className="break-words text-xs text-slate-600">
              {[productSellingUnit(product), productPackageDescription(product), product.customFields.brand, product.customFields.model,
                product.customFields.strength, product.customFields.size, product.customFields.color].filter(Boolean).join(" · ")}
            </p>}
          </div>
          <button type="button" onClick={() => { close(); onEdit(product); }}
            className="shrink-0 rounded-lg border border-teal-200 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50">{c.edit}</button>
        </div>)}
      </article>)}
      {visible.length > limit && <button type="button" onClick={() => setLimit((n) => n + 40)}
        className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-teal-800">{c.more}</button>}
    </div>
  </Dialog>;
}
