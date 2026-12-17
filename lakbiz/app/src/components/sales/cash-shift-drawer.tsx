"use client";

import { useEffect, useMemo, useState } from "react";
import { Drawer } from "@/components/ui/overlay";
import { formatLkr } from "@/lib/format";
import { whatsappShareUrl, type BusinessInfo } from "@/lib/invoice";
import { useLocale } from "@/lib/i18n/locale-provider";
import type { CustomerPayment, Sale } from "@/lib/store/types";
import { countPendingSales } from "../../../public/pos-offline-db.js";
import { readOfflineAtomicSalesStrict } from "@/lib/offline/atomic-sale-queue";

export interface ShiftCashMovement {
  id: string;
  type: "out" | "in";
  amount: number;
  reason: string;
  createdAt: string;
}

export interface CashShiftRecord {
  id: string;
  status: "open" | "closed";
  openedAt: string;
  closedAt?: string;
  cashierName: string;
  openingFloat: number;
  openingNote?: string;
  movements: ShiftCashMovement[];
  /** Populated on close */
  countedCash?: number;
  expectedCash?: number;
  variance?: number;
  closingNote?: string;
  summarySnapshot?: ShiftSummary;
}

export interface ShiftSummary {
  billCount: number;
  grossSales: number;
  cashSales: number;
  cardBankSales: number;
  creditSales: number;
  cashNayaCollections: number;
  totalCashIn: number;
  totalCashOut: number;
  expectedCash: number;
}

const SHIFT_STORAGE_PREFIX = "lakbiz-cash-shifts:";
const MIXED_CASH_PREFIX = "lakbiz-mixed-cash-tenders:";
const FLOAT_PRESETS = [0, 5000, 10000, 20000] as const;
const LKR_DENOMINATIONS = [5000, 2000, 1000, 500, 100, 50, 20] as const;

export function recordMixedSaleCashPortion(orgId: string, saleId: string, cashAmount: number): void {
  if (typeof window === "undefined" || !orgId || !saleId || cashAmount <= 0) return;
  try {
    const key = `${MIXED_CASH_PREFIX}${orgId}`;
    const raw = window.localStorage.getItem(key);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    map[saleId] = Math.round(cashAmount * 100) / 100;
    const entries = Object.entries(map).slice(-200);
    window.localStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage errors
  }
}

