"use client";

import { useMemo } from "react";
import { Dialog } from "@/components/ui/overlay";
import { formatLkr } from "@/lib/format";
import { whatsappShareUrl, type BusinessInfo } from "@/lib/invoice";
import { useLocale } from "@/lib/i18n/locale-provider";
import { paymentLabel } from "@/lib/i18n/payment";
import type { PaymentMethod } from "@/lib/types";

export interface NayaReceiptPayload {
  customerName: string;
  customerPhone?: string;
  amountPaid: number;
  previousBalance?: number;
  remainingBalance: number;
  method: PaymentMethod;
  date: string;
  note?: string;
}

interface NayaReceiptDialogProps {
  receipt: NayaReceiptPayload | null;
  business: BusinessInfo;
  onClose: () => void;
}

export function NayaReceiptDialog({ receipt, business, onClose }: NayaReceiptDialogProps) {
  const { t, locale } = useLocale();
  const localeTag = locale === "si" ? "si-LK" : locale === "ta" ? "ta-LK" : "en-LK";

  const copy = useMemo(() => {
    if (locale === "si") {
      return {
        dialogTitle: "ණය ගෙවීම් රිසිට්පත (Naya Receipt)",
        headerBadge: "ණය ගෙවීම සාර්ථකයි",
        customer: "පාරිභෝගිකයා",
        date: "දිනය / වේලාව",
        method: "ගෙවීම් ක්‍රමය",
        prevBalance: "පෙර ණය ශේෂය",
        paidNow: "දැන් ගෙවූ මුදල",
        remaining: "ඉතිරි ණය ශේෂය",
        settledFull: "සම්පූර්ණයෙන්ම පියවා ඇත ✓",
        note: "සටහන",
        thankYou: "ස්තූතියි! ඔබගේ ගෙවීම සටහන් කර ගන්නා ලදී.",
        printBtn: "රිසිට්පත මුද්‍රණය",
        waBtn: "WhatsApp යවන්න",
        closeBtn: "වසන්න",
      };
    }
    if (locale === "ta") {
      return {
        dialogTitle: "கடன் தீர்வு ரசீது (Naya Receipt)",
        headerBadge: "கடன் செலுத்துதல் வெற்றிகரமாக பதிவானது",
        customer: "வாடிக்கையாளர்",
        date: "தேதி / நேரம்",
        method: "கட்டண முறை",
        prevBalance: "முந்தைய கடன் நிலுவை",
        paidNow: "இப்போது செலுத்திய தொகை",
        remaining: "மீதமுள்ள கடன் நிலுவை",
        settledFull: "முழுமையாகத் தீர்க்கப்பட்டது ✓",
        note: "குறிப்பு",
        thankYou: "நன்றி! உங்கள் கட்டணம் பதிவு செய்யப்பட்டது.",
        printBtn: "ரசீதை அச்சிடு",
        waBtn: "WhatsApp அனுப்பு",
        closeBtn: "மூடு",
      };
    }
    return {
      dialogTitle: "Credit (Naya) Payment Receipt",
      headerBadge: "Credit Payment Recorded",
      customer: "Customer",
      date: "Date / Time",
      method: "Payment Method",
      prevBalance: "Previous Balance",
      paidNow: "Amount Paid",
      remaining: "Remaining Balance",
      settledFull: "Settled in Full ✓",
      note: "Note",
      thankYou: "Thank you! Your credit payment has been recorded.",
      printBtn: "Print Receipt",
      waBtn: "Send WhatsApp",
      closeBtn: "Close",
    };
  }, [locale]);

  if (!receipt) return null;

  const methodText = paymentLabel(t, receipt.method);
  const formattedDate = new Date(receipt.date).toLocaleString(localeTag);

  const waText = [
    `*${business.name}*`,
    business.nameSi ? `_${business.nameSi}_` : "",
    business.phone ? `Tel: ${business.phone}` : "",
    "",
    `*${copy.dialogTitle}*`,
    `${copy.customer}: ${receipt.customerName}`,
    `${copy.date}: ${formattedDate}`,
    `${copy.method}: ${methodText}`,
    receipt.previousBalance != null
      ? `${copy.prevBalance}: ${formatLkr(receipt.previousBalance)}`
      : "",
    `*${copy.paidNow}: ${formatLkr(receipt.amountPaid)}*`,
    `*${copy.remaining}: ${
      receipt.remainingBalance <= 0 ? copy.settledFull : formatLkr(receipt.remainingBalance)
    }*`,
    receipt.note ? `${copy.note}: ${receipt.note}` : "",
    "",
    copy.thankYou,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <Dialog
      open={!!receipt}
      onClose={onClose}
      title={copy.dialogTitle}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {copy.closeBtn}
          </button>
          <button
            type="button"
            onClick={() => {
              document.body.classList.add("printing-isolated-receipt");
              const cleanup = () => document.body.classList.remove("printing-isolated-receipt");
              window.addEventListener("afterprint", cleanup, { once: true });
              window.print();
              window.setTimeout(cleanup, 1500);
            }}
            className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            🖨 {copy.printBtn}
          </button>
          <a
            href={whatsappShareUrl(waText, receipt.customerPhone)}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
          >
            WhatsApp · {copy.waBtn}
          </a>
        </div>
      }
    >
      <div className="print-receipt-target rounded-2xl border border-slate-200 bg-white p-4 font-mono text-xs text-slate-900">
        <div className="border-b border-dashed border-slate-300 pb-3 text-center">
          <p className="text-base font-extrabold uppercase">{business.name}</p>
          {business.nameSi && <p className="text-xs text-slate-600">{business.nameSi}</p>}
          {business.address && <p className="mt-0.5 text-[11px] text-slate-500">{business.address}</p>}
          {business.phone && <p className="text-[11px] text-slate-500">Tel: {business.phone}</p>}
          <span className="mt-2 inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 font-sans text-[11px] font-bold text-emerald-700">
            {copy.headerBadge}
          </span>
        </div>

        <dl className="mt-3 space-y-2">
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">{copy.customer}</dt>
            <dd className="text-right font-sans font-bold text-slate-900">{receipt.customerName}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">{copy.date}</dt>
            <dd className="text-right text-slate-800">{formattedDate}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">{copy.method}</dt>
            <dd className="text-right font-sans font-semibold text-slate-800">{methodText}</dd>
          </div>
        </dl>

        <div className="mt-3 space-y-1.5 border-t border-dashed border-slate-300 pt-3">
          {receipt.previousBalance != null && (
            <div className="flex justify-between text-slate-600">
              <span>{copy.prevBalance}</span>
              <span>{formatLkr(receipt.previousBalance)}</span>
            </div>
          )}
          <div className="flex justify-between rounded-xl bg-emerald-50 px-3 py-2 text-sm font-black text-emerald-900">
            <span>{copy.paidNow}</span>
            <span>{formatLkr(receipt.amountPaid)}</span>
          </div>
          <div className="flex justify-between pt-1 text-sm font-bold">
            <span>{copy.remaining}</span>
            <span className={receipt.remainingBalance <= 0 ? "text-emerald-700" : "text-amber-700"}>
              {receipt.remainingBalance <= 0
                ? copy.settledFull
                : formatLkr(receipt.remainingBalance)}
            </span>
          </div>
          {receipt.note && (
            <p className="pt-1 font-sans text-xs text-slate-600">
              {copy.note}: {receipt.note}
            </p>
          )}
        </div>

        <p className="mt-4 border-t border-dashed border-slate-200 pt-2.5 text-center font-sans text-[11px] text-slate-500">
          {copy.thankYou}
        </p>
      </div>
    </Dialog>
  );
}
