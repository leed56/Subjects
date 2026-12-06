"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BarcodeCameraScanner } from "@/components/product/barcode-camera-scanner";
import {
  isDesktopHardwareScannerPreferred,
  useHardwareBarcodeScanner,
} from "@/hooks/use-hardware-barcode-scanner";
import { GroceryProductArt, lookupGroceryProductByBarcode } from "@/components/sales/grocery-product-art";
import { Dialog } from "@/components/ui/overlay";
import { formatLkr } from "@/lib/format";
import { groceryCategoryLabel, groceryProductLabel, groceryUnitLabel } from "@/lib/grocery-localization";
import { useLocale } from "@/lib/i18n/locale-provider";
import { categoriesForSector, defaultCategoryForSector } from "@/lib/sectors";
import { createBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { ProductInput } from "@/lib/store/types";
import type { Product, SectorId } from "@/lib/types";

type Props = {
  open: boolean;
  onClose: () => void;
  organizationId?: string | null;
  initialCode?: string | null;
  products: Product[];
  sector: SectorId;
  canSeeFinancials: boolean;
  atProductCap: boolean;
  onSaveProduct: (input: ProductInput, existingId?: string) => Promise<{ ok: boolean; error?: string }>;
  onStockIn: (productId: string, qty: number, note?: string) => Promise<{ ok: boolean; error?: string }>;
  onSuccessToast: (title: string, description?: string) => void;
  onErrorToast: (title: string, description?: string) => void;
};

type Stage = "scan" | "restock" | "create";

const UNITS = ["pcs", "pack", "bottle", "tin", "box", "kg", "g", "L", "ml", "bag"];

const inputCls =
  "mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-teal-500 focus:ring-4 focus:ring-teal-100/70";
const labelCls = "block text-xs font-semibold text-slate-600";

export function ScanStockSheet({
  open,
  onClose,
  organizationId,
  initialCode,
  products,
  sector,
  canSeeFinancials,
  atProductCap,
  onSaveProduct,
  onStockIn,
  onSuccessToast,
  onErrorToast,
}: Props) {
  const { locale, t } = useLocale();
  const isGrocery = sector === "grocery";
  const categories = useMemo(() => categoriesForSector(sector), [sector]);

  const [stage, setStage] = useState<Stage>("scan");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [isDesktopPc, setIsDesktopPc] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [scannedCode, setScannedCode] = useState("");
  const [matchedProduct, setMatchedProduct] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  // Shared draft fields
  const [name, setName] = useState("");
  const [category, setCategory] = useState(() => defaultCategoryForSector(sector));
  const [unit, setUnit] = useState("pcs");
  const [qty, setQty] = useState("1");
  const [buyPrice, setBuyPrice] = useState("");
  const [sellPrice, setSellPrice] = useState("");
  const [reorderLevel, setReorderLevel] = useState("5");
  const [expiryDate, setExpiryDate] = useState("");
  const [batchNote, setBatchNote] = useState("");
  const [suggestedImage, setSuggestedImage] = useState<string | undefined>(undefined);

  const manualInputRef = useRef<HTMLInputElement>(null);
  const qtyInputRef = useRef<HTMLInputElement>(null);

  const copy = useMemo(() => {
    if (locale === "si") {
      return {
        title: "තීරු කේතයෙන් තොග ඇතුළත් කරන්න",
        scanDesc: "කැමරාවෙන් හෝ USB/Bluetooth ස්කෑනරයෙන් තීරු කේතය ස්කෑන් කරන්න. පවතින භාණ්ඩයක් නම් ඉක්මන් තොග පිරවුමක්ද, අලුත් නම් නව භාණ්ඩ කෙටුම්පතක්ද විවෘත වේ.",
        openCamera: "කැමරාවෙන් ස්කෑන් කරන්න",
        manualPlaceholder: "තීරු කේතය ස්කෑන් කරන්න හෝ ටයිප් කර Enter ඔබන්න...",
        lookup: "සොයන්න",
        existingBadge: "පවතින භාණ්ඩය · ඉක්මන් තොග පිරවුම",
        newBadge: "නව භාණ්ඩ කෙටුම්පත",
        catalogMatch: "ශ්‍රී ලංකා නාමාවලියෙන් භාණ්ඩය හඳුනාගත්තා",
        currentStock: "වත්මන් තොගය",
        afterReceive: "ලැබීමෙන් පසු",
        qtyReceived: "ලැබුණු ප්‍රමාණය",
        openingQty: "ආරම්භක තොගය",
        buyPrice: "ගැනුම් මිල (LKR)",
        sellPrice: "විකුණුම් මිල (LKR)",
        expiryDate: "කල් ඉකුත් දිනය (විකල්ප)",
        batchNote: "Batch / සැපයුම්කරු සටහන (විකල්ප)",
        productName: "භාණ්ඩයේ නම",
        category: "කාණ්ඩය",
        unit: "ඒකකය",
        reorderLevel: "නැවත ඇණවුම් මට්ටම",
        margin: "ලාභ ප්‍රතිශතය",
        lowMarginWarn: "විකුණුම් මිල ගැනුම් මිලට වඩා අඩුයි හෝ සමානයි.",
        saveNext: "සුරැක තවත් ස්කෑන් කරන්න",
        saveDone: "සුරැක වසන්න",
        scanAgain: "වෙනත් කේතයක් ස්කෑන් කරන්න",
        invalidQty: "වලංගු ප්‍රමාණයක් ඇතුළත් කරන්න (> 0).",
        nameRequired: "භාණ්ඩයේ නම අවශ්‍යයි.",
        sellRequired: "වලංගු විකුණුම් මිලක් ඇතුළත් කරන්න.",
        restocked: "තොගය යාවත්කාලීන කළා",
        added: "නව භාණ්ඩය එක් කළා",
      };
    }
    if (locale === "ta") {
      return {
        title: "பார்கோடு மூலம் சரக்கு சேர்க்க",
        scanDesc: "கேமரா அல்லது USB/Bluetooth ஸ்கேனர் மூலம் பார்கோடை ஸ்கேன் செய்க. ஏற்கனவே உள்ள பொருளானால் விரைவு சரக்கு நிரப்பலும், புதியதானால் புதிய பொருள் வரைவும் திறக்கும்.",
        openCamera: "கேமராவில் ஸ்கேன் செய்க",
        manualPlaceholder: "பார்கோடை ஸ்கேன் செய்க அல்லது தட்டச்சு செய்து Enter அழுத்தவும்...",
        lookup: "தேடு",
        existingBadge: "ஏற்கனவே உள்ள பொருள் · விரைவு நிரப்பல்",
        newBadge: "புதிய பொருள் வரைவு",
        catalogMatch: "இலங்கைப் பட்டியலில் இருந்து பொருள் அடையாளம் காணப்பட்டது",
        currentStock: "தற்போதைய சரக்கு",
        afterReceive: "சேர்த்த பிறகு",
        qtyReceived: "பெற்ற அளவு",
        openingQty: "தொடக்க சரக்கு",
        buyPrice: "கொள்முதல் விலை (LKR)",
        sellPrice: "விற்பனை விலை (LKR)",
        expiryDate: "காலாவதி தேதி (விருப்பம்)",
        batchNote: "Batch / விநியோகஸ்தர் குறிப்பு (விருப்பம்)",
        productName: "பொருளின் பெயர்",
        category: "வகை",
        unit: "அலகு",
        reorderLevel: "மறு ஆர்டர் அளவு",
        margin: "லாப விகிதம்",
        lowMarginWarn: "விற்பனை விலை கொள்முதல் விலையை விட குறைவு அல்லது சமம்.",
        saveNext: "சேமித்து அடுத்ததை ஸ்கேன் செய்க",
        saveDone: "சேமித்து மூடு",
        scanAgain: "வேறு கோடு ஸ்கேன் செய்க",
        invalidQty: "சரியான அளவை உள்ளிடவும் (> 0).",
        nameRequired: "பொருளின் பெயர் அவசியம்.",
        sellRequired: "சரியான விற்பனை விலையை உள்ளிடவும்.",
        restocked: "சரக்கு புதுப்பிக்கப்பட்டது",
        added: "புதிய பொருள் சேர்க்கப்பட்டது",
      };
    }
    return {
      title: "Scan to Receive / Add Stock",
      scanDesc: "Scan with your phone camera or a USB/Bluetooth barcode scanner. Existing items open a Quick Restock Draft; new barcodes open a pre-filled New Product Draft.",
      openCamera: "Scan with Camera",
      manualPlaceholder: "Scan barcode or type code and press Enter…",
      lookup: "Look up",
      existingBadge: "Existing product · Quick restock draft",
      newBadge: "New product draft",
      catalogMatch: "Matched from Sri Lankan product registry",
      currentStock: "Current stock",
      afterReceive: "After receiving",
      qtyReceived: "Qty received",
      openingQty: "Opening stock qty",
      buyPrice: "Buy price (LKR)",
      sellPrice: "Sell price (LKR)",
      expiryDate: "Expiry date (optional)",
      batchNote: "Batch / supplier note (optional)",
      productName: "Product name",
      category: "Category",
      unit: "Unit",
      reorderLevel: "Reorder level",
      margin: "Margin",
      lowMarginWarn: "Sell price is at or below buy price.",
      saveNext: "Save & Scan Next",
      saveDone: "Save & Close",
      scanAgain: "Scan different barcode",
      invalidQty: "Enter a valid quantity greater than 0.",
      nameRequired: "Product name is required.",
      sellRequired: "Enter a valid selling price.",
      restocked: "Stock received",
      added: "Product added",
    };
  }, [locale]);

  const handleCodeDetectedRef = useRef<(raw: string) => Promise<void>>(async () => {});

  useEffect(() => {
    if (!open) {
      setStage("scan");
      setCameraOpen(false);
      setManualCode("");
      setScannedCode("");
      setMatchedProduct(null);
      setFormError("");
      return;
    }
    if (initialCode && initialCode.trim()) {
      void handleCodeDetectedRef.current(initialCode);
      return;
    }
    window.setTimeout(() => manualInputRef.current?.focus(), 60);
  }, [open, initialCode]);

  useEffect(() => {
    setIsDesktopPc(isDesktopHardwareScannerPreferred());
  }, [open]);

  useHardwareBarcodeScanner({
    enabled: open && stage === "scan" && !cameraOpen,
    onScan: (code) => {
      void handleCodeDetectedRef.current(code);
    },
  });

  const openRestockForProduct = (found: Product, code: string) => {
    setMatchedProduct(found);
    setName(found.name);
    setCategory(found.category || defaultCategoryForSector(sector));
    setUnit(String(found.customFields.unit ?? "pcs"));
    setQty("1");
    setBuyPrice(found.buyPrice > 0 ? String(found.buyPrice) : "");
    setSellPrice(found.sellPrice > 0 ? String(found.sellPrice) : "");
    setExpiryDate(typeof found.customFields.expiryDate === "string" ? found.customFields.expiryDate : "");
    setBatchNote("");
    setSuggestedImage(typeof found.customFields.imageUrl === "string" ? found.customFields.imageUrl : undefined);
    setScannedCode(code);
    setStage("restock");
    window.setTimeout(() => qtyInputRef.current?.focus(), 60);
  };

  const handleCodeDetected = async (raw: string) => {
    const code = raw.trim();
    if (!code) return;
    setCameraOpen(false);
    setFormError("");
    setScannedCode(code);
    setManualCode("");

    const normalized = code.toLowerCase();
    const found = products.find(
      (p) =>
        (p.sku ?? "").trim().toLowerCase() === normalized ||
        String(p.customFields.barcode ?? "").trim().toLowerCase() === normalized,
    );

    if (found) {
      openRestockForProduct(found, code);
      return;
    }

    // Multi-device duplicate-barcode guard: if another device (PC or Phone) just
    // created this barcode moments ago, load it from cloud into Quick Restock
    // instead of creating a duplicate product row.
    if (organizationId && isSupabaseConfigured()) {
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
            openRestockForProduct(
              {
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
              },
              code,
            );
            return;
          }
        } catch {
          // Proceed to new product draft if cloud check fails transiently.
        }
      }
    }

    const catalogHit = isGrocery ? lookupGroceryProductByBarcode(code) : null;
    setMatchedProduct(null);
    setName(catalogHit?.suggestedName ?? "");
    setCategory(defaultCategoryForSector(sector));
    setUnit("pcs");
    setQty("1");
    setBuyPrice("");
    setSellPrice("");
    setReorderLevel("5");
    setExpiryDate("");
    setBatchNote("");
    setSuggestedImage(catalogHit?.imageUrl);
    setStage("create");
  };

  handleCodeDetectedRef.current = handleCodeDetected;

  const qtyNum = Number(qty) || 0;
  const buyNum = Number(buyPrice) || 0;
  const sellNum = Number(sellPrice) || 0;
  const marginPct = sellNum > 0 && buyNum > 0 ? ((sellNum - buyNum) / sellNum) * 100 : null;

  const resetForNextScan = (openCam: boolean) => {
    setStage("scan");
    setMatchedProduct(null);
    setScannedCode("");
    setManualCode("");
    setFormError("");
    setCameraOpen(openCam);
    if (!openCam) {
      window.setTimeout(() => manualInputRef.current?.focus(), 60);
    }
  };

  const handleSave = async (scanNext: boolean) => {
    if (saving) return;
    setFormError("");

    if (stage === "restock" && matchedProduct) {
      if (!name.trim()) {
        setFormError(copy.nameRequired);
        return;
      }
      if (qtyNum <= 0) {
        setFormError(copy.invalidQty);
        return;
      }
      setSaving(true);
      try {
        const nextName = name.trim();
        const nextCategory = category || matchedProduct.category;
        const nextUnit = unit || String(matchedProduct.customFields.unit ?? "pcs");
        const nextBuy = canSeeFinancials && buyPrice.trim() !== "" ? buyNum : matchedProduct.buyPrice;
        const nextSell = sellPrice.trim() !== "" ? sellNum : matchedProduct.sellPrice;
        const prevExpiry = typeof matchedProduct.customFields.expiryDate === "string" ? matchedProduct.customFields.expiryDate : "";
        const prevUnit = String(matchedProduct.customFields.unit ?? "pcs");
        const metadataChanged =
          nextName !== matchedProduct.name ||
          nextCategory !== matchedProduct.category ||
          nextUnit !== prevUnit ||
          nextBuy !== matchedProduct.buyPrice ||
          nextSell !== matchedProduct.sellPrice ||
          expiryDate.trim() !== prevExpiry ||
          !matchedProduct.active;

        if (metadataChanged) {
          const nextCustom: Record<string, string | number> = { ...matchedProduct.customFields, unit: nextUnit };
          if (expiryDate.trim()) nextCustom.expiryDate = expiryDate.trim();
          const updateRes = await onSaveProduct(
            {
              name: nextName,
              sku: matchedProduct.sku,
              category: nextCategory,
              sectorId: matchedProduct.sectorId,
              condition: matchedProduct.condition ?? "new",
              buyPrice: nextBuy,
              sellPrice: nextSell,
              stockQty: matchedProduct.stockQty,
              reorderLevel: matchedProduct.reorderLevel,
              unit: nextUnit,
              active: true,
              notes: matchedProduct.notes,
              customFields: nextCustom,
            },
            matchedProduct.id,
          );
          if (!updateRes.ok) {
            onErrorToast(t("common.save_failed"), updateRes.error);
            return;
          }
        }

        const noteParts = ["Purchase / GRN"];
        if (expiryDate.trim()) noteParts.push(`Exp ${expiryDate.trim()}`);
        if (batchNote.trim()) noteParts.push(batchNote.trim());
        const stockRes = await onStockIn(matchedProduct.id, qtyNum, noteParts.join(" · "));
        if (!stockRes.ok) {
          onErrorToast(t("common.save_failed"), stockRes.error);
          return;
        }

        const displayName = isGrocery ? groceryProductLabel({ ...matchedProduct, name: nextName }, locale) : nextName;
        onSuccessToast(copy.restocked, `${displayName} (+${qtyNum} ${groceryUnitLabel(nextUnit, locale)})`);
        if (scanNext) resetForNextScan(true);
        else onClose();
      } finally {
        setSaving(false);
      }
      return;
    }

    if (stage === "create") {
      if (atProductCap) {
        setFormError(t("stock.limit_reached"));
        return;
      }
      if (!name.trim()) {
        setFormError(copy.nameRequired);
        return;
      }
      if (sellNum <= 0) {
        setFormError(copy.sellRequired);
        return;
      }
      if (qtyNum < 0) {
        setFormError(copy.invalidQty);
        return;
      }
      setSaving(true);
      try {
        const customFields: Record<string, string | number> = {
          unit,
          barcode: scannedCode,
        };
        if (expiryDate.trim()) customFields.expiryDate = expiryDate.trim();
        if (suggestedImage) customFields.imageUrl = suggestedImage;

        const res = await onSaveProduct({
          name: name.trim(),
          sku: scannedCode,
          category,
          sectorId: sector,
          condition: "new",
          buyPrice: canSeeFinancials ? buyNum : 0,
          sellPrice: sellNum,
          stockQty: qtyNum,
          reorderLevel: Math.max(0, Number(reorderLevel) || 0),
          unit,
          active: true,
          notes: batchNote.trim() || undefined,
          customFields,
        });
        if (!res.ok) {
          onErrorToast(t("common.save_failed"), res.error);
          return;
        }
        onSuccessToast(copy.added, `${name.trim()} (${qtyNum} ${groceryUnitLabel(unit, locale)})`);
        if (scanNext) resetForNextScan(true);
        else onClose();
      } finally {
        setSaving(false);
      }
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title={copy.title}
        description={stage === "scan" ? copy.scanDesc : undefined}
        footer={
          stage === "scan" ? (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              {t("common.cancel")}
            </button>
          ) : (
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                disabled={saving}
                onClick={() => resetForNextScan(false)}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                ← {copy.scanAgain}
              </button>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {saving ? t("common.saving") : copy.saveDone}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave(true)}
                  className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                >
                  {saving ? t("common.saving") : copy.saveNext}
                </button>
              </div>
            </div>
          )
        }
      >
        {stage === "scan" && (
          <div className="space-y-4">
            {isDesktopPc ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    <p className="text-sm font-extrabold text-emerald-950">
                      {locale === "si"
                        ? "USB / Zebra ස්කෑනරය ස්වයංක්‍රීයව සූදානම්"
                        : locale === "ta"
                          ? "USB / Zebra ஸ்கேனர் தானாகத் தயார்"
                          : "USB / Zebra Scanner Connected & Ready"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCameraOpen(true)}
                    className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                  >
                    {locale === "si" ? "Webcam" : locale === "ta" ? "Webcam" : "Use Webcam"}
                  </button>
                </div>
                <p className="mt-1 text-xs text-emerald-800">
                  {locale === "si"
                    ? "කැමරාව විවෘත කිරීමට අවශ්‍ය නැත — භාණ්ඩය ඔබේ USB ස්කෑනරය ඉදිරියෙන් අල්ලන්න."
                    : locale === "ta"
                      ? "கேமரா திறக்க தேவையில்லை — பொருளை USB ஸ்கேனர் முன் காட்டவும்."
                      : "No camera needed — simply wave the barcode in front of your Zebra / USB scanner."}
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                className="flex min-h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-teal-600 to-emerald-600 px-4 py-3.5 text-base font-bold text-white shadow-[0_12px_26px_rgba(13,148,136,0.22)] transition hover:from-teal-500 hover:to-emerald-500"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
                  <path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2" strokeLinecap="round" />
                  <path d="M7 9v6M10 9v6M13 9v6M17 9v6" strokeLinecap="round" />
                </svg>
                {copy.openCamera}
              </button>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCodeDetected(manualCode);
              }}
              className="flex gap-2"
            >
              <input
                ref={manualInputRef}
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={copy.manualPlaceholder}
                className="min-h-11 flex-1 rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-950 outline-none focus:border-teal-500 focus:ring-4 focus:ring-teal-100/70"
              />
              <button
                type="submit"
                disabled={!manualCode.trim()}
                className="min-h-11 shrink-0 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
              >
                {copy.lookup}
              </button>
            </form>
          </div>
        )}

        {stage === "restock" && matchedProduct && (
          <div className="space-y-4">
            <div className="flex items-center gap-3.5 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-3.5">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white bg-white p-1 shadow-sm">
                <GroceryProductArt
                  name={matchedProduct.name}
                  sku={matchedProduct.sku}
                  barcode={scannedCode}
                  imageUrl={suggestedImage}
                  category={matchedProduct.category}
                  className="h-full w-full"
                />
              </div>
              <div className="min-w-0 flex-1">
                <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800">
                  {copy.existingBadge}
                </span>
                <p className="mt-1 truncate text-base font-bold text-slate-950">
                  {name.trim() || (isGrocery ? groceryProductLabel(matchedProduct, locale) : matchedProduct.name)}
                </p>
                <p className="font-mono text-xs text-slate-500">{scannedCode}</p>
              </div>
            </div>

            <label className={labelCls}>
              {copy.productName} *
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputCls}
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelCls}>
                {copy.category}
                <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {isGrocery ? groceryCategoryLabel(cat, locale) : cat}
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelCls}>
                {copy.unit}
                <select value={unit} onChange={(e) => setUnit(e.target.value)} className={inputCls}>
                  {Array.from(new Set([...UNITS, unit].filter(Boolean))).map((u) => (
                    <option key={u} value={u}>
                      {isGrocery ? groceryUnitLabel(u, locale) : u}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{copy.currentStock}</p>
                <p className="mt-0.5 font-mono text-lg font-bold text-slate-900">
                  {matchedProduct.stockQty} {groceryUnitLabel(unit, locale)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">{copy.afterReceive}</p>
                <p className="mt-0.5 font-mono text-lg font-bold text-emerald-700">
                  {matchedProduct.stockQty + Math.max(0, qtyNum)} {groceryUnitLabel(unit, locale)}
                </p>
              </div>
            </div>

            <div>
              <label className={labelCls}>
                {copy.qtyReceived} *
                <input
                  ref={qtyInputRef}
                  type="number"
                  min={0.01}
                  step="any"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className={inputCls}
                />
              </label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[1, 6, 12, 24, 50].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setQty(String(preset))}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                      Number(qty) === preset
                        ? "border-teal-600 bg-teal-600 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-teal-300"
                    }`}
                  >
                    +{preset}
                  </button>
                ))}
              </div>
            </div>

            <div className={`grid gap-3 ${canSeeFinancials ? "sm:grid-cols-2" : ""}`}>
              {canSeeFinancials && (
                <label className={labelCls}>
                  {copy.buyPrice}
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={buyPrice}
                    onChange={(e) => setBuyPrice(e.target.value)}
                    className={inputCls}
                  />
                </label>
              )}
              <label className={labelCls}>
                {copy.sellPrice}
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={sellPrice}
                  onChange={(e) => setSellPrice(e.target.value)}
                  className={inputCls}
                />
              </label>
            </div>

            {((canSeeFinancials && buyPrice.trim() !== "" && buyNum !== matchedProduct.buyPrice) ||
              (sellPrice.trim() !== "" && sellNum !== matchedProduct.sellPrice)) && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-100 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-900">
                <span>{locale === "si" ? "මිල යාවත්කාලීන වේ:" : locale === "ta" ? "விலை புதுப்பிக்கப்படும்:" : "Price update:"}</span>
                {canSeeFinancials && buyPrice.trim() !== "" && buyNum !== matchedProduct.buyPrice && (
                  <span className="font-mono">
                    {formatLkr(matchedProduct.buyPrice)} → {formatLkr(buyNum)}
                  </span>
                )}
                {sellPrice.trim() !== "" && sellNum !== matchedProduct.sellPrice && (
                  <span className="font-mono font-bold">
                    MRP {formatLkr(matchedProduct.sellPrice)} → {formatLkr(sellNum)}
                  </span>
                )}
              </div>
            )}

            {canSeeFinancials && marginPct !== null && (
              <div className={`flex items-center justify-between rounded-xl px-3.5 py-2 text-xs font-semibold ${
                marginPct <= 0 ? "bg-rose-50 text-rose-800" : marginPct < 8 ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800"
              }`}>
                <span>{marginPct <= 0 ? copy.lowMarginWarn : `${copy.margin}: ${marginPct.toFixed(1)}%`}</span>
                <span className="font-mono">{formatLkr(sellNum - buyNum)} / {groceryUnitLabel(unit, locale)}</span>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelCls}>
                {copy.expiryDate}
                <input
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className={inputCls}
                />
              </label>
              <label className={labelCls}>
                {copy.batchNote}
                <input
                  type="text"
                  value={batchNote}
                  onChange={(e) => setBatchNote(e.target.value)}
                  placeholder="Inv # / Batch"
                  className={inputCls}
                />
              </label>
            </div>

            {formError && <p className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700">{formError}</p>}
          </div>
        )}

        {stage === "create" && (
          <div className="space-y-4">
            <div className="flex items-center gap-3.5 rounded-2xl border border-blue-100 bg-blue-50/60 p-3.5">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white bg-white p-1 shadow-sm">
                <GroceryProductArt
                  name={name || scannedCode}
                  sku={scannedCode}
                  barcode={scannedCode}
                  imageUrl={suggestedImage}
                  category={category}
                  className="h-full w-full"
                />
              </div>
              <div className="min-w-0 flex-1">
                <span className="inline-flex rounded-full bg-blue-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-blue-800">
                  {copy.newBadge}
                </span>
                <p className="mt-1 font-mono text-sm font-bold text-slate-900">{scannedCode}</p>
                {suggestedImage && <p className="text-xs font-medium text-emerald-700">{copy.catalogMatch}</p>}
              </div>
            </div>

            <label className={labelCls}>
              {copy.productName} *
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputCls}
                autoFocus
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelCls}>
                {copy.category}
                <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {isGrocery ? groceryCategoryLabel(cat, locale) : cat}
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelCls}>
                {copy.unit}
                <select value={unit} onChange={(e) => setUnit(e.target.value)} className={inputCls}>
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {isGrocery ? groceryUnitLabel(u, locale) : u}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className={`grid gap-3 ${canSeeFinancials ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
              <label className={labelCls}>
                {copy.openingQty} *
                <input type="number" min={0} step="any" value={qty} onChange={(e) => setQty(e.target.value)} className={inputCls} />
              </label>
              {canSeeFinancials && (
                <label className={labelCls}>
                  {copy.buyPrice}
                  <input type="number" min={0} step="0.01" value={buyPrice} onChange={(e) => setBuyPrice(e.target.value)} className={inputCls} />
                </label>
              )}
              <label className={labelCls}>
                {copy.sellPrice} *
                <input type="number" min={0} step="0.01" value={sellPrice} onChange={(e) => setSellPrice(e.target.value)} className={inputCls} />
              </label>
            </div>

            {canSeeFinancials && marginPct !== null && (
              <div className={`flex items-center justify-between rounded-xl px-3.5 py-2 text-xs font-semibold ${
                marginPct <= 0 ? "bg-rose-50 text-rose-800" : marginPct < 8 ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800"
              }`}>
                <span>{marginPct <= 0 ? copy.lowMarginWarn : `${copy.margin}: ${marginPct.toFixed(1)}%`}</span>
                <span className="font-mono">{formatLkr(sellNum - buyNum)} / {groceryUnitLabel(unit, locale)}</span>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelCls}>
                {copy.expiryDate}
                <input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className={inputCls} />
              </label>
              <label className={labelCls}>
                {copy.reorderLevel}
                <input type="number" min={0} value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} className={inputCls} />
              </label>
            </div>

            {formError && <p className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700">{formError}</p>}
          </div>
        )}
      </Dialog>

      {cameraOpen && (
        <BarcodeCameraScanner
          locale={locale}
          onDetected={handleCodeDetected}
          onClose={() => setCameraOpen(false)}
        />
      )}
    </>
  );
}
