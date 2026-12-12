"use client";

import { useEffect, useRef, useState } from "react";
import type { Sale } from "@/lib/store/types";
import type { BusinessInfo } from "@/lib/invoice";
import { taxInvoiceAmounts } from "@/lib/invoice";
import { printThermalElement } from "@/lib/print-receipt";
import { shareReceiptImageToWhatsApp } from "@/lib/receipt-image";
import { writePreferredThermalWidth } from "@/lib/receipt-snapshot-store";
import { MessageSendButton } from "@/components/messaging/message-send-button";
import {
  ThermalSupermarketReceipt,
  type ThermalReceiptLang,
} from "@/components/receipts/thermal-supermarket-receipt";
import { amountInWordsLkr, formatLkr } from "@/lib/format";
import { useLocale } from "@/lib/i18n/locale-provider";
import { paymentLabel } from "@/lib/i18n/payment";

interface InvoiceViewProps {
  sale: Sale;
  business: BusinessInfo;
  customerPhone?: string;
  customerAddress?: string;
  customerVatNumber?: string;
  retailPriceByProductId?: Record<string, number>;
  sinhalaNameByProductId?: Record<string, string>;
  cashReceived?: number | null;
  changeDue?: number | null;
  defaultFormat?: ReceiptFormat;
  showActions?: boolean;
}

type ReceiptFormat = "standard" | "thermal-80" | "thermal-58";
const RECEIPT_FORMAT_KEY = "lakbiz-receipt-format";
const RECEIPT_LANG_KEY = "lakbiz-receipt-lang";

