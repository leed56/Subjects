"use client";

import { useMemo, useState } from "react";
import { useAppStore } from "@/lib/store/use-app-store";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { formatLkrFixed } from "@/lib/format";
import {
  autoMatchBankStatement,
  parseBankStatementCsv,
  summarizeBankReconciliation,
  type BankStatementLine,
  type BookLedgerEntry,
} from "@/lib/bank-reconciliation";

const LABELS = {
  en: {
    title: "Bank Statement Reconciliation",
    subtitle: "Import bank CSV statements, auto-match against LakBiz book entries, resolve unmatched lines, and approve reconciliations.",
    importCsv: "Parse & Auto-Match Statement",
    approve: "Approve Reconciliation",
  },
  si: {
    title: "බැංකු ප්‍රකාශන සැසඳුම",
    subtitle: "බැංකු CSV ප්‍රකාශන ආනයනය කර LakBiz ගිණුම් සටහන් සමඟ සැසඳීම සහ අනුමත කිරීම.",
    importCsv: "CSV සැසඳුම ක්‍රියාත්මක කරන්න",
    approve: "සැසඳුම අනුමත කරන්න",
  },
  ta: {
    title: "வங்கி அறிக்கை சரிசெய்தல்",
    subtitle: "வங்கி CSV அறிக்கைகளை இறக்குமதி செய்து LakBiz பதிவுகளுடன் தானாகப் பொருத்தி ஒப்புதல் அளியுங்கள்.",
    importCsv: "CSV பொருத்துதலை இயக்கு",
    approve: "சரிசெய்தலை அங்கீகரி",
  },
} as const;

