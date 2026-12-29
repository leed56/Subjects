"use client";

import { useEffect, useMemo, useState } from "react";
import { BarcodeCameraScanner } from "@/components/product/barcode-camera-scanner";
import { ProBadge, ProButton, ProPageHeader } from "@/components/ui/pro-shell";
import { useToast } from "@/components/ui/toast";
import { WriteDisabledHint } from "@/components/write-disabled-hint";
import { useHardwareBarcodeScanner } from "@/hooks/use-hardware-barcode-scanner";
import { formatLkrFixed, newId } from "@/lib/format";
import { useLocale } from "@/lib/i18n/locale-provider";
import { matchPosBarcode } from "@/lib/pos-barcode-match";
import {
  buildStocktakeLinesFromProducts,
  computeStocktakeLineMetrics,
  computeStocktakeSummary,
  createStocktakeSessionNo,
  exportStocktakeCsv,
  planStocktakeAdjustments,
  readStocktakeSessions,
  writeStocktakeSessions,
  type StocktakeAdjustmentRecord,
  type StocktakeScope,
  type StocktakeSession,
} from "@/lib/stocktake";
import { useAppStore } from "@/lib/store/use-app-store";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useWriteAccess } from "@/lib/subscription/use-can-write";

function copyFor(locale: string) {
  if (locale === "si") {
    return {
      eyebrow: "භෞතික තොග ගණනය",
      title: "තොග ගණන් කිරීම (Stocktake)",
      description: "බාර්කෝඩ් ස්කෑන් කරමින් තොග ගණන් කරන්න, අඩු/වැඩි හා හානි වූ තොග පරීක්ෂා කර හිමිකරු අනුමැතියෙන් ගැළපීම් යොදන්න.",
      backToStock: "තොග වෙත",
      newSession: "නව ගණනයක් අරඹන්න",
      sessionTitle: "ගණන් කිරීමේ නම",
      location: "ශාඛාව / ගබඩාව",
      scope: "විෂය පථය",
      scopeAll: "සියලු සක්‍රීය භාණ්ඩ",
      scopeCategory: "විශේෂිත කාණ්ඩයක්",
      category: "කාණ්ඩය",
      startCount: "ගණනය අරඹන්න",
      scanPlaceholder: "බාර්කෝඩ් ස්කෑන් කරන්න හෝ භාණ්ඩය සොයන්න…",
      cameraScan: "කැමරා ස්කෑන්",
      expected: "අපේක්ෂිත",
      counted: "ගණන් කළ",
      damaged: "හානි වූ",
      variance: "වෙනස",
      value: "වටිනාකම",
      recount: "නැවත ගණනය",
      requestRecount: "නැවත ගණනය ඉල්ලන්න",
      refreshBaseline: "සජීවී තොගය යාවත්කාලීන",
      approveAdjust: "අනුමත කර තොගය ගළපන්න",
      approving: "ගැළපීම් සුරකිමින්…",
      exportCsv: "CSV බාගත කරන්න",
      history: "තොග ගණන් ඉතිහාසය",
      noSessions: "තවම තොග ගණන් කිරීමේ සැසි නැත.",
      movedNote: "ගණනය අතරතුර වෙනස් විය",
      ownerOnlyApprove: "තොග ගැළපීම් අනුමත කළ හැක්කේ හිමිකරු හෝ කළමනාකරුට පමණි.",
      approvedSuccess: "තොග ගණනය අනුමත කර ගැළපීම් යෙදීය.",
      uncounted: "ගණන් නොකළ",
      missing: "අඩු",
      excess: "වැඩි",
    };
  }
  if (locale === "ta") {
    return {
      eyebrow: "நேரடி சரக்கு எண்ணிக்கை",
      title: "சரக்கு கணக்கெடுப்பு (Stocktake)",
      description: "பார்கோடு ஸ்கேன் மூலம் சரக்கை எண்ணவும், குறைவு/மிகை/சேதத்தைச் சரிபார்த்து உரிமையாளர் ஒப்புதலுடன் சரிசெய்யவும்.",
      backToStock: "சரக்கு பக்கம்",
      newSession: "புதிய கணக்கெடுப்பு",
      sessionTitle: "கணக்கெடுப்பு பெயர்",
      location: "கிளை / கிடங்கு",
      scope: "வரம்பு",
      scopeAll: "அனைத்து செயலில் உள்ள பொருட்கள்",
      scopeCategory: "குறிப்பிட்ட வகை",
      category: "வகை",
      startCount: "கணக்கெடுப்பைத் தொடங்கு",
      scanPlaceholder: "பார்கோடு ஸ்கேன் செய் அல்லது பொருள் தேடு…",
      cameraScan: "கேமரா ஸ்கேன்",
      expected: "எதிர்பார்த்தது",
      counted: "எண்ணியது",
      damaged: "சேதம்",
      variance: "வேறுபாடு",
      value: "மதிப்பு",
      recount: "மீண்டும் எண்ணு",
      requestRecount: "மறு எண்ணிக்கை கோரு",
      refreshBaseline: "நேரடி இருப்பைப் புதுப்பி",
      approveAdjust: "ஒப்புதல் அளித்து சரிசெய்",
      approving: "சேமிக்கிறது…",
      exportCsv: "CSV பதிவிறக்கு",
      history: "கணக்கெடுப்பு வரலாறு",
      noSessions: "இன்னும் சரக்கு கணக்கெடுப்பு அமர்வுகள் இல்லை.",
      movedNote: "எண்ணும்போது மாறியது",
      ownerOnlyApprove: "உரிமையாளர் அல்லது மேலாளர் மட்டுமே சரக்கு சரிசெய்தலுக்கு ஒப்புதல் அளிக்க முடியும்.",
      approvedSuccess: "சரக்கு கணக்கெடுப்பு ஒப்புதல் அளிக்கப்பட்டு சரிசெய்யப்பட்டது.",
      uncounted: "எண்ணப்படவில்லை",
      missing: "குறைவு",
      excess: "மிகை",
    };
  }
  return {
    eyebrow: "Physical inventory counting",
    title: "Stocktake & Reconciliation",
    description: "Count physical stock with barcode scanning, track missing, excess and damaged items, and post owner-approved delta adjustments.",
    backToStock: "Back to Stock",
    newSession: "New stocktake",
    sessionTitle: "Session title",
    location: "Branch / Warehouse",
    scope: "Scope",
    scopeAll: "All active products",
    scopeCategory: "Specific category",
    category: "Category",
    startCount: "Start count session",
    scanPlaceholder: "Scan barcode or search product in this count…",
    cameraScan: "Camera scan",
    expected: "Expected",
    counted: "Counted",
    damaged: "Damaged",
    variance: "Variance",
    value: "Variance value",
    recount: "Recount",
    requestRecount: "Request recount",
    refreshBaseline: "Refresh baseline",
    approveAdjust: "Approve & post adjustments",
    approving: "Posting adjustments…",
    exportCsv: "Export CSV",
    history: "Stocktake history",
    noSessions: "No stocktake sessions yet. Start a count session above.",
    movedNote: "Moved during count",
    ownerOnlyApprove: "Only the shop owner or manager can approve and post stocktake adjustments.",
    approvedSuccess: "Stocktake approved and delta adjustments posted to inventory.",
    uncounted: "Uncounted",
    missing: "Missing",
    excess: "Excess",
  };
}

