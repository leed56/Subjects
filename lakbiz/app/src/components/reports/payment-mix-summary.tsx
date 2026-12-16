"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { EmptyState, SectionHeader } from "@/components/ui/primitives";
import { formatLkr } from "@/lib/format";
import {
  groupSalesByDay,
  slDayKey,
  summarizeSales,
  type PaymentKind,
} from "@/lib/reports/sales-summary";
import type { Sale } from "@/lib/store/types";

type Locale = "si" | "en" | "ta";

const KIND_STYLE: Record<
  PaymentKind,
  { bar: string; badge: string; label: Record<Locale, string> }
> = {
  cash: {
    bar: "bg-emerald-500",
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
    label: { si: "මුදල් (Cash)", ta: "பணம் (Cash)", en: "Cash" },
  },
  digital: {
    bar: "bg-blue-500",
    badge: "bg-blue-50 text-blue-800 border-blue-200",
    label: { si: "කාඩ් / බැංකු", ta: "கார்டு / வங்கி", en: "Card & Bank" },
  },
  credit: {
    bar: "bg-amber-500",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
    label: { si: "ණය (Credit)", ta: "கடன் (Credit)", en: "Credit (Owed)" },
  },
  cheque: {
    bar: "bg-violet-500",
    badge: "bg-violet-50 text-violet-800 border-violet-200",
    label: { si: "චෙක්පත්", ta: "காசோலை", en: "Cheque" },
  },
};

