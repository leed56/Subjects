"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BarcodeCameraScanner } from "@/components/product/barcode-camera-scanner";
import { useHardwareBarcodeScanner } from "@/hooks/use-hardware-barcode-scanner";
import { GroceryProductArt, lookupGroceryProductByBarcode } from "@/components/sales/grocery-product-art";
import { Drawer } from "@/components/ui/overlay";
import { formatLkr } from "@/lib/format";
import { groceryProductLabel, groceryUnitLabel } from "@/lib/grocery-localization";
import { useLocale } from "@/lib/i18n/locale-provider";
import { defaultCategoryForSector } from "@/lib/sectors";
import { createBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { ProductInput } from "@/lib/store/types";
import type { Product, SectorId } from "@/lib/types";

export type GrnDraftLine = {
  key: string;
  productId: string | null;
  barcode: string;
  name: string;
  category: string;
  unit: string;
  currentStock: number;
  qty: number;
  buyPrice: number;
  sellPrice: number;
  expiryDate: string;
  imageUrl?: string;
  isNew: boolean;
};

type StoredGrnDraft = {
  supplierName: string;
  invoiceRef: string;
  expectedTotal: string;
  lines: GrnDraftLine[];
};

const draftStorageKey = (orgId?: string | null) =>
  `lakbiz-grn-draft:${orgId || "local"}`;

export function readGrnDraftCount(orgId?: string | null): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = localStorage.getItem(draftStorageKey(orgId));
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as Partial<StoredGrnDraft>;
    return Array.isArray(parsed.lines) ? parsed.lines.length : 0;
  } catch {
    return 0;
  }
}

type Props = {
  open: boolean;
  onClose: () => void;
  organizationId?: string | null;
  products: Product[];
  sector: SectorId;
  canSeeFinancials: boolean;
  onDraftCountChange?: (count: number) => void;
  onSaveProduct: (input: ProductInput, existingId?: string) => Promise<{ ok: boolean; error?: string }>;
  onStockIn: (productId: string, qty: number, note?: string) => Promise<{ ok: boolean; error?: string }>;
  onSuccessToast: (title: string, description?: string) => void;
  onErrorToast: (title: string, description?: string) => void;
};

