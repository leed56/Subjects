"use client";

import { useEffect, useMemo, useState } from "react";
import { Dialog } from "@/components/ui/overlay";
import { useLocale } from "@/lib/i18n/locale-provider";
import { groceryCategoryLabel } from "@/lib/grocery-localization";
import { suggestGroceryCategory, type CategorySuggestion } from "@/lib/grocery-category-review";
import { fetchGroceryCategoryAudit, type CategoryAuditRow } from "@/lib/supabase/grocery-category-review-client";
import type { Product } from "@/lib/types";

const copy = {
  en: {
    title: "Inventory category review", description: "Review suggestions before changing any product categories.",
    current: "Current", suggested: "Suggested", approve: "Approve", reject: "Reject",
    approveSelected: "Approve selected", selectAll: "Select all", showRejected: "Show rejected suggestions",
    empty: "No pending suggestions.", loading: "Loading review history…", close: "Close",
    unavailable: "Category review is unavailable. Check the connection and database migration.",
    saved: "Review saved", failed: "Review could not be saved", selected: "Select",
    rejected: "Rejected", review: "Review categories", online: "Changes require an online, authorized shop session.",
  },
  si: {
    title: "තොග කාණ්ඩ සමාලෝචනය", description: "කාණ්ඩ වෙනස් කිරීමට පෙර යෝජනා පරීක්ෂා කරන්න.",
    current: "දැනට", suggested: "යෝජිත", approve: "අනුමත කරන්න", reject: "ප්‍රතික්ෂේප කරන්න",
    approveSelected: "තෝරාගත් ඒවා අනුමත කරන්න", selectAll: "සියල්ල තෝරන්න", showRejected: "ප්‍රතික්ෂේප කළ යෝජනා පෙන්වන්න",
    empty: "සමාලෝචනයට යෝජනා නැත.", loading: "සමාලෝචන ඉතිහාසය පූරණය වෙමින්…", close: "වසන්න",
    unavailable: "කාණ්ඩ සමාලෝචනය ලබාගත නොහැක. සම්බන්ධතාව සහ දත්ත සමුදා සංක්‍රමණය පරීක්ෂා කරන්න.",
    saved: "සමාලෝචනය සුරකින ලදී", failed: "සමාලෝචනය සුරැකිය නොහැක", selected: "තෝරන්න",
    rejected: "ප්‍රතික්ෂේප කළ", review: "කාණ්ඩ සමාලෝචනය", online: "වෙනස්කම් සඳහා අවසර ලත් සබැඳි සැසියක් අවශ්‍යයි.",
  },
  ta: {
    title: "சரக்கு வகை மதிப்பாய்வு", description: "பொருள் வகைகளை மாற்றும் முன் பரிந்துரைகளை மதிப்பாய்வு செய்யவும்.",
    current: "தற்போது", suggested: "பரிந்துரை", approve: "ஒப்புதல்", reject: "நிராகரி",
    approveSelected: "தேர்ந்தவற்றை ஒப்புக்கொள்", selectAll: "அனைத்தையும் தேர்ந்தெடு", showRejected: "நிராகரித்தவற்றைக் காட்டு",
    empty: "நிலுவைப் பரிந்துரைகள் இல்லை.", loading: "வரலாறு ஏற்றப்படுகிறது…", close: "மூடு",
    unavailable: "வகை மதிப்பாய்வு கிடைக்கவில்லை. இணைப்பையும் தரவுத்தள மாற்றத்தையும் சரிபார்க்கவும்.",
    saved: "மதிப்பாய்வு சேமிக்கப்பட்டது", failed: "மதிப்பாய்வைச் சேமிக்க முடியவில்லை", selected: "தேர்ந்தெடு",
    rejected: "நிராகரிக்கப்பட்டது", review: "வகைகளை மதிப்பாய்வு செய்", online: "மாற்றங்களுக்கு அனுமதியுள்ள இணைய அமர்வு தேவை.",
  },
};

