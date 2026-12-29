"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ProBadge, ProPageHeader } from "@/components/ui/pro-shell";
import { useToast } from "@/components/ui/toast";
import { WriteDisabledHint } from "@/components/write-disabled-hint";
import { formatLkrFixed, fromMinorUnits, newId, toMinorUnits } from "@/lib/format";
import {
  buildFinancialStatements,
  validateJournalDraft,
  type JournalBatchSummary,
  type JournalLineDraft,
  type LedgerAccount,
  type TrialBalanceRow,
} from "@/lib/general-ledger";
import { useLocale } from "@/lib/i18n/locale-provider";
import {
  fetchGeneralLedgerTrialBalanceRpc,
  fetchJournalBatches,
  fetchLedgerAccounts,
  initializeGeneralLedgerRpc,
  postGeneralLedgerJournalRpc,
} from "@/lib/supabase/general-ledger-client";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useWriteAccess } from "@/lib/subscription/use-can-write";

type AccountingTab = "trial_balance" | "pnl" | "balance_sheet" | "journals";

function copyFor(locale: string) {
  if (locale === "si") {
    return {
      eyebrow: "ද්විත්ව සටහන් ගිණුම්කරණය",
      title: "සාමාන්‍ය ලෙජරය සහ මූල්‍ය ප්‍රකාශන",
      description: "ගිණුම් සටහන්, ශේෂ පිරික්සුම (Trial Balance), ලාභ-අලාභ ප්‍රකාශනය (P&L) සහ ශේෂ පත්‍රය (Balance Sheet).",
      tabTb: "ශේෂ පිරික්සුම",
      tabPnl: "ලාභ-අලාභ (P&L)",
      tabBs: "ශේෂ පත්‍රය",
      tabJournals: "ජර්නල් සටහන්",
      initCoa: "ගිණුම් සටහන් අරඹන්න (COA)",
      refresh: "යාවත්කාලීන",
      postJournal: "ජර්නල් සටහන පළ කරන්න",
      ownerOnly: "සාමාන්‍ය ලෙජරය සහ මූල්‍ය ප්‍රකාශන හිමිකරුට පමණක් විවෘත වේ.",
    };
  }
  if (locale === "ta") {
    return {
      eyebrow: "இரட்டைப் பதிவு கணக்கியல்",
      title: "பொதுப் பேரேடு & நிதி அறிக்கைகள்",
      description: "கணக்குப் பட்டியல், இருப்புச் சோதனை (Trial Balance), லாப நட்ட கணக்கு (P&L) மற்றும் இருப்புநிலைக் குறிப்பு.",
      tabTb: "இருப்புச் சோதனை",
      tabPnl: "லாப நட்டம் (P&L)",
      tabBs: "இருப்புநிலை",
      tabJournals: "ஜர்னல் பதிவுகள்",
      initCoa: "கணக்குப் பட்டியலைத் தொடங்கு",
      refresh: "புதுப்பி",
      postJournal: "ஜர்னல் பதிவிடு",
      ownerOnly: "பொதுப் பேரேடு மற்றும் நிதி அறிக்கைகள் உரிமையாளருக்கு மட்டுமே.",
    };
  }
  return {
    eyebrow: "Double-entry financial accounting",
    title: "General Ledger & Statements",
    description: "Chart of accounts, balanced double-entry journals, Trial Balance, Profit & Loss (Gross vs Net), and Balance Sheet.",
    tabTb: "Trial Balance",
    tabPnl: "Profit & Loss",
    tabBs: "Balance Sheet",
    tabJournals: "Journal Entries",
    initCoa: "Initialize Chart of Accounts",
    refresh: "Refresh",
    postJournal: "Post balanced journal",
    ownerOnly: "General Ledger and financial statements require owner access with an active organization.",
  };
}