export function ReceivingBasketSheet({
  open,
  onClose,
  organizationId,
  products,
  sector,
  canSeeFinancials,
  onDraftCountChange,
  onSaveProduct,
  onStockIn,
  onSuccessToast,
  onErrorToast,
}: Props) {
  const { locale, t } = useLocale();
  const isGrocery = sector === "grocery";
  const [supplierName, setSupplierName] = useState("");
  const [invoiceRef, setInvoiceRef] = useState("");
  const [expectedTotal, setExpectedTotal] = useState("");
  const [lines, setLines] = useState<GrnDraftLine[]>([]);
  const [scanInput, setScanInput] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [posting, setPosting] = useState(false);
  const [postProgress, setPostProgress] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const hydratedRef = useRef(false);
  const scanInputRef = useRef<HTMLInputElement>(null);

  const copy = useMemo(() => {
    if (locale === "si") {
      return {
        title: "සැපයුම්කරු තොග භාරගැනීම (GRN)",
        desc: "සියලුම පෙට්ටි ස්කෑන් කර, මිල සහ කල් ඉකුත් දින පරීක්ෂා කර, සැපයුම්කරු බිල්පතේ එකතුව සමඟ ගැලපීමෙන් පසු එකවර තොගයට ඇතුළත් කරන්න.",
        supplier: "සැපයුම්කරු / බෙදාහරින්නා",
        invoiceRef: "සැපයුම්කරු බිල් අංකය",
        expectedTotal: "බිල්පතේ මුළු මුදල (පරීක්ෂාවට)",
        scanPlaceholder: "තීරු කේතය ස්කෑන් කරන්න හෝ ටයිප් කර Enter ඔබන්න...",
        cameraBtn: "කැමරාව",
        addBtn: "එක් කරන්න",
        emptyTitle: "භාණ්ඩ තවම ස්කෑන් කර නැත",
        emptyHint: "කැමරාවෙන් හෝ USB ස්කෑනරයෙන් තොග පෙට්ටි ස්කෑන් කරන්න. ඔබ පිටුවෙන් ඉවත් වුවද මෙම කෙටුම්පත ස්වයංක්‍රීයව සුරැකේ.",
        newTag: "නව භාණ්ඩය",
        qty: "ප්‍රමාණය",
        buy: "ගැනුම් මිල",
        sell: "විකුණුම් (MRP)",
        expiry: "කල් ඉකුත් දිනය",
        totalLines: "භාණ්ඩ වර්ග",
        totalUnits: "මුළු ඒකක",
        calcCost: "ගණනය කළ පිරිවැය",
        matched: "බිල්පත හරියටම ගැලපේ",
        diff: "වෙනස",
        clearDraft: "කෙටුම්පත හිස් කරන්න",
        postAll: "සියල්ල තොගයට ඇතුළත් කරන්න",
        posting: "ඇතුළත් කරමින්...",
        postedToast: "තොග භාරගැනීම සම්පූර්ණයි",
        invalidLine: "සෑම භාණ්ඩයකම නම, ප්‍රමාණය (> 0) සහ විකුණුම් මිල (> 0) පුරවන්න.",
      };
    }
    if (locale === "ta") {
      return {
        title: "விநியோகஸ்தர் சரக்கு பெறுதல் (GRN)",
        desc: "அனைத்து பெட்டிகளையும் ஸ்கேன் செய்து, விலை மற்றும் காலாவதி தேதியைச் சரிபார்த்து, பில் மொத்தத்துடன் ஒப்பிட்ட பிறகு ஒரே நேரத்தில் சரக்கில் சேர்க்கவும்.",
        supplier: "விநியோகஸ்தர் பெயர்",
        invoiceRef: "விநியோகஸ்தர் பில் எண்",
        expectedTotal: "அச்சிட்ட பில் மொத்தம் (சரிபார்க்க)",
        scanPlaceholder: "பார்கோடை ஸ்கேன் செய்க அல்லது தட்டச்சு செய்து Enter அழுத்தவும்...",
        cameraBtn: "கேமரா",
        addBtn: "சேர்",
        emptyTitle: "இன்னும் பொருட்கள் ஸ்கேன் செய்யப்படவில்லை",
        emptyHint: "கேமரா அல்லது USB ஸ்கேனரால் ஸ்கேன் செய்யவும். நீங்கள் வெளியேறினாலும் இந்த வரைவு தானாகச் சேமிக்கப்படும்.",
        newTag: "புதிய பொருள்",
        qty: "அளவு",
        buy: "கொள்முதல்",
        sell: "விற்பனை (MRP)",
        expiry: "காலாவதி தேதி",
        totalLines: "பொருட்கள்",
        totalUnits: "மொத்த அலகுகள்",
        calcCost: "கணக்கிட்ட செலவு",
        matched: "பில் தொகை சரியாகப் பொருந்துகிறது",
        diff: "வேறுபாடு",
        clearDraft: "வரைவை அழி",
        postAll: "அனைத்தையும் சரக்கில் சேர்",
        posting: "சேமிக்கிறது...",
        postedToast: "சரக்கு பெறுதல் முடிந்தது",
        invalidLine: "ஒவ்வொரு பொருளுக்கும் பெயர், அளவு (> 0), மற்றும் விற்பனை விலை (> 0) உள்ளிடவும்.",
      };
    }
    return {
      title: "Receive Supplier Delivery (GRN)",
      desc: "Scan all delivered cartons, check cost & MRP updates, verify the total against the supplier's printed bill, and post everything to Stock in one tap.",
      supplier: "Supplier / Distributor",
      invoiceRef: "Supplier invoice #",
      expectedTotal: "Printed bill total (optional check)",
      scanPlaceholder: "Scan barcode or type code and press Enter…",
      cameraBtn: "Camera",
      addBtn: "Add",
      emptyTitle: "No cartons scanned yet",
      emptyHint: "Scan with your phone camera or USB/Bluetooth gun. This receiving draft auto-saves so you can pause to serve a customer anytime.",
      newTag: "New item",
      qty: "Qty",
      buy: "Buy cost",
      sell: "Sell (MRP)",
      expiry: "Expiry date",
      totalLines: "Items",
      totalUnits: "Total units",
      calcCost: "Calculated cost",
      matched: "Matches printed bill",
      diff: "Difference",
      clearDraft: "Clear draft",
      postAll: "Post All to Stock",
      posting: "Posting…",
      postedToast: "Delivery posted to Stock",
      invalidLine: "Ensure every row has a name, quantity > 0, and sell price > 0.",
    };
  }, [locale]);

  // Hydrate saved draft once per org
  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftStorageKey(organizationId));
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredGrnDraft>;
        setSupplierName(typeof parsed.supplierName === "string" ? parsed.supplierName : "");
        setInvoiceRef(typeof parsed.invoiceRef === "string" ? parsed.invoiceRef : "");
        setExpectedTotal(typeof parsed.expectedTotal === "string" ? parsed.expectedTotal : "");
        setLines(Array.isArray(parsed.lines) ? parsed.lines : []);
      }
    } catch {
      // Ignore corrupt local draft.
    } finally {
      hydratedRef.current = true;
    }
  }, [organizationId]);

  // Auto-save draft changes
  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      if (lines.length === 0 && !supplierName && !invoiceRef && !expectedTotal) {
        localStorage.removeItem(draftStorageKey(organizationId));
      } else {
        localStorage.setItem(
          draftStorageKey(organizationId),
          JSON.stringify({ supplierName, invoiceRef, expectedTotal, lines }),
        );
      }
    } catch {
      // Ignore quota errors.
    }
    onDraftCountChange?.(lines.length);
  }, [organizationId, supplierName, invoiceRef, expectedTotal, lines, onDraftCountChange]);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => scanInputRef.current?.focus(), 80);
    } else {
      setCameraOpen(false);
    }
  }, [open]);

  useHardwareBarcodeScanner({
    enabled: open && !cameraOpen,
    onScan: (code) => {
      void addScannedCode(code);
    },
  });

  const addScannedCode = async (raw: string) => {
    const code = raw.trim();
    if (!code) return;
    setErrorMsg("");
    setScanInput("");
    setCameraOpen(false);

    const normalized = code.toLowerCase();
    // If already in the receiving basket, bump qty by +1 and move to top
    const existingIdx = lines.findIndex(
      (l) => l.barcode.trim().toLowerCase() === normalized,
    );
    if (existingIdx !== -1) {
      setLines((current) => {
        const target = current[existingIdx];
        const updated = { ...target, qty: Math.round((target.qty + 1) * 1000) / 1000 };
        return [updated, ...current.filter((_, idx) => idx !== existingIdx)];
      });
      return;
    }

    // Look up in local shop catalogue
    let found = products.find(
      (p) =>
        (p.sku ?? "").trim().toLowerCase() === normalized ||
        String(p.customFields.barcode ?? "").trim().toLowerCase() === normalized,
    );

    // Cloud check if not found locally (multi-device duplicate guard)
    if (!found && organizationId && isSupabaseConfigured()) {
      const supabase = createBrowserClient();
      if (supabase) {
        try {
          const { data: remoteRow } = await supabase
            .from("products")
            .select("id, name, sku, category, sector_id, condition, buy_price, sell_price, stock_qty, reorder_level, active, notes, custom_fields, unit")
            .eq("organization_id", organizationId)
            .eq("sku", code)
            .maybeSingle();
          if (remoteRow?.id) {
            const cf = (remoteRow.custom_fields && typeof remoteRow.custom_fields === "object"
              ? { ...(remoteRow.custom_fields as Record<string, string | number>) }
              : {}) as Record<string, string | number>;
            if (remoteRow.unit) cf.unit = String(remoteRow.unit);
            found = {
              id: String(remoteRow.id),
              name: String(remoteRow.name ?? code),
              sku: remoteRow.sku ? String(remoteRow.sku) : code,
              category: String(remoteRow.category ?? defaultCategoryForSector(sector)),
              sectorId: (remoteRow.sector_id as SectorId) ?? sector,
              condition: remoteRow.condition === "used" ? "used" : "new",
              buyPrice: Number(remoteRow.buy_price ?? 0),
              sellPrice: Number(remoteRow.sell_price ?? 0),
              stockQty: Number(remoteRow.stock_qty ?? 0),
              reorderLevel: remoteRow.reorder_level != null ? Number(remoteRow.reorder_level) : undefined,
              active: remoteRow.active !== false,
              notes: remoteRow.notes ? String(remoteRow.notes) : undefined,
              customFields: cf,
            };
          }
        } catch {
          // Proceed as new item if cloud check fails.
        }
      }
    }

    if (found) {
      const nextLine: GrnDraftLine = {
        key: `${found.id}-${Date.now()}`,
        productId: found.id,
        barcode: code,
        name: found.name,
        category: found.category || defaultCategoryForSector(sector),
        unit: String(found.customFields.unit ?? "pcs"),
        currentStock: found.stockQty,
        qty: 1,
        buyPrice: found.buyPrice,
        sellPrice: found.sellPrice,
        expiryDate: typeof found.customFields.expiryDate === "string" ? found.customFields.expiryDate : "",
        imageUrl: typeof found.customFields.imageUrl === "string" ? found.customFields.imageUrl : undefined,
        isNew: false,
      };
      setLines((current) => [nextLine, ...current]);
      return;
    }

    const catalogHit = isGrocery ? lookupGroceryProductByBarcode(code) : null;
    const newLine: GrnDraftLine = {
      key: `new-${code}-${Date.now()}`,
      productId: null,
      barcode: code,
      name: catalogHit?.suggestedName ?? "",
      category: defaultCategoryForSector(sector),
      unit: "pcs",
      currentStock: 0,
      qty: 1,
      buyPrice: 0,
      sellPrice: 0,
      expiryDate: "",
      imageUrl: catalogHit?.imageUrl,
      isNew: true,
    };
    setLines((current) => [newLine, ...current]);
  };

  const updateLine = (key: string, patch: Partial<GrnDraftLine>) => {
    setLines((current) => current.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const removeLine = (key: string) => {
    setLines((current) => current.filter((l) => l.key !== key));
  };

  const totalUnits = lines.reduce((s, l) => s + (Number(l.qty) || 0), 0);
  const totalCost = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.buyPrice) || 0), 0);
  const expectedNum = expectedTotal.trim() === "" ? null : Number(expectedTotal);
  const costVariance = expectedNum !== null && Number.isFinite(expectedNum) ? totalCost - expectedNum : null;

  const handlePostAll = async () => {
    if (posting || lines.length === 0) return;
    setErrorMsg("");

    const invalid = lines.find(
      (l) => !l.name.trim() || !Number.isFinite(l.qty) || l.qty <= 0 || !Number.isFinite(l.sellPrice) || l.sellPrice <= 0,
    );
    if (invalid) {
      setErrorMsg(copy.invalidLine);
      return;
    }

    setPosting(true);
    let postedCount = 0;
    const totalToPost = lines.length;
    const remaining = [...lines];

    try {
      for (const line of [...lines]) {
        setPostProgress(`${postedCount + 1} / ${totalToPost}`);
        const noteParts = ["Purchase / GRN"];
        if (supplierName.trim()) noteParts.push(supplierName.trim());
        if (invoiceRef.trim()) noteParts.push(`Inv ${invoiceRef.trim()}`);
        if (line.expiryDate.trim()) noteParts.push(`Exp ${line.expiryDate.trim()}`);
        const grnNote = noteParts.join(" · ");

        if (!line.isNew && line.productId) {
          const existing = products.find((p) => p.id === line.productId);
          const prevExpiry = existing && typeof existing.customFields.expiryDate === "string" ? existing.customFields.expiryDate : "";
          const nextBuy = canSeeFinancials ? line.buyPrice : (existing?.buyPrice ?? line.buyPrice);
          const metaChanged =
            !existing ||
            line.name.trim() !== existing.name ||
            nextBuy !== existing.buyPrice ||
            line.sellPrice !== existing.sellPrice ||
            line.expiryDate.trim() !== prevExpiry ||
            !existing.active;

          if (metaChanged) {
            const nextCustom: Record<string, string | number> = {
              ...(existing?.customFields ?? {}),
              unit: line.unit,
              barcode: line.barcode,
            };
            if (line.expiryDate.trim()) nextCustom.expiryDate = line.expiryDate.trim();
            const upd = await onSaveProduct(
              {
                name: line.name.trim(),
                sku: existing?.sku ?? line.barcode,
                category: existing?.category ?? line.category,
                sectorId: existing?.sectorId ?? sector,
                condition: existing?.condition ?? "new",
                buyPrice: nextBuy,
                sellPrice: line.sellPrice,
                stockQty: existing?.stockQty ?? line.currentStock,
                reorderLevel: existing?.reorderLevel ?? 5,
                unit: line.unit,
                active: true,
                notes: existing?.notes,
                customFields: nextCustom,
              },
              line.productId,
            );
            if (!upd.ok) {
              setErrorMsg(upd.error ?? t("common.save_failed"));
              setLines(remaining);
              return;
            }
          }

          const stockRes = await onStockIn(line.productId, line.qty, grnNote);
          if (!stockRes.ok) {
            setErrorMsg(stockRes.error ?? t("common.save_failed"));
            setLines(remaining);
            return;
          }
        } else {
          const customFields: Record<string, string | number> = {
            unit: line.unit,
            barcode: line.barcode,
          };
          if (line.expiryDate.trim()) customFields.expiryDate = line.expiryDate.trim();
          if (line.imageUrl) customFields.imageUrl = line.imageUrl;
          const createRes = await onSaveProduct({
            name: line.name.trim(),
            sku: line.barcode,
            category: line.category,
            sectorId: sector,
            condition: "new",
            buyPrice: canSeeFinancials ? line.buyPrice : 0,
            sellPrice: line.sellPrice,
            stockQty: line.qty,
            reorderLevel: 5,
            unit: line.unit,
            active: true,
            notes: grnNote,
            customFields,
          });
          if (!createRes.ok) {
            setErrorMsg(createRes.error ?? t("common.save_failed"));
            setLines(remaining);
            return;
          }
        }

        postedCount += 1;
        const idx = remaining.findIndex((r) => r.key === line.key);
        if (idx !== -1) remaining.splice(idx, 1);
        setLines([...remaining]);
      }

      setSupplierName("");
      setInvoiceRef("");
      setExpectedTotal("");
      onSuccessToast(copy.postedToast, `${postedCount} ${copy.totalLines} · ${totalUnits} ${copy.totalUnits}`);
      onClose();
    } catch (err) {
      onErrorToast(t("common.save_failed"), err instanceof Error ? err.message : undefined);
    } finally {
      setPosting(false);
      setPostProgress("");
    }
  };

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title={copy.title}
        description={copy.desc}
      >
        <div className="space-y-4 pb-6">
          {/* Supplier metadata & invoice check */}
          <div className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-3">
            <label className="block text-xs font-semibold text-slate-600">
              {copy.supplier}
              <input
                type="text"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="Maliban / Unilever"
                className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-teal-400"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              {copy.invoiceRef}
              <input
                type="text"
                value={invoiceRef}
                onChange={(e) => setInvoiceRef(e.target.value)}
                placeholder="INV-1042"
                className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-teal-400"
              />
            </label>
            {canSeeFinancials && (
              <label className="block text-xs font-semibold text-slate-600">
                {copy.expectedTotal}
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={expectedTotal}
                  onChange={(e) => setExpectedTotal(e.target.value)}
                  placeholder="0.00"
                  className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-right font-mono text-sm font-bold text-slate-900 outline-none focus:border-teal-400"
                />
              </label>
            )}
          </div>

          {/* Scan bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void addScannedCode(scanInput);
            }}
            className="flex gap-2"
          >
            <input
              ref={scanInputRef}
              type="text"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder={copy.scanPlaceholder}
              className="min-h-11 flex-1 rounded-xl border border-teal-200 bg-white px-3.5 text-sm font-semibold text-slate-950 outline-none focus:border-teal-500 focus:ring-4 focus:ring-teal-100"
            />
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 text-sm font-bold text-teal-800 hover:bg-teal-100"
            >
              {copy.cameraBtn}
            </button>
            <button
              type="submit"
              disabled={!scanInput.trim()}
              className="min-h-11 shrink-0 rounded-xl bg-slate-900 px-3.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              {copy.addBtn}
            </button>
          </form>

          {/* Running summary & supplier bill verification */}
          {lines.length > 0 && (
            <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex gap-4 text-xs font-bold text-slate-700">
                  <span>{copy.totalLines}: <strong className="font-mono text-slate-950">{lines.length}</strong></span>
                  <span>{copy.totalUnits}: <strong className="font-mono text-slate-950">{totalUnits}</strong></span>
                </div>
                {canSeeFinancials && (
                  <div className="text-right">
                    <span className="text-[11px] font-semibold text-slate-500">{copy.calcCost}: </span>
                    <span className="font-mono text-base font-black text-emerald-900">{formatLkr(totalCost)}</span>
                  </div>
                )}
              </div>
              {canSeeFinancials && costVariance !== null && (
                <div className={`mt-2 rounded-xl px-3 py-1.5 text-xs font-bold ${
                  Math.abs(costVariance) < 0.01
                    ? "bg-emerald-100 text-emerald-900"
                    : "bg-amber-100 text-amber-900"
                }`}>
                  {Math.abs(costVariance) < 0.01
                    ? `✓ ${copy.matched}`
                    : `${copy.diff}: ${costVariance > 0 ? "+" : ""}${formatLkr(costVariance)}`}
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800">
              {errorMsg}
            </p>
          )}

          {/* Scanned items list */}
          {lines.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center">
              <p className="text-sm font-bold text-slate-800">{copy.emptyTitle}</p>
              <p className="mt-1.5 text-xs leading-5 text-slate-500">{copy.emptyHint}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {lines.map((line) => {
                const marginWarn = canSeeFinancials && line.buyPrice > 0 && line.sellPrice > 0 && line.sellPrice <= line.buyPrice;
                return (
                  <article key={line.key} className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
                    <div className="flex items-start gap-3">
                      <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-slate-50 p-1">
                        <GroceryProductArt
                          name={line.name || line.barcode}
                          sku={line.barcode}
                          barcode={line.barcode}
                          imageUrl={line.imageUrl}
                          category={line.category}
                          className="h-full w-full"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold text-slate-500">{line.barcode}</span>
                          {line.isNew && (
                            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                              {copy.newTag}
                            </span>
                          )}
                          {!line.isNew && (
                            <span className="text-[11px] text-slate-400">
                              ({line.currentStock} → {line.currentStock + (Number(line.qty) || 0)} {groceryUnitLabel(line.unit, locale)})
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={line.name}
                          onChange={(e) => updateLine(line.key, { name: e.target.value })}
                          placeholder={isGrocery ? groceryProductLabel({ name: line.barcode, sku: line.barcode }, locale) : "Product name"}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-sm font-bold text-slate-950 outline-none focus:border-teal-400 focus:bg-white"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => removeLine(line.key)}
                        aria-label="Remove line"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-base font-bold text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        ×
                      </button>
                    </div>

                    <div className={`mt-3 grid gap-2 ${canSeeFinancials ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3"}`}>
                      <label className="text-[11px] font-semibold text-slate-500">
                        {copy.qty}
                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          value={line.qty}
                          onChange={(e) => updateLine(line.key, { qty: Math.max(0, Number(e.target.value)) })}
                          className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-center font-mono text-sm font-bold text-slate-900 outline-none focus:border-teal-400"
                        />
                      </label>
                      {canSeeFinancials && (
                        <label className="text-[11px] font-semibold text-slate-500">
                          {copy.buy}
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={line.buyPrice}
                            onChange={(e) => updateLine(line.key, { buyPrice: Math.max(0, Number(e.target.value)) })}
                            className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-sm font-bold text-slate-900 outline-none focus:border-teal-400"
                          />
                        </label>
                      )}
                      <label className="text-[11px] font-semibold text-slate-500">
                        {copy.sell}
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={line.sellPrice}
                          onChange={(e) => updateLine(line.key, { sellPrice: Math.max(0, Number(e.target.value)) })}
                          className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-sm font-bold text-slate-900 outline-none focus:border-teal-400"
                        />
                      </label>
                      <label className="text-[11px] font-semibold text-slate-500">
                        {copy.expiry}
                        <input
                          type="date"
                          value={line.expiryDate}
                          onChange={(e) => updateLine(line.key, { expiryDate: e.target.value })}
                          className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-900 outline-none focus:border-teal-400"
                        />
                      </label>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex gap-1">
                        {[6, 12, 24].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => updateLine(line.key, { qty: preset })}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600 hover:border-teal-300 hover:text-teal-700"
                          >
                            +{preset}
                          </button>
                        ))}
                      </div>
                      {canSeeFinancials && (
                        <span className={`font-mono text-xs font-bold ${marginWarn ? "text-rose-700" : "text-slate-600"}`}>
                          {formatLkr((Number(line.qty) || 0) * (Number(line.buyPrice) || 0))}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Footer actions */}
          {lines.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={posting}
                onClick={() => {
                  setLines([]);
                  setSupplierName("");
                  setInvoiceRef("");
                  setExpectedTotal("");
                }}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-bold text-slate-600 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40"
              >
                {copy.clearDraft}
              </button>
              <button
                type="button"
                disabled={posting}
                onClick={() => void handlePostAll()}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
              >
                {posting ? `${copy.posting} ${postProgress}` : `${copy.postAll} (${lines.length})`}
              </button>
            </div>
          )}
        </div>
      </Drawer>

      {cameraOpen && (
        <BarcodeCameraScanner
          locale={locale}
          onDetected={(code) => void addScannedCode(code)}
          onClose={() => setCameraOpen(false)}
        />
      )}
    </>
  );
}