function formatDayHeading(dayIso: string, locale: Locale): string {
  const [y, m, d] = dayIso.split("-").map(Number);
  if (!y || !m || !d) return dayIso;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.toLocaleDateString(
    locale === "si" ? "si-LK" : locale === "ta" ? "ta-LK" : "en-LK",
    { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" },
  );
}

export function PaymentMixSummary({
  sales,
  locale,
  returnRevenueReversal = 0,
}: {
  sales: Sale[];
  locale: Locale;
  returnRevenueReversal?: number;
}) {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const summary = useMemo(() => summarizeSales(sales), [sales]);
  const dailyRows = useMemo(() => groupSalesByDay(sales), [sales]);

  const activeDay =
    selectedDay && dailyRows.some((row) => row.day === selectedDay)
      ? selectedDay
      : dailyRows[0]?.day ?? null;

  const dayBills = useMemo(() => {
    if (!activeDay) return [];
    return [...sales]
      .filter((s) => slDayKey(s.date) === activeDay)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }, [sales, activeDay]);

  const cashRow = summary.mix.find((m) => m.kind === "cash")!;

  const copy = {
    mixTitle:
      locale === "si"
        ? "ගෙවීම් වර්ග අනුව විකුණුම්"
        : locale === "ta"
          ? "கட்டண முறை வாரியான விற்பனை"
          : "Payment Mix",
    mixSub:
      locale === "si"
        ? "මුදල්, කාඩ්/බැංකු සහ ණය බිල්පත් වෙන් වෙන්ව — මිශ්‍ර බිල්පත්ද නිවැරදිව බෙදා ඇත."
        : locale === "ta"
          ? "பணம், கார்டு/வங்கி மற்றும் கடன் பில்கள் — கலப்பு பில்களும் சரியாகப் பிரிக்கப்பட்டுள்ளன."
          : "Cash, card/bank, cheque and credit, including split payments.",
    dailyTitle:
      locale === "si"
        ? "දිනපතා සාරාංශය"
        : locale === "ta"
          ? "தினசரி சுருக்கம்"
          : "Daily Breakdown",
    dailySub:
      locale === "si"
        ? "එම දිනයේ බිල්පත් බැලීමට දිනයක් මත ක්ලික් කරන්න."
        : locale === "ta"
          ? "அந்த நாளின் பில்களைக் காண ஒரு நாளைத் தட்டவும்."
          : "Tap any day row to inspect its bills below.",
    billsLabel:
      locale === "si" ? "බිල්" : locale === "ta" ? "பில்கள்" : "bills",
    cashCollectedTitle:
      locale === "si"
        ? "මුදල් විකුණුම් සාරාංශය"
        : locale === "ta"
          ? "பண விற்பனை சுருக்கம்"
          : "Cash Sales Summary",
    cashSalesLabel:
      locale === "si" ? "මුදල් විකුණුම්" : locale === "ta" ? "பண விற்பனை" : "Cash sales",
    returnsLabel:
      locale === "si" ? "ආපසු ගෙවීම්" : locale === "ta" ? "திரும்பல்கள்" : "Credit notes (all methods)",
    noBills:
      locale === "si"
        ? "මෙම කාලසීමාවේ විකුණුම් නොමැත"
        : locale === "ta"
          ? "இந்தக் காலத்தில் விற்பனை இல்லை"
          : "No sales in this period",
  };

  if (sales.length === 0) {
    return (
      <div className="mb-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
        <SectionHeader title={copy.mixTitle} />
        <EmptyState title={copy.noBills} />
      </div>
    );
  }

  return (
    <div className="mb-5 space-y-5">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        {/* Payment Mix Card */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
          <div className="mb-3">
            <h2 className="text-base font-extrabold text-slate-900">{copy.mixTitle}</h2>
            <p className="text-xs text-slate-500">{copy.mixSub}</p>
          </div>

          {/* Stacked proportional bar */}
          <div className="mb-4 flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
            {summary.mix.map((row) =>
              row.pct > 0 ? (
                <div
                  key={row.kind}
                  style={{ width: `${row.pct}%` }}
                  className={`${KIND_STYLE[row.kind].bar} transition-all`}
                  title={`${KIND_STYLE[row.kind].label[locale]}: ${formatLkr(row.amount)} (${row.pct}%)`}
                />
              ) : null,
            )}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {summary.mix.map((row) => {
              const style = KIND_STYLE[row.kind];
              return (
                <div
                  key={row.kind}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${style.badge}`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${style.bar}`} />
                      <span className="truncate text-xs font-extrabold">{style.label[locale]}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] font-semibold opacity-80">
                      {row.bills} {locale === "en" && row.bills === 1 ? "bill" : copy.billsLabel} · {row.pct.toFixed(1)}%
                    </p>
                  </div>
                  <span className="shrink-0 tabular-nums text-sm font-extrabold">
                    {formatLkr(row.amount)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Cash Drawer Check */}
        <section className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">{copy.cashCollectedTitle}</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between text-slate-600">
                <dt>{copy.cashSalesLabel}</dt>
                <dd className="tabular-nums font-bold text-slate-900">{formatLkr(cashRow.amount)}</dd>
              </div>
              {returnRevenueReversal > 0 && (
                <div className="flex items-center justify-between text-rose-700">
                  <dt>{copy.returnsLabel}</dt>
                  <dd className="tabular-nums font-bold">{formatLkr(returnRevenueReversal)}</dd>
                </div>
              )}
            </dl>
          </div>
          <p className="mt-3 text-[11px] font-medium text-slate-400">
            {locale === "si"
              ? "මෙය මුදල් විකුණුම් පමණි. ආපසු ගෙවීම් ක්‍රමය, ආරම්භක මුදල් සහ අනෙකුත් මුදල් චලනයන් නොමැතිව ලාච්චු ශේෂය ගණනය කළ නොහැක."
              : locale === "ta"
                ? "இது பண விற்பனை மட்டும். திருப்பிச் செலுத்தும் முறை, தொடக்க இருப்பு மற்றும் பிற பண இயக்கங்கள் இல்லாமல் கல்லா இருப்பைக் கணக்கிட முடியாது."
                : "Gross cash tenders only. Credit notes are shown separately because their refund method is not established here. Opening float and other cash movements are not included; this is not a drawer balance."}
          </p>
        </section>
      </div>

      {/* Daily Breakdown Table */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
        <div className="mb-3">
          <h2 className="text-base font-extrabold text-slate-900">{copy.dailyTitle}</h2>
          <p className="text-xs text-slate-500">{copy.dailySub}</p>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[760px] text-left text-xs sm:text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2.5">{locale === "si" ? "දිනය" : locale === "ta" ? "தேதி" : "Day"}</th>
                <th className="px-3 py-2.5 text-right">{copy.billsLabel}</th>
                <th className="px-3 py-2.5 text-right text-emerald-700">{KIND_STYLE.cash.label[locale]}</th>
                <th className="px-3 py-2.5 text-right text-blue-700">{KIND_STYLE.digital.label[locale]}</th>
                <th className="px-3 py-2.5 text-right text-violet-700">{KIND_STYLE.cheque.label[locale]}</th>
                <th className="px-3 py-2.5 text-right text-amber-700">{KIND_STYLE.credit.label[locale]}</th>
                <th className="px-3 py-2.5 text-right">{locale === "si" ? "මුළු" : locale === "ta" ? "மொத்தம்" : "Total"}</th>
                <th className="px-3 py-2.5 text-right">{locale === "si" ? "ලාභය" : locale === "ta" ? "லாபம்" : "Profit"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dailyRows.map((row) => {
                const isSelected = row.day === activeDay;
                return (
                  <tr
                    key={row.day}
                    onClick={() => setSelectedDay(row.day)}
                    className={`cursor-pointer transition ${isSelected ? "bg-teal-50/70" : "hover:bg-slate-50"}`}
                  >
                    <td className="px-3 py-2.5 font-bold text-slate-900">
                      {formatDayHeading(row.day, locale)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{row.bills}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-emerald-700">
                      {formatLkr(row.cashTotal)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-blue-700">
                      {formatLkr(row.digitalTotal)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-violet-700">{formatLkr(row.chequeTotal)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-amber-700">
                      {formatLkr(row.creditTotal)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-extrabold text-slate-950">
                      {formatLkr(row.total)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-teal-700">
                      {formatLkr(row.profit)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Drill-down bills for selected day */}
        {activeDay && dayBills.length > 0 && (
          <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-slate-800">
                {formatDayHeading(activeDay, locale)} · {dayBills.length} {locale === "en" && dayBills.length === 1 ? "bill" : copy.billsLabel}
              </p>
            </div>
            <ul className="divide-y divide-slate-200/70">
              {dayBills.slice(0, 20).map((bill) => (
                <li key={bill.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                  <div className="min-w-0">
                    <Link
                      href={`/bills/${bill.id}`}
                      className="font-bold text-teal-700 hover:underline"
                    >
                      {bill.billNo ?? bill.id.slice(0, 8)}
                    </Link>
                    <span className="ml-2 text-slate-500">
                      {bill.customerName || (locale === "si" ? "සාමාන්‍ය" : "Walk-in")}
                    </span>
                    <span className="ml-2 rounded bg-white px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-500 ring-1 ring-slate-200">
                      {String(bill.paymentMethod).replace("_", " ")}
                    </span>
                  </div>
                  <span className="shrink-0 tabular-nums font-extrabold text-slate-900">
                    {formatLkr(bill.total)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
