"use client";

import { createBrowserClient } from "@/lib/supabase/client";

export type ReturnAccountingAdjustment = {
  creditNoteId: string;
  creditNoteNo: string;
  returnId: string;
  saleId: string;
  issuedAt: string;
  grossCredit: number;
  outputVatReversal: number;
  netRevenueReversal: number;
  reversedCogs?: number;
  reversedProfit?: number;
};

export function returnAccountingSchemaUnavailable(error: string | null | undefined): boolean {
  const value = (error ?? "").toLowerCase();
  return (
    value.includes("sale_credit_notes") ||
    value.includes("sale_return_financials") ||
    value.includes("does not exist") ||
    value.includes("schema cache") ||
    value.includes("could not find the table")
  );
}

/** PostgREST caps each response. Read every page before calculating totals. */
export async function collectAccountingPages(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: Record<string, unknown>[] | null; error: { message: string } | null }>,
): Promise<{ data: Record<string, unknown>[]; error: string | null }> {
  const rows: Record<string, unknown>[] = [];
  const size = 500;
  for (let from = 0; ; from += size) {
    const result = await fetchPage(from, from + size - 1);
    if (result.error) return { data: [], error: result.error.message };
    const page = result.data ?? [];
    rows.push(...page);
    if (page.length < size) return { data: rows, error: null };
  }
}

/**
 * Return accounting is cloud-only because physical returns and credit notes are
 * transactional server workflows, not part of the local-first AppData snapshot.
 *
 * `includeOwnerFinancials` controls whether the owner-only COGS/profit snapshot
 * is queried. Non-owner callers can still net revenue/VAT from customer-facing
 * credit notes without ever requesting hidden buy-cost data.
 */
export async function fetchOrgReturnAccountingAdjustments(
  organizationId: string,
  includeOwnerFinancials = false,
): Promise<{ data: ReturnAccountingAdjustment[]; error: string | null }> {
  const supabase = createBrowserClient();
  if (!supabase) return { data: [], error: "Supabase not configured" };

  const [noteResult, voidedSalesResult] = await Promise.all([
    collectAccountingPages((from, to) => supabase
      .from("sale_credit_notes")
      .select(
        "id, credit_note_no, return_id, sale_id, issued_at, gross_credit, output_vat_reversal, net_revenue_reversal",
      )
      .eq("organization_id", organizationId)
      .order("issued_at", { ascending: true }).order("id", { ascending: true }).range(from, to)),
    collectAccountingPages((from, to) => supabase
      .from("grocery_test_sale_voids")
      .select("sale_id")
      .eq("organization_id", organizationId).order("sale_id", { ascending: true }).range(from, to)),
  ]);

  if (noteResult.error) return { data: [], error: noteResult.error };
  if (voidedSalesResult.error) return { data: [], error: voidedSalesResult.error };

  const voidedSaleIds = new Set(
    (voidedSalesResult.data ?? []).map((row) => String(row.sale_id)),
  );
  const base: ReturnAccountingAdjustment[] = (noteResult.data ?? [])
    .filter((row) => !voidedSaleIds.has(String(row.sale_id)))
    .map((row) => ({
    creditNoteId: String(row.id),
    creditNoteNo: String(row.credit_note_no ?? row.id),
    returnId: String(row.return_id),
    saleId: String(row.sale_id),
    issuedAt: String(row.issued_at),
    grossCredit: Number(row.gross_credit ?? 0),
    outputVatReversal: Number(row.output_vat_reversal ?? 0),
    netRevenueReversal: Number(row.net_revenue_reversal ?? 0),
    }));

  if (!includeOwnerFinancials || base.length === 0) {
    return { data: base, error: null };
  }

  const returnIds = [...new Set(base.map((row) => row.returnId))];
  const financeRows: Record<string, unknown>[] = [];
  for (let start = 0; start < returnIds.length; start += 200) {
    const financeResult = await supabase.from("sale_return_financials")
      .select("return_id, reversed_cogs, reversed_profit")
      .eq("organization_id", organizationId).in("return_id", returnIds.slice(start, start + 200));
    if (financeResult.error) return { data: [], error: financeResult.error.message };
    financeRows.push(...(financeResult.data ?? []));
  }

  const finance = new Map(
    financeRows.map((row) => [
      String(row.return_id),
      {
        reversedCogs: Number(row.reversed_cogs ?? 0),
        reversedProfit: Number(row.reversed_profit ?? 0),
      },
    ] as const),
  );

  return {
    data: base.map((row) => ({ ...row, ...finance.get(row.returnId) })),
    error: null,
  };
}
