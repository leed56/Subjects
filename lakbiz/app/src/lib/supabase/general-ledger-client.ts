"use client";

import { createBrowserClient } from "@/lib/supabase/client";
import type {
  JournalBatchSummary,
  LedgerAccount,
  LedgerAccountKind,
  NormalizedJournalLine,
  TrialBalanceRow,
} from "@/lib/general-ledger";

export async function initializeGeneralLedgerRpc(
  organizationId: string,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = createBrowserClient();
  if (!supabase) return { ok: false, error: "Supabase not configured" };
  const { error } = await supabase.rpc("initialize_general_ledger", {
    p_organization_id: organizationId,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function fetchGeneralLedgerTrialBalanceRpc(
  organizationId: string,
): Promise<{ data: TrialBalanceRow[]; error: string | null }> {
  const supabase = createBrowserClient();
  if (!supabase) return { data: [], error: "Supabase not configured" };
  const { data, error } = await supabase.rpc("get_general_ledger_trial_balance", {
    p_organization_id: organizationId,
  });
  if (error) return { data: [], error: error.message };
  return {
    data: ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      accountId: String(row.account_id),
      code: String(row.code),
      name: String(row.name),
      kind: String(row.kind) as LedgerAccountKind,
      debitMinor: Number(row.debit_minor ?? 0),
      creditMinor: Number(row.credit_minor ?? 0),
    })),
    error: null,
  };
}

export async function fetchLedgerAccounts(
  organizationId: string,
): Promise<{ data: LedgerAccount[]; error: string | null }> {
  const supabase = createBrowserClient();
  if (!supabase) return { data: [], error: "Supabase not configured" };
  const { data, error } = await supabase
    .from("ledger_accounts")
    .select("id, code, name, kind")
    .eq("organization_id", organizationId)
    .order("code", { ascending: true });
  if (error) return { data: [], error: error.message };
  return {
    data: (data ?? []).map((row) => ({
      id: String(row.id),
      code: String(row.code),
      name: String(row.name),
      kind: String(row.kind) as LedgerAccountKind,
    })),
    error: null,
  };
}

export async function fetchJournalBatches(
  organizationId: string,
): Promise<{ data: JournalBatchSummary[]; error: string | null }> {
  const supabase = createBrowserClient();
  if (!supabase) return { data: [], error: "Supabase not configured" };
  const { data, error } = await supabase
    .from("journal_batches")
    .select("id, source_key, journal_date, memo, currency, status, created_at")
    .eq("organization_id", organizationId)
    .order("journal_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return { data: [], error: error.message };
  return {
    data: (data ?? []).map((row) => ({
      id: String(row.id),
      sourceKey: String(row.source_key),
      journalDate: String(row.journal_date),
      memo: String(row.memo),
      currency: String(row.currency ?? "LKR"),
      status: String(row.status),
      createdAt: String(row.created_at),
    })),
    error: null,
  };
}

export async function postGeneralLedgerJournalRpc(
  organizationId: string,
  input: {
    sourceKeyUuid: string;
    date: string;
    memo: string;
    lines: NormalizedJournalLine[];
  },
): Promise<{ ok: boolean; batchId?: string; error?: string }> {
  const supabase = createBrowserClient();
  if (!supabase) return { ok: false, error: "Supabase not configured" };
  const { data, error } = await supabase.rpc("post_general_ledger_journal", {
    p_organization_id: organizationId,
    p_source_key: `manual:${input.sourceKeyUuid}`,
    p_date: input.date,
    p_memo: input.memo.trim(),
    p_lines: input.lines.map((l) => ({
      accountCode: l.accountCode,
      debitMinor: String(l.debitMinor),
      creditMinor: String(l.creditMinor),
    })),
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, batchId: data ? String(data) : undefined };
}