export function StocktakeWorkspace() {
  const { data, stockInToCloud, stockOutToCloud, writeOffStockToCloud } = useAppStore();
  const { org, orgRole, canSeeFinancials } = useSubscription();
  const { canWrite } = useWriteAccess();
  const { locale } = useLocale();
  const { toast } = useToast();
  const c = copyFor(locale);
  const canApprove = (orgRole === "owner" || orgRole === "manager") && canWrite;

  const orgKey = org.id ?? "demo";
  const [sessions, setSessions] = useState<StocktakeSession[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [locationName, setLocationName] = useState("Main Store");
  const [scope, setScope] = useState<StocktakeScope>("all");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [lineSearch, setLineSearch] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [highlightedProductId, setHighlightedProductId] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);

  useEffect(() => {
    const loaded = readStocktakeSessions(orgKey);
    setSessions(loaded);
    setActiveId(loaded[0]?.id ?? null);
  }, [orgKey]);

  const persistSessions = (next: StocktakeSession[]) => {
    setSessions(next);
    writeStocktakeSessions(orgKey, next);
  };

  const activeProducts = useMemo(
    () => (data?.products ?? []).filter((p) => p.active),
    [data?.products],
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of activeProducts) if (p.category) set.add(p.category);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeProducts]);

  const liveStockByProductId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of data?.products ?? []) map[p.id] = p.stockQty;
    return map;
  }, [data?.products]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeId) ?? null,
    [sessions, activeId],
  );

  const updateActiveSession = (updater: (session: StocktakeSession) => StocktakeSession) => {
    if (!activeSession) return;
    const updated = updater({ ...activeSession, updatedAt: new Date().toISOString() });
    persistSessions(sessions.map((s) => (s.id === updated.id ? updated : s)));
  };

  const handleCreateSession = () => {
    const chosenProducts =
      scope === "category" && categoryFilter
        ? activeProducts.filter((p) => p.category === categoryFilter)
        : activeProducts;
    if (chosenProducts.length === 0) {
      toast({ tone: "error", title: "No active products match this scope." });
      return;
    }
    const now = new Date().toISOString();
    const sessionNo = createStocktakeSessionNo();
    const session: StocktakeSession = {
      id: newId(),
      sessionNo,
      orgId: orgKey,
      title: title.trim() || `${locationName.trim() || "Main Store"} Count`,
      locationName: locationName.trim() || "Main Store",
      scope,
      categoryFilter: scope === "category" ? categoryFilter : "all",
      status: "draft",
      createdAt: now,
      updatedAt: now,
      lines: buildStocktakeLinesFromProducts(chosenProducts),
    };
    persistSessions([session, ...sessions]);
    setActiveId(session.id);
    setCreating(false);
    setTitle("");
    toast({ tone: "success", title: `${sessionNo} (${session.lines.length} items)` });
  };

  const handleBarcodeScan = (code: string) => {
    if (!activeSession || activeSession.status === "approved" || activeSession.status === "cancelled") return;
    const match = matchPosBarcode(code, activeProducts);
    if (match.status !== "matched") {
      toast({ tone: "error", title: `Barcode ${code} did not match a unique product.` });
      return;
    }
    const lineExists = activeSession.lines.some((l) => l.productId === match.product.id);
    if (!lineExists) {
      toast({ tone: "error", title: `${match.product.name} is not in this stocktake scope.` });
      return;
    }
    updateActiveSession((session) => ({
      ...session,
      lines: session.lines.map((l) =>
        l.productId === match.product.id
          ? {
              ...l,
              countedQty: Math.round(((l.countedQty ?? 0) + 1) * 1000) / 1000,
              countedAt: new Date().toISOString(),
            }
          : l,
      ),
    }));
    setHighlightedProductId(match.product.id);
    setLineSearch("");
    toast({ tone: "success", title: `+1 ${match.product.name}` });
  };

  useHardwareBarcodeScanner({
    enabled: Boolean(
      activeSession &&
        (activeSession.status === "draft" || activeSession.status === "recount_requested") &&
        !scannerOpen,
    ),
    allowInsideInputIds: ["stocktake-scan-input"],
    onScan: handleBarcodeScan,
  });

  const handleApproveAndAdjust = async () => {
    if (!activeSession || !canApprove || approving) return;
    if (activeSession.status === "approved" || activeSession.status === "cancelled") return;
    const plan = planStocktakeAdjustments(
      activeSession.sessionNo,
      activeSession.lines,
      liveStockByProductId,
    );
    const summary = computeStocktakeSummary(activeSession.lines, liveStockByProductId);
    if (summary.countedLines === 0) {
      toast({ tone: "error", title: "Count at least one item before approving." });
      return;
    }
    const confirmMsg =
      plan.length > 0
        ? `Approve ${activeSession.sessionNo} and post ${plan.length} delta stock adjustment(s) to live inventory?`
        : `Approve ${activeSession.sessionNo} with zero variance (no stock changes needed)?`;
    if (!window.confirm(confirmMsg)) return;

    setApproving(true);
    const applied: StocktakeAdjustmentRecord[] = [];
    for (const adj of plan) {
      let res: { ok: boolean; error?: string };
      if (adj.action === "stock_in") {
        res = await stockInToCloud(adj.productId, adj.qty, adj.note);
      } else if (adj.action === "write_off") {
        res = await writeOffStockToCloud(adj.productId, adj.qty, adj.note);
      } else {
        res = await stockOutToCloud(adj.productId, adj.qty, adj.note);
      }
      if (!res.ok) {
        setApproving(false);
        toast({
          tone: "error",
          title: `Stopped at ${adj.productName}: ${res.error ?? "Adjustment failed"}`,
        });
        return;
      }
      applied.push(adj);
    }
    setApproving(false);
    updateActiveSession((session) => ({
      ...session,
      status: "approved",
      approvedAt: new Date().toISOString(),
      approvedBy: orgRole,
      appliedAdjustments: applied,
    }));
    toast({ tone: "success", title: `${c.approvedSuccess} (${applied.length})` });
  };

  const handleExportCsv = () => {
    if (!activeSession) return;
    const csv = exportStocktakeCsv(activeSession, liveStockByProductId, canSeeFinancials);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeSession.sessionNo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const summary = useMemo(
    () => (activeSession ? computeStocktakeSummary(activeSession.lines, liveStockByProductId) : null),
    [activeSession, liveStockByProductId],
  );

  const visibleLines = useMemo(() => {
    if (!activeSession) return [];
    const q = lineSearch.trim().toLowerCase();
    if (!q) return activeSession.lines.slice(0, 150);
    return activeSession.lines
      .filter(
        (l) =>
          l.productName.toLowerCase().includes(q) ||
          (l.sku ?? "").toLowerCase().includes(q) ||
          (l.barcode ?? "").toLowerCase().includes(q),
      )
      .slice(0, 150);
  }, [activeSession, lineSearch]);

  const editable =
    Boolean(activeSession) &&
    canWrite &&
    (activeSession?.status === "draft" || activeSession?.status === "recount_requested");

  return (
    <div className="space-y-4">
      <ProPageHeader
        eyebrow={c.eyebrow}
        title={c.title}
        description={c.description}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ProButton href="/stock" variant="secondary">
              {c.backToStock}
            </ProButton>
            {canWrite && (
              <button
                type="button"
                onClick={() => setCreating((v) => !v)}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white transition hover:bg-teal-800"
              >
                + {c.newSession}
              </button>
            )}
          </div>
        }
      />

      <WriteDisabledHint />

      {/* Create New Stocktake Form */}
      {creating && (
        <section className="rounded-2xl border border-teal-200 bg-teal-50/40 p-4 shadow-sm">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-xs font-bold text-slate-700">
              {c.sessionTitle}
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. End-of-Month Count"
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold outline-none focus:border-teal-500"
              />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              {c.location}
              <input
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold outline-none focus:border-teal-500"
              />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              {c.scope}
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as StocktakeScope)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold outline-none focus:border-teal-500"
              >
                <option value="all">{c.scopeAll} ({activeProducts.length})</option>
                <option value="category">{c.scopeCategory}</option>
              </select>
            </label>
            {scope === "category" && (
              <label className="block text-xs font-bold text-slate-700">
                {c.category}
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold outline-none focus:border-teal-500"
                >
                  <option value="">Select category…</option>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCreateSession}
              className="h-9 rounded-lg bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800"
            >
              {c.startCount}
            </button>
          </div>
        </section>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Left: Stocktake Sessions History */}
        <aside className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
          <h2 className="mb-2 px-1 text-xs font-extrabold uppercase tracking-wider text-slate-500">
            {c.history} ({sessions.length})
          </h2>
          {sessions.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-slate-500">{c.noSessions}</p>
          ) : (
            <div className="space-y-1.5">
              {sessions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveId(s.id)}
                  className={`w-full rounded-xl border p-2.5 text-left transition ${
                    activeId === s.id
                      ? "border-teal-600 bg-teal-50/70"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-mono text-[11px] font-extrabold text-slate-900">
                      {s.sessionNo}
                    </span>
                    <ProBadge
                      tone={
                        s.status === "approved"
                          ? "emerald"
                          : s.status === "recount_requested"
                            ? "amber"
                            : "slate"
                      }
                    >
                      {s.status.replace("_", " ")}
                    </ProBadge>
                  </div>
                  <p className="mt-1 truncate text-xs font-bold text-slate-800">{s.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {s.locationName} · {s.lines.length} items
                  </p>
                </button>
              ))}
            </div>
          )}
        </aside>

        {/* Right: Active Count Sheet */}
        {activeSession && summary ? (
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            {/* Summary KPI Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-extrabold text-slate-950">{activeSession.title}</h2>
                  <span className="font-mono text-xs font-bold text-teal-700">{activeSession.sessionNo}</span>
                  <ProBadge tone={activeSession.status === "approved" ? "emerald" : activeSession.status === "recount_requested" ? "amber" : "slate"}>
                    {activeSession.status.replace("_", " ")}
                  </ProBadge>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {activeSession.locationName} · Counted {summary.countedLines}/{summary.totalLines} · {c.missing}: {summary.totalMissingQty} · {c.excess}: +{summary.totalExcessQty} · {c.damaged}: {summary.totalDamagedQty}
                  {canSeeFinancials && (
                    <span className="ml-2 font-mono font-bold text-slate-800">
                      · {c.value}: {formatLkrFixed(summary.totalVarianceCostValue)}
                    </span>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  {c.exportCsv}
                </button>
                {editable && (
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveSession((s) => ({
                        ...s,
                        status: "recount_requested",
                      }))
                    }
                    className="h-9 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-900 hover:bg-amber-100"
                  >
                    {c.requestRecount}
                  </button>
                )}
                {editable && (
                  <button
                    type="button"
                    disabled={!canApprove || approving}
                    title={!canApprove ? c.ownerOnlyApprove : undefined}
                    onClick={() => void handleApproveAndAdjust()}
                    className="h-9 rounded-lg bg-teal-700 px-3.5 text-xs font-extrabold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                  >
                    {approving ? c.approving : c.approveAdjust}
                  </button>
                )}
              </div>
            </div>

            {summary.movedDuringCountLines > 0 && editable && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-950">
                {summary.movedDuringCountLines} item(s) had live sales or stock movements since this count started. Delta adjustments preserve concurrent sales; use &ldquo;{c.refreshBaseline}&rdquo; on any line if you recount it now.
              </div>
            )}

            {/* Scan / Filter Bar */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="stocktake-scan-input"
                type="search"
                value={lineSearch}
                onChange={(e) => setLineSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && lineSearch.trim()) {
                    e.preventDefault();
                    handleBarcodeScan(lineSearch.trim());
                  }
                }}
                placeholder={c.scanPlaceholder}
                className="h-10 min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              />
              {editable && (
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="h-10 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  {c.cameraScan}
                </button>
              )}
            </div>

            {/* Count Table */}
            <div className="max-h-[58vh] overflow-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Product</th>
                    <th className="px-2 py-2 text-right">{c.expected}</th>
                    <th className="px-2 py-2 text-right">{c.counted}</th>
                    <th className="px-2 py-2 text-right">{c.damaged}</th>
                    <th className="px-2 py-2 text-right">{c.variance}</th>
                    {canSeeFinancials && <th className="px-2 py-2 text-right">{c.value}</th>}
                    {editable && <th className="px-2 py-2 text-right">{c.recount}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleLines.map((line) => {
                    const m = computeStocktakeLineMetrics(line, liveStockByProductId[line.productId]);
                    const highlighted = highlightedProductId === line.productId;
                    return (
                      <tr
                        key={line.productId}
                        className={highlighted ? "bg-teal-50/70" : line.recountRequested ? "bg-amber-50/50" : "hover:bg-slate-50/60"}
                      >
                        <td className="px-3 py-2">
                          <p className="font-bold text-slate-900">{line.productName}</p>
                          <p className="font-mono text-[10px] text-slate-500">
                            {line.barcode || line.sku || line.unit}
                            {m.movedDuringCount && (
                              <span className="ml-1.5 rounded bg-amber-100 px-1 py-0.5 font-sans font-bold text-amber-900">
                                {c.movedNote}: {m.movementDuringCount > 0 ? `+${m.movementDuringCount}` : m.movementDuringCount}
                              </span>
                            )}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right font-mono font-bold text-slate-700">
                          {m.baselineQty} <span className="text-[10px] font-normal text-slate-400">{line.unit}</span>
                        </td>
                        <td className="px-2 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            disabled={!editable}
                            aria-label={`${c.counted} ${line.productName}`}
                            value={line.countedQty ?? ""}
                            placeholder="—"
                            onChange={(e) => {
                              const raw = e.target.value;
                              const nextVal = raw === "" ? null : Math.max(0, Number(raw));
                              updateActiveSession((s) => ({
                                ...s,
                                lines: s.lines.map((row) =>
                                  row.productId === line.productId
                                    ? { ...row, countedQty: nextVal, recountRequested: false, countedAt: new Date().toISOString() }
                                    : row,
                                ),
                              }));
                            }}
                            className="h-8 w-20 rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-xs font-bold text-slate-900 outline-none focus:border-teal-500 disabled:bg-slate-50"
                          />
                        </td>
                        <td className="px-2 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            disabled={!editable}
                            aria-label={`${c.damaged} ${line.productName}`}
                            value={line.damagedQty || ""}
                            placeholder="0"
                            onChange={(e) => {
                              const nextDamaged = Math.max(0, Number(e.target.value) || 0);
                              updateActiveSession((s) => ({
                                ...s,
                                lines: s.lines.map((row) =>
                                  row.productId === line.productId ? { ...row, damagedQty: nextDamaged } : row,
                                ),
                              }));
                            }}
                            className="h-8 w-16 rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-xs font-bold text-slate-900 outline-none focus:border-teal-500 disabled:bg-slate-50"
                          />
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right font-mono font-bold">
                          {!m.counted ? (
                            <span className="text-slate-400">{c.uncounted}</span>
                          ) : m.varianceQty === 0 && m.damagedQty === 0 ? (
                            <span className="text-emerald-700">0</span>
                          ) : (
                            <span className={m.varianceQty < 0 || m.damagedQty > 0 ? "text-rose-700" : "text-teal-700"}>
                              {m.varianceQty > 0 ? `+${m.varianceQty}` : m.varianceQty}
                            </span>
                          )}
                        </td>
                        {canSeeFinancials && (
                          <td className="whitespace-nowrap px-2 py-2 text-right font-mono font-semibold text-slate-800">
                            {m.counted ? formatLkrFixed(m.varianceCostValue) : "—"}
                          </td>
                        )}
                        {editable && (
                          <td className="whitespace-nowrap px-2 py-2 text-right">
                            <div className="flex justify-end gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  updateActiveSession((s) => ({
                                    ...s,
                                    lines: s.lines.map((row) =>
                                      row.productId === line.productId
                                        ? { ...row, recountRequested: !row.recountRequested }
                                        : row,
                                    ),
                                  }))
                                }
                                className={`rounded-md border px-2 py-1 text-[10px] font-bold ${
                                  line.recountRequested
                                    ? "border-amber-500 bg-amber-100 text-amber-950"
                                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                }`}
                              >
                                {c.recount}
                              </button>
                              {m.movedDuringCount && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateActiveSession((s) => ({
                                      ...s,
                                      lines: s.lines.map((row) =>
                                        row.productId === line.productId
                                          ? { ...row, baselineQty: m.liveQty, countedQty: null }
                                          : row,
                                      ),
                                    }))
                                  }
                                  className="rounded-md border border-teal-200 bg-teal-50 px-2 py-1 text-[10px] font-bold text-teal-800 hover:bg-teal-100"
                                >
                                  ↻
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <p className="text-sm font-bold text-slate-700">{c.noSessions}</p>
          </section>
        )}
      </div>

      {scannerOpen && (
        <BarcodeCameraScanner
          locale={locale}
          allowContinuous
          onDetected={(code) => handleBarcodeScan(code)}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
}
