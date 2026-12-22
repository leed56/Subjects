"use client";

import type { Sale } from "@/lib/store/types";
import { calculateReceiptSavings, type BusinessInfo } from "@/lib/invoice";
import { translateGroceryNameToSinhala } from "@/lib/grocery-localization";

export type ThermalReceiptLang = "si" | "en" | "ta";

interface ThermalSupermarketReceiptProps {
  sale: Sale;
  business: BusinessInfo;
  width: "80mm" | "58mm";
  receiptLang: ThermalReceiptLang;
  retailPriceByProductId?: Record<string, number>;
  sinhalaNameByProductId?: Record<string, string>;
  cashReceived?: number | null;
  changeDue?: number | null;
  isolatedPrintTarget?: boolean;
}

const COPY: Record<
  ThermalReceiptLang,
  {
    tel: string;
    billNo: string;
    customer: string;
    walkIn: string;
    qty: string;
    retailPrice: string;
    ourPrice: string;
    amount: string;
    billValue: string;
    discount: string;
    grandTotal: string;
    payments: string;
    change: string;
    savings: string;
    itemCount: string;
    thanks: string;
    payCash: string;
    payCard: string;
    payBank: string;
    payCheque: string;
    payCredit: string;
    payMixed: string;
  }
> = {
  si: {
    tel: "Phone",
    billNo: "බිල්පත් අංකය",
    customer: "පාරිභෝගික",
    walkIn: "",
    qty: "ප්‍රමාණය",
    retailPrice: "වෙළඳ මිල",
    ourPrice: "අපේ මිල",
    amount: "වටිනාකම",
    billValue: "බිල්පත් වටිනාකම",
    discount: "වට්ටම",
    grandTotal: "මුළු එකතුව",
    payments: "ගෙවීම්",
    change: "ඉතිරි මුදල",
    savings: "ඔබ ලැබූ ලාභය",
    itemCount: "භාණ්ඩ සංඛ්‍යාව",
    thanks: "ස්තූතියි.. නැවත එන්න..!",
    payCash: "Cash",
    payCard: "Card",
    payBank: "Bank",
    payCheque: "Cheque",
    payCredit: "ණය (Credit)",
    payMixed: "Mixed",
  },
  en: {
    tel: "Tel",
    billNo: "Invoice No",
    customer: "Customer",
    walkIn: "Walk-in",
    qty: "Qty",
    retailPrice: "Retail",
    ourPrice: "Our Price",
    amount: "Amount",
    billValue: "Bill Value",
    discount: "Discount",
    grandTotal: "Grand Total",
    payments: "Payments",
    change: "Balance",
    savings: "Your Savings",
    itemCount: "No. of Items",
    thanks: "Thank you.. Come again..!",
    payCash: "Cash",
    payCard: "Card",
    payBank: "Bank Transfer",
    payCheque: "Cheque",
    payCredit: "Credit (Naya)",
    payMixed: "Mixed",
  },
  ta: {
    tel: "தொலைபேசி",
    billNo: "பில் எண்",
    customer: "வாடிக்கையாளர்",
    walkIn: "",
    qty: "அளவு",
    retailPrice: "சந்தை விலை",
    ourPrice: "எமது விலை",
    amount: "தொகை",
    billValue: "பில் தொகை",
    discount: "தள்ளுபடி",
    grandTotal: "மொத்த தொகை",
    payments: "கட்டணங்கள்",
    change: "மீதி பணம்",
    savings: "உங்கள் சேமிப்பு",
    itemCount: "பொருட்கள் எண்ணிக்கை",
    thanks: "நன்றி.. மீண்டும் வாருங்கள்..!",
    payCash: "Cash",
    payCard: "Card",
    payBank: "Bank",
    payCheque: "Cheque",
    payCredit: "கடன் (Credit)",
    payMixed: "Mixed",
  },
};