export function GroceryCategoryReview({ open, onClose, organizationId, products, onReview }: {
  open: boolean;
  onClose: () => void;
  organizationId: string | null;
  products: Product[];
  onReview: (suggestion: CategorySuggestion, decision: "approve" | "reject") => Promise<{ ok: boolean; error?: string }>;
}) {
  const { locale } = useLocale();
  const c = copy[locale];
  const [audit, setAudit] = useState<CategoryAuditRow[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showRejected, setShowRejected] = useState(false);

  useEffect(() => {
    if (!open || !organizationId) return;
    let cancelled = false;
    setAudit(null);
    setLoadError(false);
    setMessage("");
    setSelected(new Set());
    setShowRejected(false);
    void fetchGroceryCategoryAudit(organizationId).then((result) => {
      if (cancelled) return;
      if (result.error) setLoadError(true);
      else setAudit(result.data);
    }).catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [open, organizationId]);

  const suggestions = useMemo(() => products.flatMap((product) => {
    const suggestion = suggestGroceryCategory(product);
    if (!suggestion) return [];
    const rejected = audit?.some((row) => row.eventType === "rejected" && row.productId === product.id &&
      row.previousCategory === suggestion.currentCategory && row.nextCategory === suggestion.suggestedCategory) ?? false;
    return [{ ...suggestion, rejected }];
  }), [products, audit]);
  const visible = suggestions.filter((item) => showRejected || !item.rejected);
  const selectable = visible.filter((item) => !item.rejected);

  function toggle(id: string) {
    setSelected((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function submit(items: CategorySuggestion[], decision: "approve" | "reject") {
    if (busy || !items.length) return;
    setBusy(true);
    setMessage("");
    let saved = 0;
    let error = "";
    try {
      for (const item of items) {
        const result = await onReview(item, decision);
        if (!result.ok) { error = result.error ?? ""; break; }
        saved++;
        if (decision === "reject") {
          setAudit((old) => [...(old ?? []), {
            id: item.productId, productId: item.productId, previousCategory: item.currentCategory,
            nextCategory: item.suggestedCategory, eventType: "rejected", recordedAt: new Date().toISOString(),
          }]);
        }
        setSelected((old) => { const next = new Set(old); next.delete(item.productId); return next; });
      }
      setMessage(error || saved < items.length ? `${c.failed} (${saved}/${items.length})${error ? ` · ${error}` : ""}` : `${c.saved} · ${saved}`);
    } catch {
      setMessage(c.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={() => { if (!busy) onClose(); }} title={c.title} description={c.description} size="lg">
      <div className="min-h-0 space-y-3 overflow-y-auto p-5">
        {!organizationId || loadError ? <p role="alert" className="text-sm text-amber-800">{c.unavailable}</p> :
          audit === null ? <p role="status" className="text-sm text-slate-600">{c.loading}</p> : <>
            <p className="text-sm text-slate-600">{c.online}</p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={selectable.length > 0 && selectable.every((i) => selected.has(i.productId))}
                  disabled={busy || !selectable.length} onChange={(e) => setSelected(e.target.checked ? new Set(selectable.map((i) => i.productId)) : new Set())} />
                {c.selectAll}
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={showRejected} disabled={busy} onChange={(e) => setShowRejected(e.target.checked)} />{c.showRejected}
              </label>
              <button type="button" disabled={busy || !selected.size} onClick={() => void submit(selectable.filter((i) => selected.has(i.productId)), "approve")}
                className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {c.approveSelected} ({selected.size})
              </button>
            </div>
            {!visible.length && <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">{c.empty}</p>}
            {visible.map((item) => <div key={item.productId} className="space-y-2 rounded-xl border border-slate-200 p-4">
              <div className="flex items-start gap-3">
                {!item.rejected && <input type="checkbox" aria-label={`${c.selected} ${item.name}`} checked={selected.has(item.productId)}
                  disabled={busy} onChange={() => toggle(item.productId)} />}
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{item.name}</p>
                  <p className="text-sm text-slate-600">{c.current} · {groceryCategoryLabel(item.currentCategory, locale)}</p>
                  <p className="text-sm font-semibold text-teal-800">{c.suggested} · {groceryCategoryLabel(item.suggestedCategory, locale)}</p>
                  <p className="mt-1 text-sm text-slate-600">{item.reason[locale]}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => void submit([item], "approve")} className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{c.approve}</button>
                {!item.rejected ? <button type="button" disabled={busy} onClick={() => void submit([item], "reject")} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50">{c.reject}</button>
                  : <span className="self-center text-sm text-slate-500">{c.rejected}</span>}
              </div>
            </div>)}
          </>}
        {message && <p role="status" className="text-sm text-slate-700">{message}</p>}
        <button type="button" disabled={busy} onClick={onClose} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">{c.close}</button>
      </div>
    </Dialog>
  );
}
