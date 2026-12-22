"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BillsIcon, CloseIcon } from "@/components/ui/icons";
import { LK_BANKS } from "@/lib/banks";
import { customerPrimaryLabel } from "@/lib/contact-type";
import { formatLkrFixed, fromMinorUnits, toMinorUnits } from "@/lib/format";
import { PAYMENT_OPTIONS, paymentLabel } from "@/lib/i18n/payment";
import type { Locale } from "@/lib/i18n/translations";
import { isValidSlMobile } from "@/lib/messaging/phone";
import {
  validateCashTenderPayment,
  type CheckoutTenderKind,
} from "@/lib/retail-tender-checkout";
import type { Customer } from "@/lib/store/types";

export type DiscountMode = "fixed" | "percent";

export interface PosPaymentPanelProps {
  locale: Locale;
  t: (key: string) => string;
  groceryPos: boolean;
  testMode: boolean;
  canWrite: boolean;
  disabledHint?: string | null;
  saving: boolean;
  identityBlocked: boolean;
  hasLines: boolean;
  hasRecentSales: boolean;

  // Totals (exact minor-unit-safe numbers)
  gross: number;
  discountMode: DiscountMode;
  discountValue: number | "";
  discountClamped: number;
  netTotal: number;
  billVat: { subtotal: number; vat: number } | null;
  onDiscountModeChange: (mode: DiscountMode) => void;
  onDiscountValueChange: (value: number | "") => void;

  // Customer
  customers: Customer[];
  customerId: string;
  selectedCustomer?: Customer;
  walkInName: string;
  walkInPhone: string;
  onSelectCustomer: (customerId: string) => void;
  onWalkInNameChange: (value: string) => void;
  onWalkInPhoneChange: (value: string) => void;

  // WhatsApp Quotation (secondary)
  quoteWaUrl: string;
  canApiWhatsApp: boolean;
  recipientPhone?: string;
  sendingQuoteApi: boolean;
  quoteApiFeedback: { ok: boolean; message: string } | null;
  onSendQuoteApi: () => void;

  // Payment methods & allocations
  payment: CheckoutTenderKind;
  splitPayment: boolean;
  primaryAmount: number | "";
  secondaryPayment: CheckoutTenderKind;
  secondaryAmount: number | "";
  cashReceived: number | "";
  chequeNo: string;
  chequeBank: string;
  chequeDate: string;
  postDated: boolean;
  onSelectPaymentMode: (mode: CheckoutTenderKind | "split") => void;
  onChangeSplitPrimaryMethod: (method: CheckoutTenderKind) => void;
  onChangeSplitPrimaryAmount: (value: number | "") => void;
  onChangeSplitSecondaryMethod: (method: CheckoutTenderKind) => void;
  onChangeSplitSecondaryAmount: (value: number | "") => void;
  onFillSplitRemaining: (slot: "primary" | "secondary") => void;
  onCashReceivedChange: (value: number | "") => void;
  onChequeNoChange: (value: string) => void;
  onChequeBankChange: (value: string) => void;
  onChequeDateChange: (value: string) => void;
  onPostDatedChange: (value: boolean) => void;

  // Optional previous credit (Naya) overpayment settlement
  applyExtraToOldCredit: boolean;
  onApplyExtraToOldCreditChange: (value: boolean) => void;

  // Actions
  testCopy: {
    noPayment: string;
    save: string;
    update: string;
  };
  editingTestBillId: string | null;
  onPreviewInvoice: () => void;
  onCompleteSale: () => void;
}

const DENOMINATIONS = [500, 1000, 2000, 5000] as const;