function formatMoney2(value: number): string {
  return (Number.isFinite(value) ? value : 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatQty3(value: number): string {
  return (Number.isFinite(value) ? value : 0).toFixed(3);
}

function formatReceiptDate(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { date: iso.slice(0, 10), time: "" };
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const time = d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  return { date: `${yyyy}-${mm}-${dd}`, time };
}

function tenderMethodLabel(method: Sale["paymentMethod"], copy: (typeof COPY)[ThermalReceiptLang]): string {
  switch (method) {
    case "cash":
      return copy.payCash;
    case "card":
      return copy.payCard;
    case "bank_transfer":
      return copy.payBank;
    case "cheque":
      return copy.payCheque;
    case "credit":
      return copy.payCredit;
    case "mixed":
      return copy.payMixed;
    default:
      return copy.payCash;
  }
}

export function ThermalSupermarketReceipt({
  sale,
  business,
  width,
  receiptLang,
  retailPriceByProductId,
  sinhalaNameByProductId,
  cashReceived,
  changeDue,
  isolatedPrintTarget = false,
}: ThermalSupermarketReceiptProps) {
  const copy = COPY[receiptLang];
  const summary = calculateReceiptSavings(sale, retailPriceByProductId);
  const billNo = sale.billNo ?? sale.id.slice(0, 8).toUpperCase();
  const { date, time } = formatReceiptDate(sale.date);
  const is58 = width === "58mm";

  const hasCashTender = sale.paymentMethod === "cash" && typeof cashReceived === "number" && cashReceived > 0;
  const paidDisplay = hasCashTender ? cashReceived : summary.netTotal;
  const computedChange =
    typeof changeDue === "number" && Number.isFinite(changeDue)
      ? Math.max(0, changeDue)
      : hasCashTender
        ? Math.max(0, cashReceived - summary.netTotal)
        : 0;

  return (
    <div
      className={`mx-auto bg-white text-slate-950 ${
        isolatedPrintTarget ? "print-receipt-target" : ""
      } ${
        is58
          ? "receipt-thermal-58 max-w-[58mm] px-2 py-2.5 text-[12px]"
          : "receipt-thermal-80 max-w-[80mm] px-3 py-3 text-[13.5px]"
      } rounded-xl border border-slate-200 shadow-sm print:max-w-none print:rounded-none print:border-0 print:shadow-none`}
      style={{ fontFamily: "var(--font-geist-sans), var(--font-sinhala), var(--font-tamil), system-ui, sans-serif" }}
    >
      {/* Top Cart Icon / Shop Logo + Header */}
      <div className="text-center">
        {business.logoDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={business.logoDataUrl}
            alt={business.name}
            className="mx-auto mb-1.5 max-h-10 max-w-[120px] object-contain"
          />
        ) : (
          <div className="mx-auto mb-1 flex justify-center text-slate-800" aria-hidden="true">
            <svg viewBox="0 0 36 28" className={is58 ? "h-6 w-8" : "h-7 w-9"} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 4h5l3.2 13.5h15.8l3-10H9.2" />
              <line x1="13" y1="7.5" x2="13" y2="17.5" />
              <line x1="18" y1="7.5" x2="18" y2="17.5" />
              <line x1="23" y1="7.5" x2="23" y2="17.5" />
              <line x1="10.2" y1="12.5" x2="27.5" y2="12.5" />
              <circle cx="13" cy="23" r="2.2" fill="currentColor" />
              <circle cx="24" cy="23" r="2.2" fill="currentColor" />
            </svg>
          </div>
        )}

        <h1 className={`${is58 ? "text-[16px]" : "text-[19px]"} font-extrabold leading-tight tracking-tight text-slate-950`}>
          {business.name}
        </h1>
        {business.address && (
          <p className={`mt-0.5 ${is58 ? "text-[11px]" : "text-[12.5px]"} leading-snug text-slate-800`}>{business.address}</p>
        )}
        {business.phone && (
          <p className={`mt-0.5 ${is58 ? "text-[11px]" : "text-[12.5px]"} font-semibold text-slate-800`}>
            {copy.tel} : {business.phone}
          </p>
        )}
      </div>

      {billNo.startsWith("LOCAL-") && <p className="mt-2 text-center font-black">
        {receiptLang === "si" ? "තාවකාලික බිල්පත · සමමුහුර්ත කිරීම ඉතිරි" : receiptLang === "ta" ? "தற்காலிக பில் · ஒத்திசைவு நிலுவை" : "PROVISIONAL · PENDING SYNC"}
      </p>}
      {/* Divider + Bill Meta */}
      <div className="mt-2 border-t border-slate-900 pt-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-bold text-slate-800">{copy.billNo} :</span>
          <span className={`${is58 ? "text-[14px]" : "text-[16px]"} font-mono font-black tracking-tight text-slate-950`}>
            {billNo}
          </span>
        </div>
        <div className={`mt-0.5 flex items-center justify-between font-mono ${is58 ? "text-[11px]" : "text-[12px]"} text-slate-800`}>
          <span>{date}</span>
          <span>{time}</span>
        </div>
        <div className={`mt-0.5 ${is58 ? "text-[11px]" : "text-[12.5px]"} text-slate-800`}>
          <span>{copy.customer} : </span>
          <span className="font-semibold">{sale.customerName || copy.walkIn}</span>
        </div>
      </div>

      {/* 4-Column Supermarket Header */}
      <div className={`mt-1.5 grid grid-cols-[1.05fr_1fr_1fr_1.15fr] border-y border-slate-900 py-1 ${is58 ? "text-[10.5px]" : "text-[11.5px]"} font-extrabold text-slate-950`}>
        <span>{copy.qty}</span>
        <span className="text-right">{copy.retailPrice}</span>
        <span className="text-right">{copy.ourPrice}</span>
        <span className="text-right">{copy.amount}</span>
      </div>

      {/* 2-Line Per Item Rows */}
      <div className="divide-y divide-dotted divide-slate-200 py-1">
        {summary.lines.map((line, index) => {
          const displayName =
            receiptLang === "si"
              ? sinhalaNameByProductId?.[line.productId] || translateGroceryNameToSinhala(line.productName)
              : line.productName;
          return (
          <div key={`${line.productId}-${index}`} className="py-1">
            <p className={`break-words ${is58 ? "text-[12px]" : "text-[13.5px]"} font-bold leading-snug text-slate-950`}>
              {displayName}
            </p>
            <div className={`mt-0.5 grid grid-cols-[1.05fr_1fr_1fr_1.15fr] font-mono ${is58 ? "text-[11.5px]" : "text-[13px]"} tabular-nums text-slate-900`}>
              <span>{formatQty3(line.qty)}</span>
              <span className="text-right">{formatMoney2(line.retailPrice)}</span>
              <span className="text-right">{formatMoney2(line.ourPrice)}</span>
              <span className="text-right font-extrabold">{formatMoney2(line.lineTotal)}</span>
            </div>
          </div>
          );
        })}
      </div>

      {/* Dashed Divider + Totals */}
      <div className="mt-1 border-t border-dashed border-slate-900 pt-1.5">
        <div className={`flex items-center justify-between ${is58 ? "text-[12px]" : "text-[13.5px]"} text-slate-900`}>
          <span className="font-semibold">{copy.billValue}</span>
          <span className="font-mono font-bold tabular-nums">{formatMoney2(summary.grossTotal)}</span>
        </div>
        {summary.discount > 0 && (
          <div className={`mt-0.5 flex items-center justify-between ${is58 ? "text-[12px]" : "text-[13.5px]"} text-slate-800`}>
            <span>{copy.discount}</span>
            <span className="font-mono tabular-nums">-{formatMoney2(summary.discount)}</span>
          </div>
        )}
        <div className={`mt-1 flex items-center justify-between ${is58 ? "text-[14px]" : "text-[16px]"} font-black text-slate-950`}>
          <span>{copy.grandTotal}</span>
          <span className="font-mono tabular-nums">{formatMoney2(summary.netTotal)}</span>
        </div>
      </div>

      {/* Payments Section */}
      <div className="mt-2">
        <p className={`text-center ${is58 ? "text-[11px]" : "text-[12px]"} font-bold text-slate-700`}>{copy.payments}</p>
        <div className={`mt-1 space-y-0.5 px-2 ${is58 ? "text-[12px]" : "text-[13.5px]"}`}>
          <div className="flex items-center justify-between font-semibold text-slate-900">
            <span>{tenderMethodLabel(sale.paymentMethod, copy)}</span>
            <span className="font-mono font-bold tabular-nums">{formatMoney2(paidDisplay)}</span>
          </div>
          <div className="flex items-center justify-between text-slate-800">
            <span>{copy.change}</span>
            <span className="font-mono font-bold tabular-nums">{formatMoney2(computedChange)}</span>
          </div>
        </div>
      </div>

      {/* Signature Sri Lankan Supermarket Savings Box ("ඔබ ලැබූ ලාභය") */}
      <div className="mt-2.5 flex items-center justify-between rounded-xl border-2 border-slate-900 px-3 py-1.5">
        <span className={`${is58 ? "text-[13px]" : "text-[15px]"} font-extrabold text-slate-950`}>
          {copy.savings}
        </span>
        <span className={`${is58 ? "text-[16px]" : "text-[20px]"} font-mono font-black tabular-nums text-slate-950`}>
          {formatMoney2(summary.totalSavings)}
        </span>
      </div>

      {/* Footer: Item Count + Thank You + Powered by LakBiz */}
      <div className="mt-2">
        <p className={`${is58 ? "text-[11px]" : "text-[12.5px]"} font-semibold text-slate-800`}>
          {copy.itemCount} <span className="ml-2 font-mono font-bold">{summary.itemLineCount.toFixed(1)}</span>
        </p>
        <p className={`mt-2 text-center ${is58 ? "text-[12px]" : "text-[13.5px]"} font-extrabold text-slate-950`}>
          {business.invoiceFooter?.trim() || copy.thanks}
        </p>
        <p className="mt-1 text-center text-[10.5px] text-slate-600">
          Powered by LakBiz POS
        </p>
      </div>
    </div>
  );
}