export function InvoiceView({
  sale,
  business,
  customerPhone,
  customerAddress,
  customerVatNumber,
  retailPriceByProductId,
  sinhalaNameByProductId,
  cashReceived,
  changeDue,
  defaultFormat = "standard",
  showActions = true,
}: InvoiceViewProps) {
  const { t, locale } = useLocale();
  const [receiptFormat, setReceiptFormat] = useState<ReceiptFormat>(defaultFormat);
  const [receiptLang, setReceiptLang] = useState<ThermalReceiptLang>("si");
  const [sharingImage, setSharingImage] = useState(false);
  const [shareHint, setShareHint] = useState<string | null>(null);
  const thermalRef = useRef<HTMLDivElement | null>(null);
  const billNo = sale.billNo ?? sale.id.slice(0, 8).toUpperCase();
  const dateLocale = locale === "si" ? "si-LK" : locale === "ta" ? "ta-LK" : "en-LK";

  useEffect(() => {
    try {
      const saved = localStorage.getItem(RECEIPT_FORMAT_KEY);
      if (saved === "standard" || saved === "thermal-80" || saved === "thermal-58") {
        setReceiptFormat(saved);
      }
      const savedLang = localStorage.getItem(RECEIPT_LANG_KEY);
      if (savedLang === "si" || savedLang === "en" || savedLang === "ta") {
        setReceiptLang(savedLang);
      }
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }, []);

  const chooseReceiptFormat = (next: ReceiptFormat) => {
    setReceiptFormat(next);
    try {
      localStorage.setItem(RECEIPT_FORMAT_KEY, next);
      if (next === "thermal-58") writePreferredThermalWidth("58mm");
      if (next === "thermal-80") writePreferredThermalWidth("80mm");
    } catch {
      // Ignore storage errors.
    }
  };

  const chooseReceiptLang = (next: ThermalReceiptLang) => {
    setReceiptLang(next);
    try {
      localStorage.setItem(RECEIPT_LANG_KEY, next);
    } catch {
      // Ignore storage errors.
    }
  };

  const isThermal = receiptFormat !== "standard";
  const amounts = taxInvoiceAmounts(sale, business);
  const isTaxInvoice = amounts.isTaxInvoice;
  const discount = sale.discount ?? 0;
  const gross = sale.lines.reduce((s, l) => s + l.unitPrice * l.qty, 0);
  const showBuyer =
    Boolean(sale.customerName || customerAddress || customerPhone || customerVatNumber);

  return (
    <div>
      {showActions && (
        <div className="no-print mb-6 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
              {locale === "si" ? "මුද්‍රණ කඩදාසි:" : locale === "ta" ? "அச்சு அளவு:" : "Receipt size:"}
            </span>
            {(
              [
                { id: "standard" as const, label: locale === "si" ? "සාමාන්‍ය (A4)" : locale === "ta" ? "சாதாரண (A4)" : "Standard (A4)" },
                { id: "thermal-80" as const, label: "80mm Thermal" },
                { id: "thermal-58" as const, label: "58mm Thermal" },
              ]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={receiptFormat === opt.id}
                onClick={() => chooseReceiptFormat(opt.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                  receiptFormat === opt.id
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:border-teal-300"
                }`}
              >
                {opt.label}
              </button>
            ))}
            {isThermal && (
              <div className="ml-2 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                {(
                  [
                    { id: "si" as const, label: "සිංහල" },
                    { id: "en" as const, label: "EN" },
                    { id: "ta" as const, label: "தமிழ்" },
                  ]
                ).map((langOpt) => (
                  <button
                    key={langOpt.id}
                    type="button"
                    onClick={() => chooseReceiptLang(langOpt.id)}
                    className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${
                      receiptLang === langOpt.id
                        ? "bg-teal-600 text-white"
                        : "text-slate-600 hover:bg-white"
                    }`}
                  >
                    {langOpt.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => {
                if (isThermal && thermalRef.current) {
                  printThermalElement(
                    thermalRef.current,
                    receiptFormat === "thermal-58" ? "58mm" : "80mm",
                  );
                } else {
                  window.print();
                }
              }}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
            >
              {t("bills.print")}
            </button>
            <button
              type="button"
              disabled={sharingImage}
              onClick={async () => {
                setSharingImage(true);
                setShareHint(null);
                try {
                  const outcome = await shareReceiptImageToWhatsApp({
                    sale,
                    business,
                    receiptLang,
                    retailPriceByProductId,
                    sinhalaNameByProductId,
                    cashReceived,
                    changeDue,
                    customerPhone,
                  });
                  if (outcome === "copied_and_opened") {
                    setShareHint(
                      locale === "si"
                        ? "බිල පිටපත් විය! WhatsApp හි Ctrl+V ඔබා යවන්න."
                        : locale === "ta"
                          ? "பில் நகலெடுக்கப்பட்டது! WhatsApp-இல் Ctrl+V அழுத்தி அனுப்பவும்."
                          : "Invoice copied! Press Ctrl+V in WhatsApp to send.",
                    );
                  } else if (outcome === "downloaded_and_opened") {
                    setShareHint(
                      locale === "si"
                        ? "බිල බාගත විය — WhatsApp හි අමුණා යවන්න."
                        : locale === "ta"
                          ? "பில் பதிவிறக்கப்பட்டது — WhatsApp-இல் இணைத்து அனுப்பவும்."
                          : "Invoice PNG downloaded — attach it in WhatsApp.",
                    );
                  }
                } finally {
                  setSharingImage(false);
                }
              }}
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
            >
              {sharingImage
                ? "..."
                : locale === "si"
                  ? "WhatsApp බිල"
                  : locale === "ta"
                    ? "WhatsApp பில்"
                    : "WhatsApp Invoice"}
            </button>
            <MessageSendButton
              phone={customerPhone}
              recipientName={sale.customerName ?? t("common.customer")}
              context={{ type: "sale", sale, business }}
              defaultTemplate="bill_receipt"
              contextId={sale.id}
              variant="compact"
            />
            <MessageSendButton
              phone={customerPhone}
              recipientName={sale.customerName ?? t("common.customer")}
              context={{ type: "sale", sale, business }}
              defaultTemplate="sales_quote"
              contextId={sale.id}
              variant="compact"
              label={t("bills.quote_whatsapp")}
            />
          </div>
          {shareHint && (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900">
              {shareHint}
            </p>
          )}
        </div>
      )}

      {isThermal ? (
        <div ref={thermalRef}>
          <ThermalSupermarketReceipt
            sale={sale}
            business={business}
            width={receiptFormat === "thermal-58" ? "58mm" : "80mm"}
            receiptLang={receiptLang}
            retailPriceByProductId={retailPriceByProductId}
            sinhalaNameByProductId={sinhalaNameByProductId}
            cashReceived={cashReceived}
            changeDue={changeDue}
          />
        </div>
      ) : (
      <article
        className={`invoice-paper mx-auto max-w-2xl rounded-xl border bg-white p-7 text-[15px] shadow-sm ${
          isTaxInvoice ? "tax-invoice-paper border-slate-900" : "border-slate-200"
        }`}
      >
        {isTaxInvoice && (
          <div className="mb-4 border-2 border-slate-900 px-3 py-2 text-center">
            <p className="text-lg font-bold uppercase tracking-wide text-slate-900">
              {t("inv.tax_invoice")}
            </p>
            <p className="text-xs font-semibold text-slate-600">බදු ඉන්වොයිසිය</p>
          </div>
        )}

        <header className="border-b border-dashed border-slate-300 pb-4 text-center">
          {business.logoDataUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={business.logoDataUrl}
              alt={business.name}
              className="mx-auto mb-2 h-16 w-auto object-contain"
            />
          )}
          <h1 className="text-xl font-bold text-slate-900">{business.name}</h1>
          {business.nameSi && (
            <p className="text-sm text-slate-600">{business.nameSi}</p>
          )}
          {business.address && (
            <p className="mt-1 text-xs text-slate-500">{business.address}</p>
          )}
          {(business.phone || business.email) && (
            <p className="text-xs text-slate-500">
              {business.phone && `${t("bills.tel")}: ${business.phone}`}
              {business.phone && business.email && " · "}
              {business.email}
            </p>
          )}
          {business.brNumber && (
            <p className="text-xs text-slate-500">
              {t("shop.br_number")}: {business.brNumber}
            </p>
          )}
          {business.vatRegistered && business.vatNumber && (
            <p className="text-xs text-slate-500">
              {t("vat.vat_number")}: {business.vatNumber}
            </p>
          )}
          {business.tin && (
            <p className="text-xs text-slate-500">TIN: {business.tin}</p>
          )}
        </header>

        {isTaxInvoice && (
          <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
            <div className="rounded border border-slate-300 p-2 text-left">
              <p className="font-bold uppercase text-slate-700">{t("inv.seller")}</p>
              <p className="mt-1 font-semibold text-slate-900">{business.name}</p>
              {business.address && <p className="text-slate-600">{business.address}</p>}
              {business.vatNumber && (
                <p className="text-slate-600">
                  {t("inv.vat_reg_no")}: {business.vatNumber}
                </p>
              )}
              {business.tin && <p className="text-slate-600">TIN: {business.tin}</p>}
              {business.brNumber && (
                <p className="text-slate-600">
                  {t("shop.br_number")}: {business.brNumber}
                </p>
              )}
            </div>
            {showBuyer && (
              <div className="rounded border border-slate-300 p-2 text-left">
                <p className="font-bold uppercase text-slate-700">{t("inv.buyer")}</p>
                {sale.customerName && (
                  <p className="mt-1 font-semibold text-slate-900">{sale.customerName}</p>
                )}
                {customerAddress && <p className="text-slate-600">{customerAddress}</p>}
                {customerPhone && <p className="text-slate-600">{customerPhone}</p>}
                {customerVatNumber && (
                  <p className="text-slate-600">
                    {t("inv.vat_reg_no")}: {customerVatNumber}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {!isTaxInvoice && (
          <p className="mt-3 text-center text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
            {t("inv.invoice")}
          </p>
        )}

        {isTaxInvoice && (
          <p className="mt-3 text-center text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
            {t("inv.bill_no")}: {billNo}
          </p>
        )}

        <div className="mt-3 space-y-1 text-sm text-slate-600">
          {!isTaxInvoice && (
            <div className="flex justify-between">
              <span>{t("inv.bill_no")}</span>
              <span className="font-mono font-medium text-slate-900">{billNo}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>{t("common.date")}</span>
            <span>{new Date(sale.date).toLocaleString(dateLocale)}</span>
          </div>
          {sale.customerName && (
            <div className="flex justify-between">
              <span>{t("common.customer")}</span>
              <span className="font-medium text-slate-900">
                {sale.customerName}
              </span>
            </div>
          )}
          {customerPhone && (
            <div className="flex justify-between">
              <span>{t("common.phone")}</span>
              <span>{customerPhone}</span>
            </div>
          )}
          {customerAddress && (
            <div className="flex justify-between gap-4">
              <span>{t("common.address")}</span>
              <span className="text-right">{customerAddress}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>{t("common.payment")}</span>
            <span>{paymentLabel(t, sale.paymentMethod)}</span>
          </div>
        </div>

        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-slate-500">
              <th className="py-2">{t("bills.item")}</th>
              <th className="py-2 text-right">{t("common.qty")}</th>
              <th className="py-2 text-right">{t("inv.unit_price")}</th>
              <th className="py-2 text-right">{t("bills.amount")}</th>
            </tr>
          </thead>
          <tbody>
            {sale.lines.map((line, i) => (
              <tr key={i} className="border-b border-slate-100">
                <td className="py-2 text-slate-800">{line.productName}</td>
                <td className="py-2 text-right">{line.qty}</td>
                <td className="py-2 text-right tabular-nums">
                  {formatLkr(line.unitPrice)}
                </td>
                <td className="py-2 text-right tabular-nums">
                  {formatLkr(line.unitPrice * line.qty)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-4 space-y-1 border-t border-dashed border-slate-300 pt-3 text-sm">
          {discount > 0 && (
            <>
              <div className="flex justify-between text-slate-600">
                <span>{t("sales.gross")}</span>
                <span className="tabular-nums">{formatLkr(gross)}</span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>{t("sales.discount")}</span>
                <span className="tabular-nums">-{formatLkr(discount)}</span>
              </div>
            </>
          )}
          {isTaxInvoice && (
            <>
              <div className="flex justify-between text-slate-600">
                <span>{t("inv.taxable_amount")}</span>
                <span className="tabular-nums">{formatLkr(amounts.subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>{t("vat.output_vat")} (18%)</span>
                <span className="tabular-nums">{formatLkr(amounts.vat)}</span>
              </div>
            </>
          )}
          <div className="flex justify-between text-lg font-bold text-slate-900">
            <span>{t("inv.total")}</span>
            <span className="tabular-nums">{formatLkr(sale.total)}</span>
          </div>
          {!isThermal && (
            <p className="pt-1 text-xs italic text-slate-500">
              {amountInWordsLkr(sale.total)}
            </p>
          )}
          {sale.paymentMethod === "credit" && (
            <p className="mt-2 text-center text-xs text-amber-700">
              {t("bills.credit_note")}
            </p>
          )}
        </div>

        <footer className="mt-6 text-center text-xs text-slate-400">
          {business.invoiceFooter && (
            <p className="mb-2 whitespace-pre-line text-slate-500">
              {business.invoiceFooter}
            </p>
          )}
          {isTaxInvoice && (
            <p className="mt-3 text-left text-[10px] leading-relaxed text-slate-500">
              {t("inv.compliance_note")}
            </p>
          )}
          {t("bills.thank_you")}
          <br />
          {t("inv.footer")}
        </footer>
      </article>
      )}
    </div>
  );
}
