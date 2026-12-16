"use client";

import { createBrowserClient } from "@/lib/supabase/client";
import type { CategoryChange } from "@/lib/reports/department-revenue";

export type CategoryAuditRow = CategoryChange & { eventType: "changed" | "rejected"; nextCategory: string | null };

export async function fetchGroceryCategoryAudit(organizationId: string): Promise<{ data: CategoryAuditRow[]; error: string | null }> {
  const client = createBrowserClient();
  if (!client) return { data: [], error: "Supabase not configured" };
  const rows: CategoryAuditRow[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from("grocery_product_category_audit")
      .select("id, product_id, previous_category, next_category, event_type, recorded_at")
      .eq("organization_id", organizationId)
      .order("recorded_at", { ascending: true }).order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) return { data: [], error: error.message };
    for (const row of data ?? []) {
      rows.push({
        id: String(row.id), productId: String(row.product_id),
        previousCategory: row.previous_category == null ? null : String(row.previous_category),
        nextCategory: row.next_category == null ? null : String(row.next_category),
        eventType: row.event_type === "rejected" ? "rejected" : "changed",
        recordedAt: String(row.recorded_at),
      });
    }
    if (!data || data.length < pageSize) break;
  }
  return { data: rows, error: null };
}

export async function submitGroceryCategoryReview(input: {
  organizationId: string;
  productId: string;
  currentCategory: string;
  suggestedCategory: string;
  decision: "approve" | "reject";
}): Promise<{ ok: boolean; error?: string }> {
  const client = createBrowserClient();
  if (!client) return { ok: false, error: "Supabase not configured" };
  const { error } = await client.rpc("review_grocery_product_category", {
    p_organization_id: input.organizationId, p_product_id: input.productId,
    p_expected_category: input.currentCategory, p_suggested_category: input.suggestedCategory,
    p_decision: input.decision,
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}
