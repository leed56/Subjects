"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Sale } from "@/lib/store/types";
import type { BusinessInfo } from "@/lib/invoice";
import { printThermalElement } from "@/lib/print-receipt";
import { shareReceiptImageToWhatsApp } from "@/lib/receipt-image";
import {
  ThermalSupermarketReceipt,
  type ThermalReceiptLang,
} from "@/components/receipts/thermal-supermarket-receipt";

export interface CompletedPosReceiptSnapshot {
  sale: Sale;
  cashReceived: number | null;
  changeDue: number | null;
  retailPriceByProductId: Record<string, number>;
  sinhalaNameByProductId?: Record<string, string>;
  customerPhone?: string;
  isDraftPreview?: boolean;
}

interface PosReceiptModalProps {
  snapshot: CompletedPosReceiptSnapshot | null;
  business: BusinessInfo;
  onClose: () => void;
}

const RECEIPT_LANG_KEY = "lakbiz-receipt-lang";
const RECEIPT_WIDTH_KEY = "lakbiz-pos-receipt-width";

export function PosReceiptModal({
  snapshot,
  business,
  onClose,
}: PosReceiptModalProps) {
  const [receiptLang, setReceiptLang] = useState<ThermalReceiptLang>(() => {
    if (typeof window === "undefined") return "si";
    try {
      const saved = localStorage.getItem(RECEIPT_LANG_KEY);
      if (saved === "si" || saved === "en" || saved === "ta") return saved;
    } catch {
      // ignore
    }
    return "si";
  });

  const [width, setWidth] = useState<"80mm" | "58mm">(() => {
    if (typeof window === "undefined") return "80mm";
    try {
      const saved = localStorage.getItem(RECEIPT_WIDTH_KEY);
      if (saved === "58mm" || saved === "80mm") return saved;
    } catch {
      // ignore
    }
    return "80mm";
  });

  const receiptContainerRef = useRef<HTMLDivElement | null>(null);
  const printLockRef = useRef(false);
  const [sharingImage, setSharingImage] = useState(false);
  const [shareHint, setShareHint] = useState<string | null>(null);

  const handlePrint = useCallback(() => {
    if (typeof window === "undefined" || printLockRef.current) return;
    printLockRef.current = true;
    printThermalElement(receiptContainerRef.current, width);
    window.setTimeout(() => {
      printLockRef.current = false;
    }, 1200);
  }, [width]);

  useEffect(() => {
    if (!snapshot) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        handlePrint();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [snapshot, onClose, handlePrint]);

  if (!snapshot) return null;

  const chooseLang = (next: ThermalReceiptLang) => {
    setReceiptLang(next);
    try {
      localStorage.setItem(RECEIPT_LANG_KEY, next);
    } catch {
      // ignore
    }
  };

  const chooseWidth = (next: "80mm" | "58mm") => {
    setWidth(next);
    try {
      localStorage.setItem(RECEIPT_WIDTH_KEY, next);
    } catch {
      // ignore
    }
  };

  const handleShareImage = async () => {
    if (sharingImage) return;
    setSharingImage(true);
    setShareHint(null);
    try {
      const outcome = await shareReceiptImageToWhatsApp({
        sale: snapshot.sale,
        business,
        receiptLang,
        retailPriceByProductId: snapshot.retailPriceByProductId,
        sinhalaNameByProductId: snapshot.sinhalaNameByProductId,
        cashReceived: snapshot.cashReceived,
        changeDue: snapshot.changeDue,
        customerPhone: snapshot.customerPhone,
      });
      if (outcome === "copied_and_opened") {
        setShareHint(
          receiptLang === "si"
            ? "රූපය පිටපත් විය! WhatsApp හි Ctrl+V ඔබා යවන්න."
            : receiptLang === "ta"
              ? "படம் நகலெடுக்கப்பட்டது! WhatsApp-இல் Ctrl+V அழுத்தி அனுப்பவும்."
              : "Receipt image copied! Press Ctrl+V in WhatsApp to send.",
        );
      } else if (outcome === "downloaded_and_opened") {
        setShareHint(
          receiptLang === "si"
            ? "රූපය බාගත විය — WhatsApp හි අමුණා යවන්න."
            : receiptLang === "ta"
              ? "படம் பதிவிறக்கப்பட்டது — WhatsApp-இல் இணைத்து அனுப்பவும்."
              : "Receipt PNG downloaded — attach it in WhatsApp.",
        );
      }
    } finally {
      setSharingImage(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Receipt Preview"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="no-print flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
          <div>
            <p className={`text-[10px] font-black uppercase tracking-[0.16em] ${snapshot.isDraftPreview ? "text-amber-700" : "text-emerald-700"}`}>
              {snapshot.isDraftPreview
                ? receiptLang === "si"
                  ? "බිල්පත් පෙරදසුන"
                  : receiptLang === "ta"
                    ? "பில் முன்னோட்டம்"
                    : "Invoice Preview"
                : receiptLang === "si"
                  ? "විකිණීම සම්පූර්ණයි ✓"
                  : receiptLang === "ta"
                    ? "விற்பனை முடிந்தது ✓"
                    : "Sale Completed ✓"}
            </p>
            <h2 className="text-sm font-extrabold text-slate-950">
              {snapshot.sale.billNo ?? snapshot.sale.id.slice(0, 8)}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {(["si", "en", "ta"] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => chooseLang(lang)}
                  className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${
                    receiptLang === lang
                      ? "bg-teal-600 text-white"
                      : "text-slate-600 hover:bg-white"
                  }`}
                >
                  {lang === "si" ? "සිං" : lang === "ta" ? "த" : "EN"}
                </button>
              ))}
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {(["80mm", "58mm"] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => chooseWidth(w)}
                  className={`rounded-md px-1.5 py-1 text-[10px] font-bold transition ${
                    width === w
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-white"
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Scrollable 80mm / 58mm Receipt Preview */}
        <div className="flex-1 overflow-y-auto px-4 py-4">
          <div ref={receiptContainerRef}>
            <ThermalSupermarketReceipt
              sale={snapshot.sale}
              business={business}
              width={width}
              receiptLang={receiptLang}
              retailPriceByProductId={snapshot.retailPriceByProductId}
              sinhalaNameByProductId={snapshot.sinhalaNameByProductId}
              cashReceived={snapshot.cashReceived}
              changeDue={snapshot.changeDue}
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="no-print border-t border-slate-200 bg-white px-4 py-3">
          {shareHint && (
            <p className="mb-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-center text-xs font-bold text-emerald-900">
              {shareHint}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePrint}
            className="flex-1 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-teal-700"
          >
            {receiptLang === "si"
              ? "මුද්‍රණය කරන්න (Enter)"
              : receiptLang === "ta"
                ? "அச்சிடு (Enter)"
                : "Print Receipt (Enter)"}
          </button>
          <button
            type="button"
            disabled={sharingImage}
            onClick={() => void handleShareImage()}
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-extrabold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-60"
          >
            {sharingImage
              ? "..."
              : receiptLang === "si"
                ? "WhatsApp රූපය"
                : receiptLang === "ta"
                  ? "WhatsApp படம்"
                  : "WhatsApp Image"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
          >
            {snapshot.isDraftPreview
              ? receiptLang === "si"
                ? "වසන්න (Esc)"
                : receiptLang === "ta"
                  ? "மூடு (Esc)"
                  : "Close (Esc)"
              : receiptLang === "si"
                ? "ඊළඟ බිල (Esc)"
                : receiptLang === "ta"
                  ? "அடுத்த பில் (Esc)"
                  : "Next Bill (Esc)"}
          </button>
          </div>
        </div>
      </div>
    </div>
  );
}