export function AccountingWorkspace() {
  const { org, orgRole, canSeeFinancials } = useSubscription();
  const { canWrite } = useWriteAccess();
  const { locale } = useLocale();
  const { toast } = useToast();
  const c = copyFor(locale);
  const isOwner = orgRole === "owner" && canSeeFinancials && org.isAuthenticated;

  const [tab, setTab] = useState<AccountingTab>("trial_balance");
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [tbRows, setTbRows] = useState<TrialBalanceRow[]>([]);
  const [batches, setBatches] = useState<JournalBatchSummary[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Manual journal composer
  const [journalDate, setJournalDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [journalMemo, setJournalMemo] = useState("");
  const [draftLines, setDraftLines] = useState<JournalLineDraft[]>([
    { accountCode: "1000", debitLkr: "", creditLkr: "" },
    { accountCode: "3000", debitLkr: "", creditLkr: "" },
  ]);
  const [posting, setPosting] = useState(false);

  const loadLedger = useCallback(async () => {
    if (!org.id || !isOwner) return;
    setLoading(true);
    setLoadError(null);
    const [accRes, tbRes, batchRes] = await Promise.all([
      fetchLedgerAccounts(org.id),
      fetchGeneralLedgerTrialBalanceRpc(org.id),
      fetchJournalBatches(org.id),
    ]);
    setLoading(false);
    const err = accRes.error || tbRes.error || batchRes.error;
    if (err) setLoadError(err);
    setAccounts(accRes.data);
    setTbRows(tbRes.data);
    setBatches(batchRes.data);
  }, [org.id, isOwner]);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const statements = useMemo(() => buildFinancialStatements(tbRows), [tbRows]);

  const draftTotals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const l of draftLines) {
      debit += l.debitLkr === "" ? 0 : Math.max(0, toMinorUnits(Number(l.debitLkr) || 0));
      credit += l.creditLkr === "" ? 0 : Math.max(0, toMinorUnits(Number(l.creditLkr) || 0));
    }
    return { debit, credit, diff: debit - credit };
  }, [draftLines]);

  const handleInitCoa = async () => {
    if (!org.id || !canWrite || initializing) return;
    setInitializing(true);
    const res = await initializeGeneralLedgerRpc(org.id);
    setInitializing(false);
    if (!res.ok) {
      toast({ tone: "error", title: res.error ?? "Could not initialize Chart of Accounts." });
      return;
    }
    toast({ tone: "success", title: "Chart of Accounts initialized (14 standard accounts)." });
    void loadLedger();
  };

  const handlePostJournal = async () => {
    if (!org.id || !canWrite || posting) return;
    const validated = validateJournalDraft(journalMemo, journalDate, draftLines);
    if (!validated.ok) {
      toast({ tone: "error", title: validated.error });
      return;
    }
    setPosting(true);
    const res = await postGeneralLedgerJournalRpc(org.id, {
      sourceKeyUuid: newId(),
      date: journalDate,
      memo: journalMemo,
      lines: validated.lines,
    });
    setPosting(false);
    if (!res.ok) {
      toast({ tone: "error", title: res.error ?? "Failed to post journal." });
      return;
    }
    toast({ tone: "success", title: `Journal posted (${formatLkrFixed(fromMinorUnits(validated.totalMinor))}).` });
    setJournalMemo("");
    setDraftLines([
      { accountCode: accounts[0]?.code ?? "1000", debitLkr: "", creditLkr: "" },
      { accountCode: accounts[1]?.code ?? "3000", debitLkr: "", creditLkr: "" },
    ]);
    void loadLedger();
  };

  return (
    <div className="space-y-4">
      <ProPageHeader
        eyebrow={c.eyebrow}
        title={c.title}
        description={c.description}
        actions={
          isOwner && (
            <div className="flex flex-wrap gap-2">
              {accounts.length === 0 && canWrite && (
                <button
                  type="button"
                  disabled={initializing}
                  onClick={() => void handleInitCoa()}
                  className="h-10 rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {initializing ? "Initializing…" : c.initCoa}
                </button>
              )}
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadLedger()}
                className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                {c.refresh}
              </button>
            </div>
          )
        }
      />

      <WriteDisabledHint />

      {!isOwner ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm font-semibold text-slate-600">
          {c.ownerOnly}
        </div>
      ) : (
        <>
          {loadError && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
              {loadError}
            </div>
          )}

          {/* Tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
            {(
              [
                ["trial_balance", c.tabTb],
                ["pnl", c.tabPnl],
                ["balance_sheet", c.tabBs],
                ["journals", `${c.tabJournals} (${batches.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  tab === id
                    ? "bg-teal-700 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-teal-300"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Trial Balance */}
          {tab === "trial_balance" && (
            <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">{c.tabTb}</h2>
                <ProBadge tone={statements.trialBalance.balanced ? "emerald" : "amber"}>
                  {statements.trialBalance.balanced ? "Balanced" : "Out of balance"}
                </ProBadge>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Code</th>
                    <th className="px-4 py-2">Account</th>
                    <th className="px-4 py-2">Type</th>
                    <th className="px-4 py-2 text-right">Debit (LKR)</th>
                    <th className="px-4 py-2 text-right">Credit (LKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {statements.trialBalance.rows.map((r) => (
                    <tr key={r.accountId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2 font-mono font-bold text-slate-700">{r.code}</td>
                      <td className="px-4 py-2 font-semibold text-slate-900">{r.name}</td>
                      <td className="px-4 py-2 capitalize text-slate-500">{r.kind}</td>
                      <td className="px-4 py-2 text-right font-mono font-semibold text-slate-900">
                        {r.debitMinor > 0 ? formatLkrFixed(fromMinorUnits(r.debitMinor)) : "—"}
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-semibold text-slate-900">
                        {r.creditMinor > 0 ? formatLkrFixed(fromMinorUnits(r.creditMinor)) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-mono text-xs font-extrabold text-slate-950">
                  <tr>
                    <td colSpan={3} className="px-4 py-2.5 font-sans">Totals</td>
                    <td className="px-4 py-2.5 text-right">{formatLkrFixed(fromMinorUnits(statements.trialBalance.totalDebitMinor))}</td>
                    <td className="px-4 py-2.5 text-right">{formatLkrFixed(fromMinorUnits(statements.trialBalance.totalCreditMinor))}</td>
                  </tr>
                </tfoot>
              </table>
            </section>
          )}

          {/* Profit & Loss */}
          {tab === "pnl" && (
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                  <p className="text-[11px] font-bold uppercase text-slate-500">Sales Revenue</p>
                  <p className="mt-1 font-mono text-lg font-extrabold text-slate-950">
                    {formatLkrFixed(fromMinorUnits(statements.profitAndLoss.revenueMinor))}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                  <p className="text-[11px] font-bold uppercase text-slate-500">Cost of Goods Sold</p>
                  <p className="mt-1 font-mono text-lg font-extrabold text-slate-900">
                    {formatLkrFixed(fromMinorUnits(statements.profitAndLoss.cogsMinor))}
                  </p>
                </div>
                <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3">
                  <p className="text-[11px] font-bold uppercase text-teal-800">Gross Profit</p>
                  <p className="mt-1 font-mono text-lg font-extrabold text-teal-900">
                    {formatLkrFixed(fromMinorUnits(statements.profitAndLoss.grossProfitMinor))}
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                  <p className="text-[11px] font-bold uppercase text-emerald-800">Net Profit</p>
                  <p className="mt-1 font-mono text-lg font-extrabold text-emerald-950">
                    {formatLkrFixed(fromMinorUnits(statements.profitAndLoss.netProfitMinor))}
                  </p>
                </div>
              </div>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-xs">
                <div className="flex justify-between px-4 py-2.5 font-semibold text-slate-700">
                  <span>Operating Expenses (Stock Loss, OpEx, FX)</span>
                  <span className="font-mono font-bold text-rose-700">
                    -{formatLkrFixed(fromMinorUnits(statements.profitAndLoss.operatingExpensesMinor))}
                  </span>
                </div>
                <div className="flex justify-between bg-slate-50 px-4 py-3 text-sm font-extrabold text-slate-950">
                  <span>Net Profit (Gross Profit − Operating Expenses)</span>
                  <span className="font-mono">{formatLkrFixed(fromMinorUnits(statements.profitAndLoss.netProfitMinor))}</span>
                </div>
              </div>
            </section>
          )}

          {/* Balance Sheet */}
          {tab === "balance_sheet" && (
            <section className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <h3 className="border-b border-slate-100 pb-2 text-xs font-extrabold uppercase tracking-wider text-slate-600">
                  Assets
                </h3>
                <div className="mt-2 divide-y divide-slate-100 text-xs">
                  {statements.balanceSheet.assetRows.map((a) => (
                    <div key={a.code} className="flex justify-between py-2">
                      <span className="font-semibold text-slate-800">{a.code} · {a.name}</span>
                      <span className="font-mono font-bold text-slate-950">{formatLkrFixed(fromMinorUnits(a.amountMinor))}</span>
                    </div>
                  ))}
                  <div className="flex justify-between pt-2.5 text-sm font-extrabold text-slate-950">
                    <span>Total Assets</span>
                    <span className="font-mono">{formatLkrFixed(fromMinorUnits(statements.balanceSheet.totalAssetsMinor))}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                    Liabilities & Equity
                  </h3>
                  <ProBadge tone={statements.balanceSheet.balanced ? "emerald" : "amber"}>
                    {statements.balanceSheet.balanced ? "A = L + E" : "Check balance"}
                  </ProBadge>
                </div>
                <div className="mt-2 divide-y divide-slate-100 text-xs">
                  {statements.balanceSheet.liabilityRows.map((l) => (
                    <div key={l.code} className="flex justify-between py-2">
                      <span className="font-semibold text-slate-800">{l.code} · {l.name}</span>
                      <span className="font-mono font-bold text-slate-950">{formatLkrFixed(fromMinorUnits(l.amountMinor))}</span>
                    </div>
                  ))}
                  {statements.balanceSheet.equityRows.map((eq) => (
                    <div key={eq.code} className="flex justify-between py-2">
                      <span className="font-semibold text-slate-800">{eq.code} · {eq.name}</span>
                      <span className="font-mono font-bold text-slate-950">{formatLkrFixed(fromMinorUnits(eq.amountMinor))}</span>
                    </div>
                  ))}
                  <div className="flex justify-between py-2 text-teal-800">
                    <span className="font-semibold">Current Period Net Profit</span>
                    <span className="font-mono font-bold">
                      {formatLkrFixed(fromMinorUnits(statements.balanceSheet.retainedNetProfitMinor))}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2.5 text-sm font-extrabold text-slate-950">
                    <span>Total Liabilities & Equity</span>
                    <span className="font-mono">
                      {formatLkrFixed(fromMinorUnits(statements.balanceSheet.totalLiabilitiesAndEquityMinor))}
                    </span>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Journal Entries Composer + History */}
          {tab === "journals" && (
            <div className="space-y-4">
              {canWrite && accounts.length > 0 && (
                <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <h3 className="text-sm font-extrabold text-slate-950">{c.postJournal}</h3>
                  <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
                    <input
                      type="date"
                      value={journalDate}
                      onChange={(e) => setJournalDate(e.target.value)}
                      className="h-9 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold"
                    />
                    <input
                      value={journalMemo}
                      onChange={(e) => setJournalMemo(e.target.value)}
                      placeholder="Journal memo (e.g. Opening cash balance, bank deposit, adjustment reversal)"
                      className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold"
                    />
                  </div>
                  <div className="space-y-2">
                    {draftLines.map((line, idx) => (
                      <div key={idx} className="grid grid-cols-[1fr_120px_120px_32px] items-center gap-2">
                        <select
                          value={line.accountCode}
                          onChange={(e) =>
                            setDraftLines((cur) =>
                              cur.map((r, i) => (i === idx ? { ...r, accountCode: e.target.value } : r)),
                            )
                          }
                          className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold"
                        >
                          {accounts.map((a) => (
                            <option key={a.id} value={a.code}>
                              {a.code} — {a.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          placeholder="Debit"
                          value={line.debitLkr}
                          onChange={(e) =>
                            setDraftLines((cur) =>
                              cur.map((r, i) =>
                                i === idx ? { ...r, debitLkr: e.target.value === "" ? "" : Number(e.target.value), creditLkr: "" } : r,
                              ),
                            )
                          }
                          className="h-9 rounded-lg border border-slate-200 px-2 text-right font-mono text-xs font-bold"
                        />
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          placeholder="Credit"
                          value={line.creditLkr}
                          onChange={(e) =>
                            setDraftLines((cur) =>
                              cur.map((r, i) =>
                                i === idx ? { ...r, creditLkr: e.target.value === "" ? "" : Number(e.target.value), debitLkr: "" } : r,
                              ),
                            )
                          }
                          className="h-9 rounded-lg border border-slate-200 px-2 text-right font-mono text-xs font-bold"
                        />
                        {draftLines.length > 2 ? (
                          <button
                            type="button"
                            onClick={() => setDraftLines((cur) => cur.filter((_, i) => i !== idx))}
                            className="h-9 rounded-lg border border-slate-200 text-xs font-bold text-slate-500 hover:text-rose-600"
                          >
                            ×
                          </button>
                        ) : <span />}
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setDraftLines((cur) => [...cur, { accountCode: accounts[0]?.code ?? "1000", debitLkr: "", creditLkr: "" }])
                      }
                      className="font-bold text-teal-700 hover:underline"
                    >
                      + Add line
                    </button>
                    <div className="flex items-center gap-3 font-mono">
                      <span>Dr: {formatLkrFixed(fromMinorUnits(draftTotals.debit))}</span>
                      <span>Cr: {formatLkrFixed(fromMinorUnits(draftTotals.credit))}</span>
                      <button
                        type="button"
                        disabled={posting || draftTotals.debit <= 0 || draftTotals.diff !== 0}
                        onClick={() => void handlePostJournal()}
                        className="h-9 rounded-lg bg-teal-700 px-4 font-sans text-xs font-extrabold text-white hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500"
                      >
                        {posting ? "Posting…" : c.postJournal}
                      </button>
                    </div>
                  </div>
                </section>
              )}

              <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Date</th>
                      <th className="px-4 py-2">Memo</th>
                      <th className="px-4 py-2">Source Key</th>
                      <th className="px-4 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batches.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                          No posted journal batches yet.
                        </td>
                      </tr>
                    ) : (
                      batches.map((b) => (
                        <tr key={b.id}>
                          <td className="whitespace-nowrap px-4 py-2 font-mono font-semibold text-slate-700">{b.journalDate}</td>
                          <td className="px-4 py-2 font-bold text-slate-900">{b.memo}</td>
                          <td className="px-4 py-2 font-mono text-[11px] text-slate-500">{b.sourceKey}</td>
                          <td className="px-4 py-2"><ProBadge tone="emerald">{b.status}</ProBadge></td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