export function BankReconciliationWorkspace() {
  const { data } = useAppStore();
  const { locale } = useLocale();
  const { org } = useSubscription();
  const lang: keyof typeof LABELS = locale === "si" || locale === "ta" ? locale : "en";
  const t = LABELS[lang];

  const [csvText, setCsvText] = useState(
    "Date,Description,Reference,Debit,Credit,Balance\n",
  );
  const [lines, setLines] = useState<BankStatementLine[]>([]);
  const [approvedAt, setApprovedAt] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const bookEntries = useMemo<BookLedgerEntry[]>(() => {
    const out: BookLedgerEntry[] = [];
    for (const s of data?.sales ?? []) {
      if (s.paymentMethod === "bank_transfer" || s.paymentMethod === "card") {
        out.push({
          id: `sale-${s.id}`,
          date: (s.date ?? "").slice(0, 10),
          description: `Sale ${s.billNo ?? s.id} (${s.paymentMethod})`,
          reference: s.billNo ?? s.id,
          amountLkr: Number(s.total ?? 0),
          source: "sale",
        });
      }
    }
    for (const cp of data?.customerPayments ?? []) {
      if (cp.method === "bank_transfer" || cp.method === "card" || cp.method === "cheque") {
        out.push({
          id: `cp-${cp.id}`,
          date: (cp.date ?? "").slice(0, 10),
          description: `Customer Payment — ${cp.customerName}`,
          reference: cp.note ?? cp.id,
          amountLkr: Number(cp.amount ?? 0),
          source: "customer_payment",
        });
      }
    }
    return out;
  }, [data?.sales, data?.customerPayments]);

  const summary = useMemo(
    () => summarizeBankReconciliation(lines, bookEntries),
    [lines, bookEntries],
  );

  const handleImport = () => {
    const parsed = parseBankStatementCsv(csvText);
    if (parsed.length === 0) {
      setNotice("No valid statement rows found. Include header row: Date,Description,Reference,Debit,Credit,Balance.");
      return;
    }
    const matched = autoMatchBankStatement(parsed, bookEntries);
    setLines(matched);
    setApprovedAt(null);
    setNotice(`Imported ${matched.length} statement line(s) and auto-matched ${matched.filter((m) => m.matchStatus === "auto_matched").length}.`);
  };

  const handleFileUpload = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" ? reader.result : "";
      setCsvText(content);
      const parsed = parseBankStatementCsv(content);
      const matched = autoMatchBankStatement(parsed, bookEntries);
      setLines(matched);
      setApprovedAt(null);
      setNotice(`Loaded ${file.name}: ${matched.length} row(s) processed.`);
    };
    reader.readAsText(file);
  };

  const handleManualMatch = (lineId: string, bookId: string) => {
    setLines((prev) =>
      prev.map((l) =>
        l.id === lineId
          ? {
              ...l,
              matchedBookEntryId: bookId || undefined,
              matchStatus: bookId ? "manual_matched" : "unmatched",
            }
          : l,
      ),
    );
  };

  const handleToggleExclude = (lineId: string) => {
    setLines((prev) =>
      prev.map((l) =>
        l.id === lineId
          ? { ...l, matchStatus: l.matchStatus === "excluded" ? "unmatched" : "excluded" }
          : l,
      ),
    );
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t.title}</h1>
          <p className="text-sm text-slate-500">{t.subtitle}</p>
        </div>
        {org.role === "owner" && lines.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setApprovedAt(new Date().toLocaleString());
              setNotice("Bank reconciliation approved and timestamped.");
            }}
            className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
          >
            {t.approve}
          </button>
        )}
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-sm text-teal-900">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {approvedAt && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-900">
          Reconciliation Approved · {approvedAt}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-xs text-slate-500">Matched / Total Lines</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900">
            {summary.matchedCount} / {summary.statementLineCount}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-xs text-slate-500">Statement Net Movement</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900">
            {formatLkrFixed(summary.statementNetLkr)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-xs text-slate-500">Unmatched Statement Total</div>
          <div className="mt-1 font-mono text-lg font-bold text-amber-700">
            {formatLkrFixed(summary.unmatchedStatementLkr)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-xs text-slate-500">Reconciliation Difference</div>
          <div
            className={`mt-1 font-mono text-lg font-bold ${
              summary.isBalanced ? "text-teal-700" : "text-rose-700"
            }`}
          >
            {formatLkrFixed(summary.reconciliationDifferenceLkr)}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase text-slate-500">Import Bank Statement CSV</span>
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
            className="text-xs text-slate-600"
          />
        </div>
        <textarea
          rows={4}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs"
          placeholder="Date,Description,Reference,Debit,Credit,Balance"
        />
        <button
          type="button"
          onClick={handleImport}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
        >
          {t.importCsv}
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2">Date</th>
              <th className="px-4 py-2">Description / Ref</th>
              <th className="px-4 py-2 text-right">Amount</th>
              <th className="px-4 py-2">Status</th>
              <th className="px-4 py-2">Match Book Entry</th>
              <th className="px-4 py-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((l) => (
              <tr key={l.id}>
                <td className="px-4 py-2 font-mono text-xs">{l.date}</td>
                <td className="px-4 py-2">
                  <div className="font-medium text-slate-900">{l.description}</div>
                  {l.reference && <div className="text-xs text-slate-500">Ref: {l.reference}</div>}
                </td>
                <td
                  className={`px-4 py-2 text-right font-mono font-semibold ${
                    l.amountLkr >= 0 ? "text-teal-700" : "text-rose-700"
                  }`}
                >
                  {formatLkrFixed(l.amountLkr)}
                </td>
                <td className="px-4 py-2 text-xs uppercase font-semibold text-slate-600">
                  {l.matchStatus.replace("_", " ")}
                </td>
                <td className="px-4 py-2">
                  <select
                    value={l.matchedBookEntryId ?? ""}
                    onChange={(e) => handleManualMatch(l.id, e.target.value)}
                    className="rounded border border-slate-300 px-2 py-1 text-xs"
                  >
                    <option value="">Unmatched</option>
                    {bookEntries.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.date} · {b.description} ({formatLkrFixed(b.amountLkr)})
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-2 text-right">
                  <button
                    type="button"
                    onClick={() => handleToggleExclude(l.id)}
                    className="rounded border border-slate-200 px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    {l.matchStatus === "excluded" ? "Restore" : "Exclude"}
                  </button>
                </td>
              </tr>
            ))}
            {lines.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  Upload or paste a bank statement CSV to start reconciliation.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