export function readMixedSaleCashMap(orgId: string): Record<string, number> {
  if (typeof window === "undefined" || !orgId) return {};
  try {
    const raw = window.localStorage.getItem(`${MIXED_CASH_PREFIX}${orgId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function shiftStorageKey(orgId: string) {
  return `${SHIFT_STORAGE_PREFIX}${orgId || "default"}`;
}

export function readCashShifts(orgId: string): CashShiftRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(shiftStorageKey(orgId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CashShiftRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeCashShifts(orgId: string, shifts: CashShiftRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(shiftStorageKey(orgId), JSON.stringify(shifts.slice(0, 30)));
  } catch {
    // ignore storage quota errors
  }
}

export function readOpenCashShift(orgId: string): CashShiftRecord | null {
  return readCashShifts(orgId).find((s) => s.status === "open") ?? null;
}

export function computeShiftSummary(
  shift: CashShiftRecord,
  sales: Sale[],
  customerPayments: CustomerPayment[],
  orgId = "",
): ShiftSummary {
  const startMs = new Date(shift.openedAt).getTime();
  const endMs = shift.closedAt ? new Date(shift.closedAt).getTime() : Date.now();
  const mixedCashMap = readMixedSaleCashMap(orgId);

  let billCount = 0;
  let grossSales = 0;
  let cashSales = 0;
  let cardBankSales = 0;
  let creditSales = 0;

  for (const sale of sales) {
    const t = new Date(sale.date).getTime();
    if (Number.isNaN(t) || t < startMs || t > endMs) continue;
    billCount += 1;
    grossSales += sale.total;
    const creditPart = Math.max(0, sale.creditAmount || 0);
    const paidPart = Math.max(0, sale.total - creditPart);
    creditSales += creditPart;
    if (sale.paymentMethod === "cash") {
      cashSales += paidPart;
    } else if (sale.paymentMethod === "mixed") {
      const recordedCash = Math.min(paidPart, Math.max(0, Number(mixedCashMap[sale.id]) || 0));
      cashSales += recordedCash;
      cardBankSales += Math.max(0, paidPart - recordedCash);
    } else if (sale.paymentMethod !== "credit") {
      cardBankSales += paidPart;
    }
  }

  let cashNayaCollections = 0;
  for (const payment of customerPayments) {
    const t = new Date(payment.date).getTime();
    if (Number.isNaN(t) || t < startMs || t > endMs) continue;
    if (payment.method === "cash") {
      cashNayaCollections += payment.amount;
    }
  }

  const totalCashIn = shift.movements
    .filter((m) => m.type === "in")
    .reduce((sum, m) => sum + m.amount, 0);
  const totalCashOut = shift.movements
    .filter((m) => m.type === "out")
    .reduce((sum, m) => sum + m.amount, 0);

  const expectedCash =
    shift.openingFloat + cashSales + cashNayaCollections + totalCashIn - totalCashOut;

  return {
    billCount,
    grossSales,
    cashSales,
    cardBankSales,
    creditSales,
    cashNayaCollections,
    totalCashIn,
    totalCashOut,
    expectedCash,
  };
}

function buildZReportWhatsAppText(
  shift: CashShiftRecord,
  summary: ShiftSummary,
  business: BusinessInfo,
  localeTag: string,
): string {
  const variance = shift.variance ?? 0;
  const varianceLabel =
    variance === 0
      ? "Balanced (Rs. 0)"
      : variance > 0
        ? `Over (+${formatLkr(variance)})`
        : `Short (${formatLkr(variance)})`;

  return [
    `*${business.name}*`,
    `Z-REPORT / DAILY CASH SHIFT`,
    `Cashier: ${shift.cashierName || "Counter"}`,
    `Opened: ${new Date(shift.openedAt).toLocaleString(localeTag)}`,
    shift.closedAt ? `Closed: ${new Date(shift.closedAt).toLocaleString(localeTag)}` : "",
    "",
    `Bills: ${summary.billCount}`,
    `Gross Sales: ${formatLkr(summary.grossSales)}`,
    `- Cash Sales: ${formatLkr(summary.cashSales)}`,
    `- Card / Bank / QR: ${formatLkr(summary.cardBankSales)}`,
    `- Credit (Naya): ${formatLkr(summary.creditSales)}`,
    summary.cashNayaCollections > 0
      ? `Cash Naya Collected: +${formatLkr(summary.cashNayaCollections)}`
      : "",
    "",
    `Opening Float: ${formatLkr(shift.openingFloat)}`,
    summary.totalCashIn > 0 ? `Cash Added: +${formatLkr(summary.totalCashIn)}` : "",
    summary.totalCashOut > 0 ? `Cash Drops / Payouts: -${formatLkr(summary.totalCashOut)}` : "",
    `*Expected Drawer Cash: ${formatLkr(summary.expectedCash)}*`,
    shift.countedCash != null ? `*Actual Counted Cash: ${formatLkr(shift.countedCash)}*` : "",
    shift.countedCash != null ? `*Variance: ${varianceLabel}*` : "",
    shift.closingNote ? `Note: ${shift.closingNote}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

interface CashShiftDrawerProps {
  open: boolean;
  orgId: string;
  business: BusinessInfo;
  sales: Sale[];
  customerPayments: CustomerPayment[];
  defaultCashierName?: string;
  onClose: () => void;
  onShiftChange?: (openShift: CashShiftRecord | null) => void;
}

export function CashShiftDrawer({
  open,
  orgId,
  business,
  sales,
  customerPayments,
  defaultCashierName = "",
  onClose,
  onShiftChange,
}: CashShiftDrawerProps) {
  const { locale } = useLocale();
  const localeTag = locale === "si" ? "si-LK" : locale === "ta" ? "ta-LK" : "en-LK";

  const [shifts, setShifts] = useState<CashShiftRecord[]>([]);
  const [tab, setTab] = useState<"current" | "close" | "history">("current");
  const [viewingReport, setViewingReport] = useState<CashShiftRecord | null>(null);

  // Open shift form
  const [openingFloat, setOpeningFloat] = useState("10000");
  const [cashierName, setCashierName] = useState(defaultCashierName);
  const [openingNote, setOpeningNote] = useState("");

  // Cash movement form
  const [movementType, setMovementType] = useState<"out" | "in">("out");
  const [movementAmount, setMovementAmount] = useState("");
  const [movementReason, setMovementReason] = useState("");

  // Close shift form
  const [countedCashInput, setCountedCashInput] = useState("");
  const [showDenomHelper, setShowDenomHelper] = useState(false);
  const [denoms, setDenoms] = useState<Record<number, string>>({});
  const [coinsAmount, setCoinsAmount] = useState("");
  const [closingNote, setClosingNote] = useState("");
  const [closeError, setCloseError] = useState("");
  const [checkingClose, setCheckingClose] = useState(false);

  useEffect(() => {
    if (!open) return;
    const loaded = readCashShifts(orgId);
    setShifts(loaded);
    const active = loaded.find((s) => s.status === "open") ?? null;
    if (!active) {
      setTab("current");
    }
    setViewingReport(null);
  }, [open, orgId]);

  const activeShift = useMemo(
    () => shifts.find((s) => s.status === "open") ?? null,
    [shifts],
  );
  const closedShifts = useMemo(
    () => shifts.filter((s) => s.status === "closed"),
    [shifts],
  );

  const liveSummary = useMemo(
    () => (activeShift ? computeShiftSummary(activeShift, sales, customerPayments, orgId) : null),
    [activeShift, sales, customerPayments, orgId],
  );

  const copy = useMemo(() => {
    if (locale === "si") {
      return {
        title: "දෛනික මුදල් මුරය (Cash Shift)",
        subtitle: "උදෑසන මුදල් පාවෙන ශේෂය, සුළු වියදම් සහ රාත්‍රී Z-Report ගණනය.",
        tabCurrent: "වත්මන් මුරය",
        tabClose: "මුරය වසන්න (Z-Report)",
        tabHistory: "පෙර මුර",
        openShiftTitle: "නව මුදල් මුරයක් අරඹන්න",
        openShiftHint: "ලාච්චුවේ දැනට ඇති මාරු කාසි / ආරම්භක මුදල සටහන් කරන්න.",
        openingFloat: "ආරම්භක මුදල (Opening Float - රු.)",
        cashierLabel: "මුදල් අයකැමිගේ නම",
        noteLabel: "සටහන (විකල්ප)",
        openBtn: "මුරය අරඹන්න",
        shiftOpenBadge: "මුරය විවෘතයි",
        expectedDrawer: "ලාච්චුවේ තිබිය යුතු මුදල",
        bills: "බිල්පත්",
        grossSales: "මුළු විකුණුම්",
        cashSales: "මුදල් විකුණුම්",
        cardBank: "කාඩ් / බැංකු / QR",
        creditNaya: "ණය (Naya) විකුණුම්",
        nayaCashIn: "මුදලින් ලැබුණු ණය",
        cashOut: "මුදල් ඉවත් කිරීම් / වියදම්",
        cashIn: "අමතර මුදල් දැමීම්",
        addMovementTitle: "සුළු වියදම් / මුදල් ඉවත් කිරීමක් සටහන් කරන්න",
        payoutBtn: "මුදල් පිටතට (Payout / Drop)",
        topupBtn: "මුදල් ඇතුළට (Add Float)",
        amountPlaceholder: "මුදල (රු.)",
        reasonPlaceholder: "හේතුව (උදා: කිරි බිල්, තේ, සේප්පුවට දැමීම)",
        recordBtn: "සටහන් කරන්න",
        movementsHeading: "මෙම මුරයේ මුදල් චලන",
        noMovements: "තවම සුළු වියදම් හෝ මුදල් ඉවත් කිරීම් නැත.",
        goToCloseBtn: "මුරය වසා Z-Report ගන්න →",
        closeTitle: "දෛනික මුදල් ගණනය (Close Shift)",
        countedCash: "ලාච්චුවේ ඇත්තටම ගණන් කළ මුදල (රු.)",
        denomToggle: "රුපියල් නෝට්ටු ගණන් උදව්කරු",
        coinsLabel: "කාසි (Coins - රු.)",
        balanced: "ලාච්චුව සම්පූර්ණයෙන්ම ගැළපේ!",
        over: "වැඩිපුර මුදල් (Cash Over)",
        short: "අඩු මුදල් (Cash Short)",
        closingNote: "අවසන් සටහන (විකල්ප)",
        closeConfirmBtn: "මුරය වසා Z-Report සුරකින්න",
        zReportTitle: "Z-Report (දෛනික අවසන් වාර්තාව)",
        printBtn: "Z-Report මුද්‍රණය",
        waBtn: "WhatsApp යවන්න",
        backBtn: "ආපසු",
        noHistory: "තවම අවසන් කළ මුර වාර්තා නැත.",
      };
    }
    if (locale === "ta") {
      return {
        title: "தினசரி பண ஷிப்ட் (Cash Shift)",
        subtitle: "காலை தொடக்க பணம், சிறு செலவுகள் மற்றும் இரவு Z-Report கணக்கீடு.",
        tabCurrent: "தற்போதைய ஷிப்ட்",
        tabClose: "ஷிப்டை மூடு (Z-Report)",
        tabHistory: "முந்தைய ஷிப்ட்கள்",
        openShiftTitle: "புதிய பண ஷிப்டைத் தொடங்கவும்",
        openShiftHint: "பணப் பெட்டியில் உள்ள தொடக்க சில்லறை / பணத்தை உள்ளிடவும்.",
        openingFloat: "தொடக்க பணம் (Opening Float - ரூ.)",
        cashierLabel: "காசாளர் பெயர்",
        noteLabel: "குறிப்பு (விருப்பம்)",
        openBtn: "ஷிப்டைத் தொடங்கு",
        shiftOpenBadge: "ஷிப்ட் திறந்துள்ளது",
        expectedDrawer: "பெட்டியில் இருக்க வேண்டிய பணம்",
        bills: "பில்கள்",
        grossSales: "மொத்த விற்பனை",
        cashSales: "பண விற்பனை",
        cardBank: "கார்டு / வங்கி / QR",
        creditNaya: "கடன் (Naya) விற்பனை",
        nayaCashIn: "பணமாக பெற்ற கடன்",
        cashOut: "பண எடுப்பு / சிறு செலவு",
        cashIn: "கூடுதல் பணம் சேர்ப்பு",
        addMovementTitle: "சிறு செலவு / பண எடுப்பை பதிவு செய்",
        payoutBtn: "பணம் வெளியே (Payout / Drop)",
        topupBtn: "பணம் உள்ளே (Add Float)",
        amountPlaceholder: "தொகை (ரூ.)",
        reasonPlaceholder: "காரணம் (எ.கா: தேநீர், பால், பாதுகாப்பில் வைப்பு)",
        recordBtn: "பதிவு செய்",
        movementsHeading: "இந்த ஷிப்டின் பண நகர்வுகள்",
        noMovements: "இதுவரை பண எடுப்பு அல்லது சிறு செலவுகள் இல்லை.",
        goToCloseBtn: "ஷிப்டை மூடி Z-Report பெறுக →",
        closeTitle: "தினசரி பண எண்ணிக்கை (Close Shift)",
        countedCash: "பெட்டியில் எண்ணிய உண்மையான பணம் (ரூ.)",
        denomToggle: "ரூபாய் நோட்டு எண்ணிக்கை உதவியாளர்",
        coinsLabel: "நாணயங்கள் (Coins - ரூ.)",
        balanced: "பணப் பெட்டி சரியாகப் பொருந்துகிறது!",
        over: "கூடுதல் பணம் (Cash Over)",
        short: "குறைவான பணம் (Cash Short)",
        closingNote: "இறுதிக் குறிப்பு (விருப்பம்)",
        closeConfirmBtn: "ஷிப்டை மூடி Z-Report சேமிக்கவும்",
        zReportTitle: "Z-Report (தினசரி இறுதி அறிக்கை)",
        printBtn: "Z-Report அச்சிடு",
        waBtn: "WhatsApp அனுப்பு",
        backBtn: "பின்செல்",
        noHistory: "இதுவரை மூடப்பட்ட ஷிப்ட்கள் இல்லை.",
      };
    }
    return {
      title: "Daily Cash Shift & Z-Report",
      subtitle: "Track opening float, petty cash payouts, and end-of-day drawer count.",
      tabCurrent: "Current Shift",
      tabClose: "Close Shift (Z-Report)",
      tabHistory: "Shift History",
      openShiftTitle: "Open Cash Register Shift",
      openShiftHint: "Enter the cash float currently in the counter drawer before starting sales.",
      openingFloat: "Opening Cash Float (LKR)",
      cashierLabel: "Cashier / Operator Name",
      noteLabel: "Note (optional)",
      openBtn: "Open Shift",
      shiftOpenBadge: "Shift Open",
      expectedDrawer: "Expected Cash in Drawer",
      bills: "Bills",
      grossSales: "Gross Sales",
      cashSales: "Cash Sales",
      cardBank: "Card / Bank / QR",
      creditNaya: "Credit (Naya) Sales",
      nayaCashIn: "Cash Naya Collected",
      cashOut: "Cash Drops / Payouts",
      cashIn: "Cash Float Added",
      addMovementTitle: "Record Petty Cash Payout or Cash Drop",
      payoutBtn: "Cash Out (Payout / Drop)",
      topupBtn: "Cash In (Add Float)",
      amountPlaceholder: "Amount (Rs.)",
      reasonPlaceholder: "Reason (e.g. Tea, Ice, Safe drop, Milk van)",
      recordBtn: "Record",
      movementsHeading: "Cash Movements in This Shift",
      noMovements: "No cash drops or petty cash payouts recorded yet.",
      goToCloseBtn: "Close Shift & Count Drawer →",
      closeTitle: "End-of-Day Cash Count (Z-Report)",
      countedCash: "Actual Counted Cash in Drawer (LKR)",
      denomToggle: "Sri Lankan Note Counter Helper",
      coinsLabel: "Coins Total (LKR)",
      balanced: "Drawer Balanced Exactly!",
      over: "Cash Over",
      short: "Cash Short",
      closingNote: "Closing Note (optional)",
      closeConfirmBtn: "Close Shift & Save Z-Report",
      zReportTitle: "Z-Report (End-of-Day Summary)",
      printBtn: "Print Z-Report",
      waBtn: "Send via WhatsApp",
      backBtn: "Back",
      noHistory: "No closed shifts recorded yet.",
    };
  }, [locale]);

  const persistShifts = (next: CashShiftRecord[]) => {
    setShifts(next);
    writeCashShifts(orgId, next);
    onShiftChange?.(next.find((s) => s.status === "open") ?? null);
  };

  const handleOpenShift = () => {
    const floatNum = Math.max(0, Number(openingFloat) || 0);
    const created: CashShiftRecord = {
      id: `shift-${Date.now()}`,
      status: "open",
      openedAt: new Date().toISOString(),
      cashierName: cashierName.trim() || defaultCashierName || "Counter",
      openingFloat: floatNum,
      openingNote: openingNote.trim() || undefined,
      movements: [],
    };
    persistShifts([created, ...shifts]);
    setOpeningNote("");
    setTab("current");
  };

  const handleAddMovement = () => {
    if (!activeShift) return;
    const amt = Number(movementAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    const entry: ShiftCashMovement = {
      id: `mv-${Date.now()}`,
      type: movementType,
      amount: amt,
      reason: movementReason.trim() || (movementType === "out" ? "Cash drop / payout" : "Float top-up"),
      createdAt: new Date().toISOString(),
    };
    const next = shifts.map((s) =>
      s.id === activeShift.id ? { ...s, movements: [entry, ...s.movements] } : s,
    );
    persistShifts(next);
    setMovementAmount("");
    setMovementReason("");
  };

  const applyDenomTotal = (nextDenoms: Record<number, string>, nextCoins: string) => {
    const notesSum = LKR_DENOMINATIONS.reduce(
      (sum, d) => sum + d * Math.max(0, Number(nextDenoms[d]) || 0),
      0,
    );
    const total = notesSum + Math.max(0, Number(nextCoins) || 0);
    setCountedCashInput(String(total));
  };

  const countedCashNum = countedCashInput.trim() === "" ? null : Math.max(0, Number(countedCashInput) || 0);
  const liveVariance =
    countedCashNum != null && liveSummary ? countedCashNum - liveSummary.expectedCash : null;

  const handleCloseShift = async () => {
    if (!activeShift || !liveSummary || countedCashNum == null || checkingClose) return;
    setCloseError("");
    setCheckingClose(true);
    try {
      const pending = (await countPendingSales(orgId)) + readOfflineAtomicSalesStrict(orgId).length;
      if (pending) {
        setCloseError(locale === "si" ? "මුලින් මෙම උපාංගයේ ඉතිරි බිල්පත් සමමුහුර්ත කරන්න." :
          locale === "ta" ? "முதலில் இந்தச் சாதனத்தில் நிலுவையிலுள்ள பில்களை ஒத்திசைக்கவும்." :
          "Sync or resolve the pending bills on this device before closing the shift.");
        return;
      }
    } catch {
      setCloseError(locale === "si" ? "දේශීය බිල්පත් පරීක්ෂා කළ නොහැක. නැවත උත්සාහ කරන්න." :
        locale === "ta" ? "உள்ளூர் பில்களைச் சரிபார்க்க முடியவில்லை. மீண்டும் முயலவும்." :
        "Local bills could not be checked. Try again before closing the shift.");
      return;
    } finally { setCheckingClose(false); }
    const closedAt = new Date().toISOString();
    const finalShift: CashShiftRecord = {
      ...activeShift,
      status: "closed",
      closedAt,
      countedCash: countedCashNum,
      expectedCash: liveSummary.expectedCash,
      variance: countedCashNum - liveSummary.expectedCash,
      closingNote: closingNote.trim() || undefined,
      summarySnapshot: liveSummary,
    };
    const next = shifts.map((s) => (s.id === activeShift.id ? finalShift : s));
    persistShifts(next);
    setCountedCashInput("");
    setDenoms({});
    setCoinsAmount("");
    setClosingNote("");
    setViewingReport(finalShift);
    setTab("history");
  };

  const reportSummary = viewingReport
    ? viewingReport.summarySnapshot ?? computeShiftSummary(viewingReport, sales, customerPayments, orgId)
    : null;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={copy.title}
      description={copy.subtitle}
      widthClassName="max-w-xl"
    >
      {/* Viewing a closed Z-Report */}
      {viewingReport && reportSummary ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 print:hidden">
            <button
              type="button"
              onClick={() => setViewingReport(null)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              ← {copy.backBtn}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  document.body.classList.add("printing-isolated-receipt");
                  const cleanup = () => document.body.classList.remove("printing-isolated-receipt");
                  window.addEventListener("afterprint", cleanup, { once: true });
                  window.print();
                  window.setTimeout(cleanup, 1500);
                }}
                className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
              >
                🖨 {copy.printBtn}
              </button>
              <a
                href={whatsappShareUrl(
                  buildZReportWhatsAppText(viewingReport, reportSummary, business, localeTag),
                  business.phone,
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                WhatsApp · {copy.waBtn}
              </a>
            </div>
          </div>

          <div className="print-receipt-target rounded-2xl border border-slate-200 bg-white p-5 font-mono text-xs text-slate-900 shadow-sm">
            <div className="border-b border-dashed border-slate-300 pb-3 text-center">
              <p className="text-base font-extrabold uppercase">{business.name}</p>
              {business.nameSi && <p className="text-xs text-slate-600">{business.nameSi}</p>}
              <p className="mt-1 font-sans text-xs font-bold uppercase tracking-wider text-teal-700">
                {copy.zReportTitle}
              </p>
            </div>

            <div className="mt-3 space-y-1 border-b border-dashed border-slate-300 pb-3">
              <div className="flex justify-between">
                <span className="text-slate-500">{copy.cashierLabel}:</span>
                <span className="font-bold">{viewingReport.cashierName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Opened:</span>
                <span>{new Date(viewingReport.openedAt).toLocaleString(localeTag)}</span>
              </div>
              {viewingReport.closedAt && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Closed:</span>
                  <span>{new Date(viewingReport.closedAt).toLocaleString(localeTag)}</span>
                </div>
              )}
            </div>

            <div className="mt-3 space-y-1.5 border-b border-dashed border-slate-300 pb-3">
              <div className="flex justify-between">
                <span>{copy.bills}</span>
                <span className="font-bold">{reportSummary.billCount}</span>
              </div>
              <div className="flex justify-between text-sm font-bold">
                <span>{copy.grossSales}</span>
                <span>{formatLkr(reportSummary.grossSales)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>· {copy.cashSales}</span>
                <span>{formatLkr(reportSummary.cashSales)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>· {copy.cardBank}</span>
                <span>{formatLkr(reportSummary.cardBankSales)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>· {copy.creditNaya}</span>
                <span>{formatLkr(reportSummary.creditSales)}</span>
              </div>
              {reportSummary.cashNayaCollections > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>+ {copy.nayaCashIn}</span>
                  <span>{formatLkr(reportSummary.cashNayaCollections)}</span>
                </div>
              )}
            </div>

            <div className="mt-3 space-y-1.5">
              <div className="flex justify-between">
                <span>{copy.openingFloat}</span>
                <span>{formatLkr(viewingReport.openingFloat)}</span>
              </div>
              {reportSummary.totalCashIn > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>+ {copy.cashIn}</span>
                  <span>{formatLkr(reportSummary.totalCashIn)}</span>
                </div>
              )}
              {reportSummary.totalCashOut > 0 && (
                <div className="flex justify-between text-rose-700">
                  <span>− {copy.cashOut}</span>
                  <span>{formatLkr(reportSummary.totalCashOut)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold">
                <span>{copy.expectedDrawer}</span>
                <span>{formatLkr(reportSummary.expectedCash)}</span>
              </div>
              {viewingReport.countedCash != null && (
                <div className="flex justify-between text-sm font-bold">
                  <span>{copy.countedCash}</span>
                  <span>{formatLkr(viewingReport.countedCash)}</span>
                </div>
              )}
              {viewingReport.variance != null && (
                <div
                  className={`mt-2 flex justify-between rounded-xl px-3 py-2 text-sm font-extrabold ${
                    viewingReport.variance === 0
                      ? "bg-emerald-50 text-emerald-800"
                      : viewingReport.variance > 0
                        ? "bg-blue-50 text-blue-800"
                        : "bg-rose-50 text-rose-800"
                  }`}
                >
                  <span>
                    {viewingReport.variance === 0
                      ? copy.balanced
                      : viewingReport.variance > 0
                        ? copy.over
                        : copy.short}
                  </span>
                  <span>
                    {viewingReport.variance > 0 ? "+" : ""}
                    {formatLkr(viewingReport.variance)}
                  </span>
                </div>
              )}
              {viewingReport.closingNote && (
                <p className="pt-2 font-sans text-xs text-slate-600">
                  Note: {viewingReport.closingNote}
                </p>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Tabs */}
          <div className="flex gap-1.5 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTab("current")}
              className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold transition ${
                tab === "current" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {copy.tabCurrent}
            </button>
            {activeShift && (
              <button
                type="button"
                onClick={() => setTab("close")}
                className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold transition ${
                  tab === "close" ? "bg-white text-teal-800 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {copy.tabClose}
              </button>
            )}
            <button
              type="button"
              onClick={() => setTab("history")}
              className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold transition ${
                tab === "history" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {copy.tabHistory} ({closedShifts.length})
            </button>
          </div>

          {/* TAB: CURRENT (Open new shift OR manage live shift) */}
          {tab === "current" && !activeShift && (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">{copy.openShiftTitle}</h3>
                <p className="mt-0.5 text-xs text-slate-600">{copy.openShiftHint}</p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">{copy.openingFloat}</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={openingFloat}
                  onChange={(e) => setOpeningFloat(e.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-base font-bold text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {FLOAT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setOpeningFloat(String(preset))}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                        Number(openingFloat) === preset
                          ? "border-teal-500 bg-teal-50 text-teal-800"
                          : "border-slate-200 bg-white text-slate-700 hover:border-teal-300"
                      }`}
                    >
                      {formatLkr(preset)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">{copy.cashierLabel}</label>
                <input
                  type="text"
                  value={cashierName}
                  onChange={(e) => setCashierName(e.target.value)}
                  placeholder="e.g. Ammar / Counter 1"
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 outline-none focus:border-teal-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">{copy.noteLabel}</label>
                <input
                  type="text"
                  value={openingNote}
                  onChange={(e) => setOpeningNote(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-teal-500"
                />
              </div>

              <button
                type="button"
                onClick={handleOpenShift}
                className="h-12 w-full rounded-xl bg-teal-600 text-sm font-extrabold text-white shadow-sm transition hover:bg-teal-700"
              >
                {copy.openBtn}
              </button>
            </div>
          )}

          {tab === "current" && activeShift && liveSummary && (
            <div className="space-y-4">
              {/* Live Expected Cash Hero */}
              <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                    <span className="h-1.5 w-1.5 rounded-full bg-white" />
                    {copy.shiftOpenBadge}
                  </span>
                  <span className="text-xs font-medium text-emerald-900">
                    {activeShift.cashierName} · {new Date(activeShift.openedAt).toLocaleTimeString(localeTag, { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>
                <p className="mt-3 text-xs font-bold uppercase tracking-wider text-emerald-800">
                  {copy.expectedDrawer}
                </p>
                <p className="mt-0.5 font-mono text-3xl font-black text-emerald-950">
                  {formatLkr(liveSummary.expectedCash)}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                  <div className="rounded-xl bg-white/80 px-2.5 py-2">
                    <p className="text-[10px] font-semibold text-slate-500">{copy.openingFloat}</p>
                    <p className="font-mono font-bold text-slate-900">{formatLkr(activeShift.openingFloat)}</p>
                  </div>
                  <div className="rounded-xl bg-white/80 px-2.5 py-2">
                    <p className="text-[10px] font-semibold text-slate-500">{copy.cashSales} ({liveSummary.billCount})</p>
                    <p className="font-mono font-bold text-emerald-800">+{formatLkr(liveSummary.cashSales)}</p>
                  </div>
                  <div className="rounded-xl bg-white/80 px-2.5 py-2">
                    <p className="text-[10px] font-semibold text-slate-500">{copy.nayaCashIn}</p>
                    <p className="font-mono font-bold text-teal-800">+{formatLkr(liveSummary.cashNayaCollections)}</p>
                  </div>
                  <div className="rounded-xl bg-white/80 px-2.5 py-2">
                    <p className="text-[10px] font-semibold text-slate-500">{copy.cardBank}</p>
                    <p className="font-mono font-bold text-slate-800">{formatLkr(liveSummary.cardBankSales)}</p>
                  </div>
                  <div className="rounded-xl bg-white/80 px-2.5 py-2">
                    <p className="text-[10px] font-semibold text-slate-500">{copy.creditNaya}</p>
                    <p className="font-mono font-bold text-amber-800">{formatLkr(liveSummary.creditSales)}</p>
                  </div>
                  <div className="rounded-xl bg-white/80 px-2.5 py-2">
                    <p className="text-[10px] font-semibold text-slate-500">{copy.cashOut}</p>
                    <p className="font-mono font-bold text-rose-700">−{formatLkr(liveSummary.totalCashOut)}</p>
                  </div>
                </div>
              </div>

              {/* Record Cash Payout / Drop / Float Top-up */}
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  {copy.addMovementTitle}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMovementType("out")}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                      movementType === "out"
                        ? "border-rose-400 bg-rose-50 text-rose-800"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    − {copy.payoutBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovementType("in")}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                      movementType === "in"
                        ? "border-emerald-400 bg-emerald-50 text-emerald-800"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    + {copy.topupBtn}
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[130px_1fr_auto]">
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={movementAmount}
                    onChange={(e) => setMovementAmount(e.target.value)}
                    placeholder={copy.amountPlaceholder}
                    className="h-10 rounded-xl border border-slate-300 px-3 font-mono text-sm font-bold text-slate-900 outline-none focus:border-teal-500"
                  />
                  <input
                    type="text"
                    value={movementReason}
                    onChange={(e) => setMovementReason(e.target.value)}
                    placeholder={copy.reasonPlaceholder}
                    className="h-10 rounded-xl border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-teal-500"
                  />
                  <button
                    type="button"
                    disabled={!movementAmount || Number(movementAmount) <= 0}
                    onClick={handleAddMovement}
                    className="h-10 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
                  >
                    {copy.recordBtn}
                  </button>
                </div>

                {/* Movements list */}
                <div className="pt-1">
                  <p className="mb-1.5 text-[11px] font-bold text-slate-500">{copy.movementsHeading}</p>
                  {activeShift.movements.length === 0 ? (
                    <p className="text-xs text-slate-400">{copy.noMovements}</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                      {activeShift.movements.map((mv) => (
                        <li key={mv.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                          <div>
                            <p className="font-semibold text-slate-800">{mv.reason}</p>
                            <p className="text-[10px] text-slate-400">
                              {new Date(mv.createdAt).toLocaleTimeString(localeTag, { hour: "2-digit", minute: "2-digit" })}
                            </p>
                          </div>
                          <span
                            className={`font-mono font-bold ${
                              mv.type === "out" ? "text-rose-700" : "text-emerald-700"
                            }`}
                          >
                            {mv.type === "out" ? "−" : "+"}
                            {formatLkr(mv.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setTab("close")}
                className="h-12 w-full rounded-xl bg-slate-900 text-sm font-extrabold text-white transition hover:bg-slate-800"
              >
                {copy.goToCloseBtn}
              </button>
            </div>
          )}

          {/* TAB: CLOSE SHIFT & COUNT */}
          {tab === "close" && activeShift && liveSummary && (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">{copy.closeTitle}</h3>
                  <p className="text-xs text-slate-500">
                    {copy.expectedDrawer}:{" "}
                    <span className="font-mono font-bold text-slate-900">
                      {formatLkr(liveSummary.expectedCash)}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCountedCashInput(String(liveSummary.expectedCash))}
                  className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-800 hover:bg-teal-100"
                >
                  Exact
                </button>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">{copy.countedCash}</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={countedCashInput}
                  onChange={(e) => setCountedCashInput(e.target.value)}
                  placeholder={String(liveSummary.expectedCash)}
                  className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-lg font-black text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                />
              </div>

              {/* Optional Sri Lankan LKR Note Counter */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowDenomHelper((prev) => !prev)}
                  className="text-xs font-bold text-teal-700 hover:underline"
                >
                  {showDenomHelper ? "▾" : "▸"} {copy.denomToggle}
                </button>
                {showDenomHelper && (
                  <div className="mt-2 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-4">
                    {LKR_DENOMINATIONS.map((denom) => (
                      <label key={denom} className="block">
                        <span className="text-[11px] font-bold text-slate-600">Rs. {denom} ×</span>
                        <input
                          type="number"
                          min={0}
                          value={denoms[denom] ?? ""}
                          onChange={(e) => {
                            const next = { ...denoms, [denom]: e.target.value };
                            setDenoms(next);
                            applyDenomTotal(next, coinsAmount);
                          }}
                          className="mt-0.5 h-8 w-full rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-bold"
                        />
                      </label>
                    ))}
                    <label className="block">
                      <span className="text-[11px] font-bold text-slate-600">{copy.coinsLabel}</span>
                      <input
                        type="number"
                        min={0}
                        value={coinsAmount}
                        onChange={(e) => {
                          setCoinsAmount(e.target.value);
                          applyDenomTotal(denoms, e.target.value);
                        }}
                        className="mt-0.5 h-8 w-full rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-bold"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Live Variance Banner */}
              {liveVariance != null && (
                <div
                  className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-extrabold ${
                    liveVariance === 0
                      ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                      : liveVariance > 0
                        ? "border-blue-300 bg-blue-50 text-blue-900"
                        : "border-rose-300 bg-rose-50 text-rose-900"
                  }`}
                >
                  <span>
                    {liveVariance === 0 ? copy.balanced : liveVariance > 0 ? copy.over : copy.short}
                  </span>
                  <span className="font-mono text-base">
                    {liveVariance > 0 ? "+" : ""}
                    {formatLkr(liveVariance)}
                  </span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">{copy.closingNote}</label>
                <input
                  type="text"
                  value={closingNote}
                  onChange={(e) => setClosingNote(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-teal-500"
                />
              </div>

              {closeError && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{closeError}</p>}
              <button
                type="button"
                disabled={countedCashNum == null || checkingClose}
                onClick={() => void handleCloseShift()}
                className="h-12 w-full rounded-xl bg-teal-600 text-sm font-extrabold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-40"
              >
                {copy.closeConfirmBtn}
              </button>
            </div>
          )}

          {/* TAB: SHIFT HISTORY */}
          {tab === "history" && (
            <div className="space-y-2">
              {closedShifts.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  {copy.noHistory}
                </p>
              ) : (
                closedShifts.map((shift) => {
                  const variance = shift.variance ?? 0;
                  return (
                    <button
                      key={shift.id}
                      type="button"
                      onClick={() => setViewingReport(shift)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left transition hover:border-teal-300 hover:bg-teal-50/30"
                    >
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {shift.closedAt ? new Date(shift.closedAt).toLocaleDateString(localeTag) : ""} · {shift.cashierName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {copy.grossSales}: {formatLkr(shift.summarySnapshot?.grossSales ?? 0)} · {copy.countedCash}:{" "}
                          {formatLkr(shift.countedCash ?? 0)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 font-mono text-xs font-extrabold ${
                          variance === 0
                            ? "bg-emerald-50 text-emerald-700"
                            : variance > 0
                              ? "bg-blue-50 text-blue-700"
                              : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        {variance === 0 ? "OK" : `${variance > 0 ? "+" : ""}${formatLkr(variance)}`}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