export function PosPaymentPanel(props: PosPaymentPanelProps) {
  const {
    locale,
    t,
    groceryPos,
    testMode,
    canWrite,
    disabledHint,
    saving,
    identityBlocked,
    hasLines,
    hasRecentSales,
    gross,
    discountMode,
    discountValue,
    discountClamped,
    netTotal,
    billVat,
    onDiscountModeChange,
    onDiscountValueChange,
    customers,
    customerId,
    selectedCustomer,
    walkInName,
    walkInPhone,
    onSelectCustomer,
    onWalkInNameChange,
    onWalkInPhoneChange,
    quoteWaUrl,
    canApiWhatsApp,
    recipientPhone,
    sendingQuoteApi,
    quoteApiFeedback,
    onSendQuoteApi,
    payment,
    splitPayment,
    primaryAmount,
    secondaryPayment,
    secondaryAmount,
    cashReceived,
    chequeNo,
    chequeBank,
    chequeDate,
    postDated,
    onSelectPaymentMode,
    onChangeSplitPrimaryMethod,
    onChangeSplitPrimaryAmount,
    onChangeSplitSecondaryMethod,
    onChangeSplitSecondaryAmount,
    onFillSplitRemaining,
    onCashReceivedChange,
    onChequeNoChange,
    onChequeBankChange,
    onChequeDateChange,
    onPostDatedChange,
    applyExtraToOldCredit,
    onApplyExtraToOldCreditChange,
    testCopy,
    editingTestBillId,
    onPreviewInvoice,
    onCompleteSale,
  } = props;

  const si = locale === "si";
  const ta = locale === "ta";
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [customerQuery, setCustomerQuery] = useState("");
  const customerDialogRef = useRef<HTMLDialogElement>(null);
  const paymentScrollRef = useRef<HTMLDivElement>(null);

  const netCents = Math.max(0, toMinorUnits(netTotal));
  const primaryCents = splitPayment
    ? primaryAmount === "" ? 0 : Math.max(0, toMinorUnits(Number(primaryAmount)))
    : netCents;
  const secondaryCents = splitPayment
    ? secondaryAmount === "" ? 0 : Math.max(0, toMinorUnits(Number(secondaryAmount)))
    : 0;
  const allocatedCents = splitPayment ? primaryCents + secondaryCents : netCents;
  const remainingCents = netCents - allocatedCents;

  const cashCents = splitPayment
    ? (payment === "cash" ? primaryCents : 0) + (secondaryPayment === "cash" ? secondaryCents : 0)
    : payment === "cash"
      ? netCents
      : 0;
  const creditCents = splitPayment
    ? (payment === "credit" ? primaryCents : 0) + (secondaryPayment === "credit" ? secondaryCents : 0)
    : payment === "credit"
      ? netCents
      : 0;
  const hasChequeComponent = payment === "cheque" || (splitPayment && secondaryPayment === "cheque");
  const hasCreditComponent = creditCents > 0 || (!splitPayment && payment === "credit") || (splitPayment && (payment === "credit" || secondaryPayment === "credit"));
  const hasCashComponent = cashCents > 0;
  const paidNowCents = Math.max(0, allocatedCents - creditCents);

  const cashTenderAmount = fromMinorUnits(cashCents);
  const creditTenderAmount = fromMinorUnits(creditCents);
  const cashValidation = validateCashTenderPayment(cashTenderAmount, cashReceived);

  const prevCreditCents = selectedCustomer ? Math.max(0, toMinorUnits(selectedCustomer.creditBalance)) : 0;
  const newCreditBalanceCents = prevCreditCents + creditCents;
  const creditLimitCents =
    selectedCustomer?.creditLimit != null ? toMinorUnits(selectedCustomer.creditLimit) : null;
  const creditLimitExceeded =
    creditCents > 0 && creditLimitCents != null && newCreditBalanceCents > creditLimitCents;

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    const matches = customers
      .filter((c) => {
        if (!q) return true;
        const hay = `${customerPrimaryLabel(c)} ${c.name} ${c.phone ?? ""}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 25);
    // Keep the selected customer's option present, even when it is outside
    // the first 25 results. Otherwise a native select displays Walk-in.
    if (selectedCustomer && !matches.some((c) => c.id === selectedCustomer.id)) {
      return [selectedCustomer, ...matches];
    }
    return matches;
  }, [customers, customerQuery, selectedCustomer]);

  // Compute exact validation blocker (if any) when cart has items
  const validationError = (() => {
    if (!hasLines || testMode) return null;
    if (netCents <= 0) {
      return si
        ? "විකිණීමේ මුළු වටිනාකම ශූන්‍යයට වඩා වැඩි විය යුතුයි."
        : ta
          ? "மொத்த தொகை பூஜ்ஜியத்தை விட அதிகமாக இருக்க வேண்டும்."
          : "Invoice total must be greater than Rs. 0.00.";
    }
    if (splitPayment) {
      if (payment === secondaryPayment) {
        return si
          ? "බෙදා ගෙවීම සඳහා වෙනස් ගෙවීම් ක්‍රම දෙකක් තෝරන්න."
          : ta
            ? "பிரித்து செலுத்த இரு வேறு முறைகளைத் தேர்ந்தெடுக்கவும்."
            : "Choose two different payment methods for a split payment.";
      }
      if (primaryCents <= 0 || secondaryCents <= 0) {
        return si
          ? "ගෙවීම් දෙකටම ශූන්‍යයට වඩා වැඩි මුදලක් ඇතුළත් කරන්න."
          : ta
            ? "இரு கட்டணங்களுக்கும் பூஜ்ஜியத்திற்கு மேல் தொகை உள்ளிடவும்."
            : "Enter a positive amount for both Payment 1 and Payment 2.";
      }
      if (remainingCents > 0) {
        return si
          ? `තව ${formatLkrFixed(fromMinorUnits(remainingCents))}ක් වෙන් කිරීමට ඇත.`
          : ta
            ? `மேலும் ${formatLkrFixed(fromMinorUnits(remainingCents))} ஒதுக்க வேண்டும்.`
            : `Remaining to allocate: ${formatLkrFixed(fromMinorUnits(remainingCents))}. Allocations must equal the invoice total.`;
      }
      if (remainingCents < 0) {
        return si
          ? `වෙන් කළ මුදල ඉන්වොයිසියට වඩා ${formatLkrFixed(fromMinorUnits(Math.abs(remainingCents)))}ක් වැඩියි.`
          : ta
            ? `ஒதுக்கிய தொகை பில்லை விட ${formatLkrFixed(fromMinorUnits(Math.abs(remainingCents)))} அதிகம்.`
            : `Over-allocated by ${formatLkrFixed(fromMinorUnits(Math.abs(remainingCents)))}. Reduce one payment amount.`;
      }
    }
    if (hasCreditComponent && !customerId) {
      return t("sales.credit_need_customer");
    }
    if (creditLimitExceeded && selectedCustomer?.creditLimit != null) {
      return t("sales.credit_limit_exceeded")
        .replace("{{limit}}", formatLkrFixed(selectedCustomer.creditLimit))
        .replace("{{balance}}", formatLkrFixed(fromMinorUnits(newCreditBalanceCents)));
    }
    if (hasChequeComponent && (!chequeNo.trim() || !chequeBank.trim() || !chequeDate)) {
      return si
        ? "චෙක්පත් අංකය, බැංකුව සහ දිනය ඇතුළත් කරන්න."
        : ta
          ? "காசோலை எண், வங்கி மற்றும் திகதியை உள்ளிடவும்."
          : "Enter cheque number, bank, and date.";
    }
    if (hasCashComponent && !cashValidation.valid) {
      return si
        ? `ලැබුණු මුදල ${formatLkrFixed(cashValidation.shortfall)}කින් අඩුයි.`
        : ta
          ? `பெறப்பட்ட பணம் ${formatLkrFixed(cashValidation.shortfall)} குறைவாக உள்ளது.`
          : `Cash received is short by ${formatLkrFixed(cashValidation.shortfall)}. Use Split Payment for partial cash + credit.`;
    }
    return null;
  })();

  const primaryActionLabel = useMemo(() => {
    if (saving) return t("common.saving");
    if (testMode) return editingTestBillId ? testCopy.update : testCopy.save;
    if (identityBlocked) {
      return si ? "Checkout අවශ්‍යතා සම්පූර්ණ කරන්න" : "Complete checkout requirements";
    }
    if (splitPayment) {
      return si ? "බෙදා ගෙවීම සම්පූර්ණ කරන්න" : ta ? "பிரித்த கட்டணத்தை முடிக்கவும்" : "Complete Split Payment";
    }
    switch (payment) {
      case "cash":
        return si ? "මුදල් විකිණීම සම්පූර්ණ කරන්න" : ta ? "பண விற்பனையை முடிக்கவும்" : "Complete Cash Sale";
      case "card":
        return si ? "කාඩ් ගෙවීම සම්පූර්ණ කරන්න" : ta ? "அட்டை விற்பனையை முடிக்கவும்" : "Complete Card Sale";
      case "bank_transfer":
        return si ? "බැංකු ගෙවීම සම්පූර්ණ කරන්න" : ta ? "வங்கி பரிமாற்றத்தை முடிக்கவும்" : "Complete Bank Transfer";
      case "cheque":
        return si ? "චෙක්පත් ගෙවීම සම්පූර්ණ කරන්න" : ta ? "காசோலை விற்பனையை முடிக்கவும்" : "Complete Cheque Sale";
      case "credit":
        return si ? "ණය විකිණීම සම්පූර්ණ කරන්න" : ta ? "கடன் விற்பனையை முடிக்கவும்" : "Complete Credit Sale";
    }
  }, [saving, testMode, editingTestBillId, testCopy, identityBlocked, splitPayment, payment, si, ta, t]);

  const methodShortLabel = (method: CheckoutTenderKind) => {
    if (method === "bank_transfer") return si ? "බැංකු" : ta ? "வங்கி" : "Bank";
    return paymentLabel(t, method);
  };

  const activeMode: CheckoutTenderKind | "split" = splitPayment ? "split" : payment;
  const showCustomerSection = customerPickerOpen || (!groceryPos && hasCreditComponent && !customerId);

  // Payment mode changes should reveal the newly selected payment's fields.
  useEffect(() => {
    if (groceryPos) paymentScrollRef.current?.scrollTo({ top: 0 });
  }, [activeMode, groceryPos]);
  const canSubmit = hasLines && canWrite && !saving && !identityBlocked && netCents > 0 && !validationError;

  const paymentMethods = (
    <div>
      <p className={groceryPos ? "sr-only" : "mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500"}>
        {t("common.payment")}
      </p>
      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={t("common.payment")}>
        {([
          "cash",
          "card",
          "bank_transfer",
          "cheque",
          "credit",
          "split",
        ] as const).map((mode) => {
          const selected = activeMode === mode;
          const label =
            mode === "split"
              ? si ? "බෙදා ගෙවීම" : ta ? "பிரித்து" : "Split"
              : methodShortLabel(mode);
          return (
            <button
              key={mode}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelectPaymentMode(mode)}
              className={`${groceryPos ? "min-h-8" : "h-9"} rounded-lg border px-2 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${
                selected
                  ? "border-teal-700 bg-teal-700 text-white shadow-xs"
                  : "border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50/60"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );

  const customerFields = (
    <div className={groceryPos ? "space-y-3 p-4" : "mt-2.5 space-y-2 border-t border-slate-200/80 pt-2.5"}>
      <input
        type="search"
        value={customerQuery}
        onChange={(e) => setCustomerQuery(e.target.value)}
        placeholder={
          si
            ? "පාරිභෝගිකයා නම හෝ දුරකථනයෙන් සොයන්න…"
            : ta
              ? "வாடிக்கையாளர் பெயர் அல்லது தொலைபேசி தேடு…"
              : "Search customer by name or phone…"
        }
        aria-label={si ? "පාරිභෝගිකයා සොයන්න" : ta ? "வாடிக்கையாளரைத் தேடு" : "Search customer"}
        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
      />
      <select
        aria-label={t("common.customer")}
        value={customerId}
        onChange={(event) => {
          onSelectCustomer(event.target.value);
          if (event.target.value) {
            setCustomerQuery("");
            if (!groceryPos) setCustomerPickerOpen(false);
          }
        }}
        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-900 outline-none focus:border-teal-500"
      >
        <option value="" disabled={groceryPos && hasCreditComponent}>
          {groceryPos && hasCreditComponent
            ? si ? "පාරිභෝගිකයෙකු තෝරන්න" : ta ? "வாடிக்கையாளரைத் தேர்ந்தெடு" : "Select a customer"
            : t("sales.walk_in_label")}
        </option>
        {filteredCustomers.map((customer) => (
          <option key={customer.id} value={customer.id}>
            {customerPrimaryLabel(customer)}
            {customer.creditBalance > 0
              ? ` (${t("sales.owes")} ${formatLkrFixed(customer.creditBalance)})`
              : ""}
          </option>
        ))}
      </select>

      {!customerId && !hasCreditComponent && (
        <div className={groceryPos ? "grid gap-2 sm:grid-cols-2" : "grid grid-cols-2 gap-2"}>
          <input
            value={walkInName}
            placeholder={t("sales.walkin_name")}
            aria-label={t("sales.walkin_name")}
            onChange={(e) => onWalkInNameChange(e.target.value)}
            className={`${groceryPos ? "h-10" : "h-8"} w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 outline-none focus:border-teal-500`}
          />
          <input
            type="tel"
            inputMode="tel"
            placeholder="07X XXX XXXX"
            aria-label={si ? "දුරකථන අංකය" : ta ? "தொலைபேசி எண்" : "Phone number"}
            value={walkInPhone}
            onChange={(e) => onWalkInPhoneChange(e.target.value)}
            className={`${groceryPos ? "h-10" : "h-8"} w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 outline-none focus:border-teal-500`}
          />
        </div>
      )}

      {/* Secondary WhatsApp Quotation (explicitly labeled Quotation, not Invoice) */}
      {hasLines && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <a
            href={quoteWaUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex ${groceryPos ? "min-h-10" : "h-8"} flex-1 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100`}
          >
            {t("bills.quote_whatsapp")}
          </a>
          {canApiWhatsApp && (
            <button
              type="button"
              disabled={sendingQuoteApi || !isValidSlMobile(recipientPhone)}
              title={!isValidSlMobile(recipientPhone) ? t("msg.phone_invalid") : undefined}
              onClick={onSendQuoteApi}
              className={`inline-flex ${groceryPos ? "min-h-10" : "h-8"} flex-1 items-center justify-center rounded-lg border border-teal-200 bg-teal-50 px-2.5 text-[11px] font-bold text-teal-800 hover:bg-teal-100 disabled:opacity-40`}
            >
              {sendingQuoteApi ? t("msg.sending") : t("msg.send_api_whatsapp")}
            </button>
          )}
        </div>
      )}
      {quoteApiFeedback && (
        <p className={`text-[11px] font-semibold ${quoteApiFeedback.ok ? "text-emerald-700" : "text-amber-800"}`}>
          {quoteApiFeedback.message}
        </p>
      )}
    </div>
  );

  return (
    <div className={`flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm ${groceryPos ? "grocery-pos-payment-panel" : ""}`}>
      {/* Header: Checkout & Grand Total */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-3.5 py-2.5">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-teal-700">
            {si ? "ගෙවීම සහ අවසන් කිරීම" : ta ? "கட்டணம் & முடித்தல்" : "Payment & Checkout"}
          </p>
          {!groceryPos && (
            <p className="text-xs font-medium text-slate-500">
              {selectedCustomer
                ? selectedCustomer.name
                : walkInName.trim() || t("sales.walk_in_label")}
            </p>
          )}
        </div>
        {!groceryPos && (
          <div className="text-right">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {t("common.total")}
            </p>
            <p className="font-mono text-2xl font-extrabold tracking-tight tabular-nums text-slate-950">
              {formatLkrFixed(netTotal)}
            </p>
          </div>
        )}
      </div>

      {!testMode && groceryPos && (
        <div className="shrink-0 border-b border-slate-100 px-3.5 py-2">{paymentMethods}</div>
      )}

      {!testMode ? (
        <div
          ref={paymentScrollRef}
          className={groceryPos ? "grocery-pos-payment-scroll space-y-1.5 px-3 py-2" : "space-y-2.5 px-3.5 py-2.5"}
          role={groceryPos ? "region" : undefined}
          aria-label={groceryPos ? (si ? "ගෙවීම් විස්තර" : ta ? "கட்டண விவரங்கள்" : "Payment details") : undefined}
          tabIndex={groceryPos ? 0 : undefined}
        >
          {!groceryPos && paymentMethods}

          {/* 2. Single Searchable Customer Bar (never duplicated) */}
          <div className={`rounded-xl border border-slate-200 bg-slate-50/60 px-2.5 ${groceryPos ? "py-1.5" : "py-2"}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {t("common.customer")}
                  {hasCreditComponent && !customerId && (
                    <span className="ml-1.5 text-rose-600">
                      ({si ? "අවශ්‍යයි" : ta ? "தேவை" : "Required"})
                    </span>
                  )}
                </p>
                <p className="truncate text-xs font-bold text-slate-900" title={selectedCustomer ? customerPrimaryLabel(selectedCustomer) : walkInName.trim() || t("sales.walk_in_label")}>
                  {selectedCustomer
                    ? customerPrimaryLabel(selectedCustomer)
                    : walkInName.trim() || t("sales.walk_in_label")}
                  {selectedCustomer && (
                    <span className="ml-1.5 font-mono text-[11px] font-semibold text-amber-800">
                      · {si ? "ණය" : ta ? "கடன்" : "Bal"}: {formatLkrFixed(selectedCustomer.creditBalance)}
                    </span>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {selectedCustomer && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCustomer("");
                      setCustomerQuery("");
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                  >
                    {si ? "ඉවත්" : ta ? "நீக்கு" : "Clear"}
                  </button>
                )}
                <button
                  type="button"
                  aria-expanded={showCustomerSection}
                  aria-haspopup={groceryPos ? "dialog" : undefined}
                  aria-controls={groceryPos ? "grocery-pos-customer-dialog" : undefined}
                  onClick={() => {
                    if (groceryPos) {
                      const dialog = customerDialogRef.current;
                      if (dialog && !dialog.open) {
                        dialog.showModal();
                        dialog.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
                        setCustomerPickerOpen(true);
                      }
                    } else {
                      setCustomerPickerOpen((prev) => !prev);
                    }
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-teal-800 hover:border-teal-300 hover:bg-teal-50"
                >
                  {groceryPos
                    ? selectedCustomer || walkInName.trim() || walkInPhone.trim()
                      ? si ? "වෙනස් කරන්න" : ta ? "மாற்று" : "Edit"
                      : si ? "තෝරන්න" : ta ? "தேர்வு" : "Select"
                    : showCustomerSection
                      ? si ? "වසන්න" : ta ? "மூடு" : "Hide"
                      : si ? "තෝරන්න" : ta ? "தேர்வு" : "Select"}
                </button>
              </div>
            </div>

            {!groceryPos && showCustomerSection && customerFields}
            {groceryPos && (
              <dialog
                id="grocery-pos-customer-dialog"
                ref={customerDialogRef}
                aria-labelledby="grocery-pos-customer-title"
                onClose={() => {
                  setCustomerPickerOpen(false);
                  setCustomerQuery("");
                }}
                className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-950 shadow-2xl backdrop:bg-slate-950/50 backdrop:backdrop-blur-[1px]"
              >
                <div className="flex max-h-[85dvh] flex-col">
                  <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
                    <h2 id="grocery-pos-customer-title" className="text-base font-bold">
                      {si ? "පාරිභෝගික විස්තර" : ta ? "வாடிக்கையாளர் விவரங்கள்" : "Customer details"}
                    </h2>
                    <button type="button" onClick={() => customerDialogRef.current?.close()} aria-label={t("common.close")} className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">
                      <CloseIcon className="h-4 w-4" />
                    </button>
                  </header>
                  <div className="min-h-0 overflow-y-auto overscroll-contain">{customerFields}</div>
                  <footer className="flex shrink-0 justify-end border-t border-slate-100 px-4 py-3">
                    <button type="button" onClick={() => customerDialogRef.current?.close()} className="min-h-10 rounded-lg bg-teal-700 px-6 text-sm font-bold text-white hover:bg-teal-800">{t("common.done")}</button>
                  </footer>
                </div>
              </dialog>
            )}
          </div>

          {/* 3. Split Payment Allocation Panel (ONLY when Split is selected) */}
          {splitPayment && (
            <div className="space-y-2.5 rounded-xl border border-teal-200 bg-teal-50/40 p-3">
              <div className="flex items-center justify-between text-xs font-bold text-teal-950">
                <span>{si ? "ගෙවීම් බෙදා වෙන් කිරීම" : ta ? "கட்டணப் பிரிவு" : "Split Payment Allocation"}</span>
                <span className="font-mono">{formatLkrFixed(netTotal)}</span>
              </div>

              {/* Payment 1 */}
              <div className="grid grid-cols-[1fr_116px] items-center gap-2">
                <div>
                  <label className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    {si ? "ගෙවීම 1" : ta ? "கட்டணம் 1" : "Payment 1"}
                  </label>
                  <select
                    aria-label="Payment 1 method"
                    value={payment}
                    onChange={(e) => onChangeSplitPrimaryMethod(e.target.value as CheckoutTenderKind)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-900 outline-none focus:border-teal-500"
                  >
                    {(PAYMENT_OPTIONS as CheckoutTenderKind[]).map((m) => (
                      <option key={m} value={m}>
                        {paymentLabel(t, m)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="mb-0.5 flex items-center justify-between">
                    <label htmlFor="pos-split-amount-1" className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                      Rs.
                    </label>
                    {remainingCents > 0 && (
                      <button
                        type="button"
                        onClick={() => onFillSplitRemaining("primary")}
                        className="text-[10px] font-bold text-teal-700 hover:underline"
                      >
                        {si ? "ඉතිරිය" : ta ? "மீதி" : "Fill"}
                      </button>
                    )}
                  </div>
                  <input
                    id="pos-split-amount-1"
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="0.00"
                    value={primaryAmount}
                    onChange={(e) =>
                      onChangeSplitPrimaryAmount(e.target.value === "" ? "" : Number(e.target.value))
                    }
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-right font-mono text-xs font-bold text-slate-950 outline-none [appearance:textfield] focus:border-teal-500 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                </div>
              </div>

              {/* Payment 2 */}
              <div className="grid grid-cols-[1fr_116px] items-center gap-2">
                <div>
                  <label className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    {si ? "ගෙවීම 2" : ta ? "கட்டணம் 2" : "Payment 2"}
                  </label>
                  <select
                    aria-label="Payment 2 method"
                    value={secondaryPayment}
                    onChange={(e) => onChangeSplitSecondaryMethod(e.target.value as CheckoutTenderKind)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-900 outline-none focus:border-teal-500"
                  >
                    {(PAYMENT_OPTIONS as CheckoutTenderKind[])
                      .filter((m) => m !== payment)
                      .map((m) => (
                        <option key={m} value={m}>
                          {paymentLabel(t, m)}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <div className="mb-0.5 flex items-center justify-between">
                    <label htmlFor="pos-split-amount-2" className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                      Rs.
                    </label>
                    {remainingCents > 0 && (
                      <button
                        type="button"
                        onClick={() => onFillSplitRemaining("secondary")}
                        className="text-[10px] font-bold text-teal-700 hover:underline"
                      >
                        {si ? "ඉතිරිය" : ta ? "மீதி" : "Fill"}
                      </button>
                    )}
                  </div>
                  <input
                    id="pos-split-amount-2"
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="0.00"
                    value={secondaryAmount}
                    onChange={(e) =>
                      onChangeSplitSecondaryAmount(e.target.value === "" ? "" : Number(e.target.value))
                    }
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-right font-mono text-xs font-bold text-slate-950 outline-none [appearance:textfield] focus:border-teal-500 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                </div>
              </div>

              {/* Allocation Summary Strip */}
              <div className="space-y-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-600">
                    {si ? "වෙන් කළ මුළු මුදල" : ta ? "ஒதுக்கிய மொத்தம்" : "Total allocated"}
                  </span>
                  <span className="font-mono font-bold text-slate-950">
                    {formatLkrFixed(fromMinorUnits(allocatedCents))}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-600">
                    {remainingCents < 0
                      ? si ? "වැඩිපුර වෙන් කළ" : ta ? "அதிகம்" : "Over-allocated"
                      : si ? "වෙන් කිරීමට ඉතිරි" : ta ? "ஒதுக்க மீதி" : "Remaining to allocate"}
                  </span>
                  <span
                    className={`font-mono font-extrabold ${
                      remainingCents === 0
                        ? "text-emerald-700"
                        : "text-rose-700"
                    }`}
                  >
                    {formatLkrFixed(fromMinorUnits(Math.abs(remainingCents)))}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* 4. Cash Received & Change (ONLY when Cash component > 0) */}
          {hasCashComponent && netCents > 0 && (
            <div className={`space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 ${groceryPos ? "p-2" : "p-2.5"}`}>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="pos-cash-received" className="text-xs font-bold text-slate-700">
                  {splitPayment
                    ? si ? "ලැබුණු මුදල් (Cash කොටස)" : ta ? "பெற்ற பணம் (பணப் பகுதி)" : `Cash received (${formatLkrFixed(cashTenderAmount)})`
                    : t("sales.cash_received")}
                </label>
                <input
                  id="pos-cash-received"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder={cashTenderAmount.toFixed(2)}
                  value={cashReceived}
                  onChange={(e) =>
                    onCashReceivedChange(e.target.value === "" ? "" : Number(e.target.value))
                  }
                  className={`${groceryPos ? "h-8" : "h-9"} w-32 rounded-lg border border-slate-300 bg-white px-2.5 text-right font-mono text-sm font-extrabold text-slate-950 outline-none [appearance:textfield] focus:border-teal-500 focus:ring-2 focus:ring-teal-100 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onCashReceivedChange(cashTenderAmount)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                    cashReceived !== "" && toMinorUnits(Number(cashReceived)) === cashCents
                      ? "border-teal-700 bg-teal-700 text-white"
                      : "border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100"
                  }`}
                >
                  {si ? "නිවැරදි" : ta ? "சரி" : "Exact"}
                </button>
                {DENOMINATIONS.map((note) => (
                  <button
                    key={note}
                    type="button"
                    onClick={() => onCashReceivedChange(note)}
                    className={`rounded-lg border px-2 py-1 font-mono text-[11px] font-bold transition ${
                      cashReceived !== "" && toMinorUnits(Number(cashReceived)) === note * 100
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50"
                    }`}
                  >
                    {note.toLocaleString()}
                  </button>
                ))}
                {cashReceived !== "" && (
                  <button
                    type="button"
                    onClick={() => onCashReceivedChange("")}
                    className="ml-auto text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                  >
                    {si ? "මකන්න" : ta ? "அழி" : "Clear"}
                  </button>
                )}
              </div>
              {!groceryPos && cashReceived !== "" && (
                <div
                  className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                    cashValidation.valid
                      ? "bg-emerald-50 text-emerald-900"
                      : "bg-rose-50 text-rose-800"
                  }`}
                >
                  <span>
                    {cashValidation.valid
                      ? t("sales.change_due")
                      : si ? "අඩු මුදල" : ta ? "குறைவு" : "Shortfall"}
                  </span>
                  <span className="font-mono text-sm font-extrabold">
                    {formatLkrFixed(
                      cashValidation.valid ? cashValidation.changeDue : cashValidation.shortfall,
                    )}
                  </span>
                </div>
              )}

              {/* Optional: apply cash overpayment to previous customer credit */}
              {!splitPayment &&
                selectedCustomer &&
                selectedCustomer.creditBalance > 0 &&
                cashValidation.valid &&
                cashValidation.changeDue > 0 && (
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-950">
                    <input
                      type="checkbox"
                      checked={applyExtraToOldCredit}
                      onChange={(e) => onApplyExtraToOldCreditChange(e.target.checked)}
                      className="h-3.5 w-3.5 accent-emerald-600"
                    />
                    <span>
                      {si
                        ? `අමතර ${formatLkrFixed(Math.min(cashValidation.changeDue, selectedCustomer.creditBalance))} පෙර ණයෙන් අඩු කරන්න`
                        : `Apply ${formatLkrFixed(Math.min(cashValidation.changeDue, selectedCustomer.creditBalance))} extra toward previous credit`}
                    </span>
                  </label>
                )}
            </div>
          )}

          {/* 5. Credit Balance Breakdown (ONLY when Credit component is active) */}
          {hasCreditComponent && (
            <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-950">
                  {selectedCustomer
                    ? `${t("common.customer")}: ${selectedCustomer.name}`
                    : si ? "ණය සඳහා පාරිභෝගිකයෙකු තෝරන්න" : ta ? "கடனுக்கு வாடிக்கையாளரைத் தேர்ந்தெடுக்கவும்" : "Select a customer for credit sale"}
                </span>
                {selectedCustomer?.creditLimit != null && (
                  <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                    Limit: {formatLkrFixed(selectedCustomer.creditLimit)}
                  </span>
                )}
              </div>
              {selectedCustomer && (
                <div className="space-y-1 border-t border-amber-200/80 pt-1.5 font-medium text-amber-950">
                  <div className="flex justify-between">
                    <span>{si ? "පෙර ණය ශේෂය" : ta ? "முந்தைய நிலுவை" : "Previous outstanding"}</span>
                    <span className="font-mono font-bold">{formatLkrFixed(selectedCustomer.creditBalance)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{si ? "වත්මන් ඉන්වොයිසිය" : ta ? "தற்போதைய பில்" : "Current invoice"}</span>
                    <span className="font-mono font-bold">{formatLkrFixed(netTotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{si ? "දැන් ගෙවන මුදල" : ta ? "இப்போது செலுத்துவது" : "Amount paid"}</span>
                    <span className="font-mono font-bold">{formatLkrFixed(fromMinorUnits(paidNowCents))}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{si ? "නව ණය මුදල" : ta ? "புதிய கடன் தொகை" : "New credit amount"}</span>
                    <span className="font-mono font-bold text-amber-900">{formatLkrFixed(creditTenderAmount)}</span>
                  </div>
                  <div className="flex justify-between border-t border-amber-200/80 pt-1 text-sm font-extrabold">
                    <span>{si ? "විකිණීමෙන් පසු මුළු ණය" : ta ? "விற்பனைக்குப் பின் நிலுவை" : "Total outstanding after sale"}</span>
                    <span className={`font-mono ${creditLimitExceeded ? "text-rose-700" : "text-slate-950"}`}>
                      {formatLkrFixed(fromMinorUnits(newCreditBalanceCents))}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 6. Cheque Details (ONLY when Cheque component is active) */}
          {hasChequeComponent && (
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <input
                placeholder={si ? "චෙක්පත් අංකය" : "Cheque no."}
                aria-label="Cheque number"
                value={chequeNo}
                onChange={(e) => onChequeNoChange(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold outline-none focus:border-teal-500"
              />
              <select
                aria-label="Cheque bank"
                value={chequeBank}
                onChange={(e) => onChequeBankChange(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold outline-none focus:border-teal-500"
              >
                {LK_BANKS.map((bank) => (
                  <option key={bank} value={bank}>
                    {bank}
                  </option>
                ))}
              </select>
              <input
                type="date"
                aria-label="Cheque date"
                value={chequeDate}
                onChange={(e) => onChequeDateChange(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold outline-none focus:border-teal-500"
              />
              <label className="flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={postDated}
                  onChange={(e) => onPostDatedChange(e.target.checked)}
                  className="h-3.5 w-3.5 accent-teal-600"
                />
                <span>{si ? "පසු දින" : "Post-dated"}</span>
              </label>
            </div>
          )}

          {/* 7. Compact Checkout Summary */}
          <div className={`space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/60 px-3 text-xs ${groceryPos ? "py-2" : "py-2.5"}`}>
            <div className="flex items-center justify-between text-slate-600">
              <span>{t("sales.gross")}</span>
              <span className="font-mono font-bold text-slate-900">{formatLkrFixed(gross)}</span>
            </div>

            <div className="flex items-center justify-between gap-2 text-slate-600">
              <div className="flex items-center gap-1.5">
                <span>{t("sales.discount")}</span>
                <div className="inline-flex overflow-hidden rounded-md border border-slate-200 bg-white text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => onDiscountModeChange("fixed")}
                    className={`px-1.5 py-0.5 ${discountMode === "fixed" ? "bg-teal-700 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                  >
                    Rs.
                  </button>
                  <button
                    type="button"
                    onClick={() => onDiscountModeChange("percent")}
                    className={`px-1.5 py-0.5 ${discountMode === "percent" ? "bg-teal-700 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                  >
                    %
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {discountMode === "percent" && discountClamped > 0 && (
                  <span className="font-mono text-[11px] font-semibold text-slate-500">
                    (-{formatLkrFixed(discountClamped)})
                  </span>
                )}
                <input
                  type="number"
                  aria-label={t("sales.discount")}
                  min={0}
                  max={discountMode === "percent" ? 100 : gross}
                  step="any"
                  placeholder="0"
                  value={discountValue}
                  onChange={(e) =>
                    onDiscountValueChange(e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))
                  }
                  className="h-7 w-20 rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-xs font-bold text-slate-900 outline-none [appearance:textfield] focus:border-teal-500 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
              </div>
            </div>

            {billVat && (
              <div className="flex items-center justify-between text-[11px] text-slate-600">
                <span>{t("vat.output_vat")} (18% incl.)</span>
                <span className="font-mono font-semibold text-slate-800">
                  {formatLkrFixed(billVat.vat)}
                </span>
              </div>
            )}

            {!groceryPos && (
              <div className="flex items-center justify-between border-t border-slate-200 pt-1.5 text-sm font-extrabold text-slate-950">
                <span>{si ? "මුළු එකතුව" : ta ? "மொத்த தொகை" : "Grand Total"}</span>
                <span className="font-mono text-base">{formatLkrFixed(netTotal)}</span>
              </div>
            )}

            {hasLines && paidNowCents > 0 && creditCents > 0 && (
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                <span>{si ? "දැන් ගෙවන මුදල" : "Amount Paid"}</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatLkrFixed(fromMinorUnits(paidNowCents))}
                </span>
              </div>
            )}
            {hasLines && creditCents > 0 && (
              <div className="flex items-center justify-between text-[11px] font-semibold text-amber-800">
                <span>{si ? "ණය මුදල" : "Credit Amount"}</span>
                <span className="font-mono font-bold">{formatLkrFixed(creditTenderAmount)}</span>
              </div>
            )}
            {!groceryPos && hasLines && hasCashComponent && cashReceived !== "" && cashValidation.valid && cashValidation.changeDue > 0 && (
              <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700">
                <span>{t("sales.change_due")}</span>
                <span className="font-mono">{formatLkrFixed(cashValidation.changeDue)}</span>
              </div>
            )}
          </div>

          {/* Inline Validation Banner */}
          {!groceryPos && validationError && (
            <p
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800"
            >
              {validationError}
            </p>
          )}
        </div>
      ) : (
        <div className={`p-4 ${groceryPos ? "grocery-pos-payment-scroll" : ""}`}>
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs font-semibold text-amber-950">
            {testCopy.noPayment}
          </div>
        </div>
      )}

      {/* Primary Action Footer */}
      <div className="grocery-pos-payment-footer shrink-0 rounded-b-2xl border-t border-slate-200 bg-white px-3.5 py-2.5">
        {groceryPos && (
          <div className="mb-2 space-y-1.5">
            {validationError && (
              <p role="alert" className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800">
                {validationError}
              </p>
            )}
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm font-extrabold text-slate-950">
              <span>{si ? "මුළු එකතුව" : ta ? "மொத்த தொகை" : "Grand Total"}</span>
              <span className="font-mono text-xl tracking-tight tabular-nums">{formatLkrFixed(netTotal)}</span>
            </div>
            {hasLines && hasCashComponent && cashReceived !== "" && cashValidation.valid && cashValidation.changeDue > 0 && (
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-emerald-700">
                <span>{t("sales.change_due")}</span>
                <span className="font-mono tabular-nums">{formatLkrFixed(cashValidation.changeDue)}</span>
              </div>
            )}
          </div>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!hasLines && !hasRecentSales}
            onClick={onPreviewInvoice}
            title={
              hasLines
                ? si ? "80mm බිල්පත බලන්න" : ta ? "80mm பில்லைப் பார்" : "Preview 80mm invoice"
                : si ? "අවසන් බිල්පත බලන්න" : ta ? "கடைசி பில்லைப் பார்" : "View / reprint last bill"
            }
            className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-900 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <BillsIcon className="h-4 w-4 shrink-0" />
            <span>
              {hasLines
                ? si ? "බිල" : ta ? "பில்" : "Invoice"
                : si ? "පෙර බිල" : ta ? "கடைசி பில்" : "Last bill"}
            </span>
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            title={!canWrite ? (disabledHint ?? undefined) : validationError ?? "F9"}
            onClick={onCompleteSale}
            className={`min-h-11 min-w-0 flex-1 rounded-xl px-3 py-2 text-sm font-extrabold leading-tight text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 ${
              testMode ? "bg-amber-700 hover:bg-amber-800" : "bg-teal-700 hover:bg-teal-800"
            }`}
          >
            {primaryActionLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
