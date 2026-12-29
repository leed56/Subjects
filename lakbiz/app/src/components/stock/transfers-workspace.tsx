"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ProBadge, ProButton, ProPageHeader } from "@/components/ui/pro-shell";
import { useToast } from "@/components/ui/toast";
import { WriteDisabledHint } from "@/components/write-disabled-hint";
import { newId } from "@/lib/format";
import { useLocale } from "@/lib/i18n/locale-provider";
import {
  availableLocationQty,
  isCustodyBalanced,
  nextTransferActions,
  validateTransferDraft,
  type InventoryLocation,
  type InventoryLocationBalance,
  type InventoryLocationKind,
  type InventoryReconciliationRow,
  type InventoryTransfer,
  type TransferDraftLineInput,
} from "@/lib/inventory-transfers";
import {
  advanceInventoryTransferRpc,
  createInventoryLocation,
  createInventoryTransferDraftRpc,
  fetchInventoryLocationBalances,
  fetchInventoryLocationReconciliation,
  fetchInventoryLocations,
  fetchInventoryTransfers,
} from "@/lib/supabase/inventory-transfers-client";
import { useAppStore } from "@/lib/store/use-app-store";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useWriteAccess } from "@/lib/subscription/use-can-write";

type Tab = "transfers" | "locations" | "reconciliation";

function copyFor(locale: string) {
  if (locale === "si") {
    return {
      eyebrow: "බහු-ශාඛා සහ ගබඩා පාලනය",
      title: "ගබඩා සහ තොග මාරු කිරීම්",
      description: "ශාඛා සහ ගබඩා කළමනාකරණය කරන්න, ආරක්ෂිත තොග මාරු කිරීම් (Draft → Dispatch → In Transit → Receive) සිදු කරන්න.",
      backToStock: "තොග වෙත",
      tabTransfers: "තොග මාරු කිරීම්",
      tabLocations: "ශාඛා සහ ගබඩා",
      tabRecon: "භාරකාරත්ව සැසඳුම",
      newTransfer: "නව මාරු කිරීම",
      newLocation: "නව ශාඛාව / ගබඩාව",
      fromLocation: "මූලාශ්‍ර ස්ථානය",
      toLocation: "ගමනාන්ත ස්ථානය",
      note: "සටහන",
      createDraft: "කෙටුම්පත සාදන්න",
      dispatch: "යවන්න (Dispatch)",
      inTransit: "මගදී (In Transit)",
      receive: "ලබාගන්න (Receive)",
      cancel: "අවලංගු",
      refresh: "යාවත්කාලීන",
      noAuth: "බහු-ගබඩා සහ තොග මාරු කිරීම් සජීවී පුරනය වූ සාප්පු ගිණුම් සඳහා පමණි.",
    };
  }
  if (locale === "ta") {
    return {
      eyebrow: "பல்-கிளை & கிடங்கு கட்டுப்பாடு",
      title: "கிடங்குகள் & சரக்கு மாற்றங்கள்",
      description: "கிளைகள் மற்றும் கிடங்குகளை நிர்வகிக்கவும், பாதுகாப்பான சரக்கு மாற்றங்களை (Draft → Dispatch → In Transit → Receive) செயல்படுத்தவும்.",
      backToStock: "சரக்கு பக்கம்",
      tabTransfers: "சரக்கு மாற்றங்கள்",
      tabLocations: "கிளைகள் & கிடங்குகள்",
      tabRecon: "இருப்பு ஒப்பீடு",
      newTransfer: "புதிய மாற்றம்",
      newLocation: "புதிய கிளை / கிடங்கு",
      fromLocation: "அனுப்பும் இடம்",
      toLocation: "பெறும் இடம்",
      note: "குறிப்பு",
      createDraft: "வரைவு உருவாக்கு",
      dispatch: "அனுப்பு (Dispatch)",
      inTransit: "வழியில் (In Transit)",
      receive: "பெறு (Receive)",
      cancel: "ரத்து",
      refresh: "புதுப்பி",
      noAuth: "பல்-கிடங்கு மற்றும் சரக்கு மாற்றங்கள் உள்நுழைந்த கடை கணக்குகளில் மட்டுமே கிடைக்கும்.",
    };
  }
  return {
    eyebrow: "Multi-branch & warehouse inventory",
    title: "Warehouses & Stock Transfers",
    description: "Manage branches and warehouses, track stock by location, and run audited Draft → Dispatch → In Transit → Receive transfers.",
    backToStock: "Back to Stock",
    tabTransfers: "Stock transfers",
    tabLocations: "Branches & warehouses",
    tabRecon: "Custody reconciliation",
    newTransfer: "New transfer",
    newLocation: "Add branch / warehouse",
    fromLocation: "From location",
    toLocation: "To location",
    note: "Transfer note",
    createDraft: "Create transfer draft",
    dispatch: "Dispatch",
    inTransit: "Mark in transit",
    receive: "Receive stock",
    cancel: "Cancel draft",
    refresh: "Refresh",
    noAuth: "Multi-warehouse transfers require a signed-in shop organization.",
  };
}

export function TransfersWorkspace() {
  const { data } = useAppStore();
  const { org, orgRole } = useSubscription();
  const { canWrite } = useWriteAccess();
  const { locale } = useLocale();
  const { toast } = useToast();
  const c = copyFor(locale);
  const canOperate = canWrite && ["owner", "manager", "data_entry"].includes(orgRole);

  const [tab, setTab] = useState<Tab>("transfers");
  const [loading, setLoading] = useState(false);
  const [locations, setLocations] = useState<InventoryLocation[]>([]);
  const [balances, setBalances] = useState<InventoryLocationBalance[]>([]);
  const [transfers, setTransfers] = useState<InventoryTransfer[]>([]);
  const [reconRows, setReconRows] = useState<InventoryReconciliationRow[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // New location form
  const [addingLocation, setAddingLocation] = useState(false);
  const [locCode, setLocCode] = useState("");
  const [locName, setLocName] = useState("");
  const [locKind, setLocKind] = useState<InventoryLocationKind>("branch");
  const [locAddress, setLocAddress] = useState("");
  const [savingLocation, setSavingLocation] = useState(false);

  // New transfer draft form
  const [creatingTransfer, setCreatingTransfer] = useState(false);
  const [fromLocationId, setFromLocationId] = useState("");
  const [toLocationId, setToLocationId] = useState("");
  const [transferNote, setTransferNote] = useState("");
  const [draftLines, setDraftLines] = useState<TransferDraftLineInput[]>([{ productId: "", qty: 1 }]);
  const [submittingTransfer, setSubmittingTransfer] = useState(false);
  const [busyTransferId, setBusyTransferId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!org.id || !org.isAuthenticated) return;
    setLoading(true);
    setLoadError(null);
    const [locRes, balRes, trfRes, recRes] = await Promise.all([
      fetchInventoryLocations(org.id),
      fetchInventoryLocationBalances(org.id),
      fetchInventoryTransfers(org.id),
      fetchInventoryLocationReconciliation(org.id),
    ]);
    setLoading(false);
    const err = locRes.error || balRes.error || trfRes.error;
    if (err) setLoadError(err);
    setLocations(locRes.data);
    setBalances(balRes.data);
    setTransfers(trfRes.data);
    if (!recRes.error) setReconRows(recRes.data.filter((r) => r.identityKind === "product_total"));
  }, [org.id, org.isAuthenticated]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const productById = useMemo(
    () => new Map((data?.products ?? []).map((p) => [p.id, p])),
    [data?.products],
  );
  const locationById = useMemo(
    () => new Map(locations.map((l) => [l.id, l])),
    [locations],
  );

  const availableAtSource = useMemo(() => {
    const map: Record<string, number> = {};
    if (!fromLocationId) return map;
    for (const b of balances) {
      if (b.locationId === fromLocationId) {
        map[b.productId] = (map[b.productId] ?? 0) + availableLocationQty(b);
      }
    }
    return map;
  }, [balances, fromLocationId]);

  const handleAddLocation = async () => {
    if (!org.id || !canOperate || savingLocation) return;
    if (!locCode.trim() || !locName.trim()) {
      toast({ tone: "error", title: "Enter both a location code and name." });
      return;
    }
    setSavingLocation(true);
    const res = await createInventoryLocation(org.id, {
      code: locCode,
      name: locName,
      kind: locKind,
      address: locAddress,
    });
    setSavingLocation(false);
    if (!res.ok) {
      toast({ tone: "error", title: res.error ?? "Failed to create location." });
      return;
    }
    toast({ tone: "success", title: `Created ${locName.trim()}` });
    setAddingLocation(false);
    setLocCode("");
    setLocName("");
    setLocAddress("");
    void loadAll();
  };

  const handleCreateTransfer = async () => {
    if (!org.id || !canOperate || submittingTransfer) return;
    const cleaned = draftLines.filter((l) => l.productId);
    const err = validateTransferDraft({
      fromLocationId,
      toLocationId,
      lines: cleaned,
      availableByProductId: Object.keys(availableAtSource).length > 0 ? availableAtSource : undefined,
    });
    if (err) {
      toast({ tone: "error", title: err });
      return;
    }
    setSubmittingTransfer(true);
    const res = await createInventoryTransferDraftRpc(org.id, {
      transferId: newId(),
      fromLocationId,
      toLocationId,
      lines: cleaned,
      note: transferNote,
    });
    setSubmittingTransfer(false);
    if (!res.ok) {
      toast({ tone: "error", title: res.error ?? "Could not create transfer draft." });
      return;
    }
    toast({ tone: "success", title: "Transfer draft created." });
    setCreatingTransfer(false);
    setTransferNote("");
    setDraftLines([{ productId: "", qty: 1 }]);
    void loadAll();
  };

  const handleAdvance = async (
    transferId: string,
    action: "dispatch" | "in_transit" | "receive" | "cancel",
  ) => {
    if (!canOperate || busyTransferId) return;
    setBusyTransferId(transferId);
    const res = await advanceInventoryTransferRpc(transferId, action);
    setBusyTransferId(null);
    if (!res.ok) {
      toast({ tone: "error", title: res.error ?? "Transfer action failed." });
      return;
    }
    toast({ tone: "success", title: `Transfer updated (${action.replace("_", " ")}).` });
    void loadAll();
  };

  const unbalancedCount = reconRows.filter((r) => !isCustodyBalanced(r)).length;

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
            {org.isAuthenticated && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadAll()}
                className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                {c.refresh}
              </button>
            )}
            {canOperate && org.isAuthenticated && (
              <button
                type="button"
                onClick={() => {
                  setTab("transfers");
                  setCreatingTransfer((v) => !v);
                }}
                className="h-10 rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white hover:bg-teal-800"
              >
                + {c.newTransfer}
              </button>
            )}
          </div>
        }
      />

      <WriteDisabledHint />

      {!org.isAuthenticated ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm font-semibold text-slate-600">
          {c.noAuth}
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
                ["transfers", `${c.tabTransfers} (${transfers.length})`],
                ["locations", `${c.tabLocations} (${locations.length})`],
                ["reconciliation", `${c.tabRecon}${unbalancedCount > 0 ? ` · ${unbalancedCount} !` : ""}`],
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

          {/* New Transfer Draft Panel */}
          {creatingTransfer && tab === "transfers" && (
            <section className="space-y-3 rounded-2xl border border-teal-200 bg-teal-50/40 p-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-xs font-bold text-slate-700">
                  {c.fromLocation}
                  <select
                    value={fromLocationId}
                    onChange={(e) => setFromLocationId(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
                  >
                    <option value="">Select source…</option>
                    {locations.filter((l) => l.active).map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.code})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-bold text-slate-700">
                  {c.toLocation}
                  <select
                    value={toLocationId}
                    onChange={(e) => setToLocationId(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
                  >
                    <option value="">Select destination…</option>
                    {locations.filter((l) => l.active && l.id !== fromLocationId).map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.code})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-bold text-slate-700">
                  {c.note}
                  <input
                    value={transferNote}
                    onChange={(e) => setTransferNote(e.target.value)}
                    placeholder="Optional dispatch note"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
                  />
                </label>
              </div>

              <div className="space-y-2">
                {draftLines.map((line, idx) => (
                  <div key={idx} className="flex flex-wrap items-center gap-2">
                    <select
                      value={line.productId}
                      onChange={(e) =>
                        setDraftLines((cur) =>
                          cur.map((row, i) => (i === idx ? { ...row, productId: e.target.value } : row)),
                        )
                      }
                      className="h-9 min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
                    >
                      <option value="">Select product…</option>
                      {(data?.products ?? []).filter((p) => p.active).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} {fromLocationId && p.id in availableAtSource ? `(Avail: ${availableAtSource[p.id]})` : `(Stock: ${p.stockQty})`}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={0.001}
                      step="any"
                      value={line.qty}
                      onChange={(e) =>
                        setDraftLines((cur) =>
                          cur.map((row, i) => (i === idx ? { ...row, qty: Number(e.target.value) } : row)),
                        )
                      }
                      className="h-9 w-24 rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-xs font-bold"
                    />
                    {draftLines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setDraftLines((cur) => cur.filter((_, i) => i !== idx))}
                        className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-500 hover:text-rose-600"
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setDraftLines((cur) => [...cur, { productId: "", qty: 1 }])}
                  className="text-xs font-bold text-teal-700 hover:underline"
                >
                  + Add another item
                </button>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreatingTransfer(false)}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600"
                >
                  {c.cancel}
                </button>
                <button
                  type="button"
                  disabled={submittingTransfer}
                  onClick={() => void handleCreateTransfer()}
                  className="h-9 rounded-lg bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {c.createDraft}
                </button>
              </div>
            </section>
          )}

          {/* TAB 1: Transfers */}
          {tab === "transfers" && (
            <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
              {transfers.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-slate-500">
                  No stock transfers recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {transfers.map((trf) => {
                    const fromLoc = locationById.get(trf.fromLocationId);
                    const toLoc = locationById.get(trf.toLocationId);
                    const actions = canOperate ? nextTransferActions(trf.status) : [];
                    return (
                      <div key={trf.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-extrabold text-slate-950">
                              {trf.transferNo}
                            </span>
                            <ProBadge
                              tone={
                                trf.status === "received"
                                  ? "emerald"
                                  : trf.status === "cancelled"
                                    ? "slate"
                                    : "amber"
                              }
                            >
                              {trf.status.replace("_", " ")}
                            </ProBadge>
                            <span className="text-xs font-bold text-slate-700">
                              {fromLoc?.name ?? trf.fromLocationId.slice(0, 8)} → {toLoc?.name ?? trf.toLocationId.slice(0, 8)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">
                            {trf.lines
                              .map((l) => `${productById.get(l.productId)?.name ?? l.productId} × ${l.qty}`)
                              .join(" · ")}
                          </p>
                          {trf.note && <p className="mt-0.5 text-[11px] text-slate-500">{trf.note}</p>}
                        </div>
                        {actions.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {actions.map((action) => (
                              <button
                                key={action}
                                type="button"
                                disabled={busyTransferId === trf.id}
                                onClick={() => void handleAdvance(trf.id, action)}
                                className={`h-8 rounded-lg px-3 text-xs font-bold transition disabled:opacity-50 ${
                                  action === "cancel"
                                    ? "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                                    : "bg-teal-700 text-white hover:bg-teal-800"
                                }`}
                              >
                                {action === "dispatch"
                                  ? c.dispatch
                                  : action === "in_transit"
                                    ? c.inTransit
                                    : action === "receive"
                                      ? c.receive
                                      : c.cancel}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* TAB 2: Locations & Balances */}
          {tab === "locations" && (
            <section className="space-y-3">
              <div className="flex justify-end">
                {canOperate && (
                  <button
                    type="button"
                    onClick={() => setAddingLocation((v) => !v)}
                    className="h-9 rounded-lg border border-teal-300 bg-teal-50 px-3 text-xs font-bold text-teal-800 hover:bg-teal-100"
                  >
                    + {c.newLocation}
                  </button>
                )}
              </div>

              {addingLocation && (
                <div className="grid gap-2.5 rounded-2xl border border-teal-200 bg-teal-50/40 p-4 sm:grid-cols-4">
                  <input
                    value={locCode}
                    onChange={(e) => setLocCode(e.target.value)}
                    placeholder="Code (e.g. BR-02)"
                    className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
                  />
                  <input
                    value={locName}
                    onChange={(e) => setLocName(e.target.value)}
                    placeholder="Branch / Warehouse name"
                    className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
                  />
                  <select
                    value={locKind}
                    onChange={(e) => setLocKind(e.target.value as InventoryLocationKind)}
                    className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
                  >
                    <option value="branch">Branch</option>
                    <option value="warehouse">Warehouse</option>
                    <option value="store">Store</option>
                  </select>
                  <div className="flex gap-2">
                    <input
                      value={locAddress}
                      onChange={(e) => setLocAddress(e.target.value)}
                      placeholder="Address (optional)"
                      className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
                    />
                    <button
                      type="button"
                      disabled={savingLocation}
                      onClick={() => void handleAddLocation()}
                      className="h-9 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}

              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {locations.map((loc) => {
                  const locBalances = balances.filter((b) => b.locationId === loc.id && b.qtyOnHand > 0);
                  const totalUnits = locBalances.reduce((s, b) => s + b.qtyOnHand, 0);
                  return (
                    <article key={loc.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-teal-700">{loc.code}</span>
                        <div className="flex gap-1">
                          <ProBadge tone="slate">{loc.kind}</ProBadge>
                          {loc.isDefault && <ProBadge tone="emerald">Default</ProBadge>}
                        </div>
                      </div>
                      <h3 className="mt-1.5 text-sm font-extrabold text-slate-950">{loc.name}</h3>
                      {loc.address && <p className="mt-0.5 text-xs text-slate-500">{loc.address}</p>}
                      <p className="mt-3 border-t border-slate-100 pt-2 font-mono text-xs font-bold text-slate-700">
                        {locBalances.length} SKUs · {Math.round(totalUnits * 1000) / 1000} units on hand
                      </p>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* TAB 3: Custody Reconciliation */}
          {tab === "reconciliation" && (
            <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Product</th>
                    <th className="px-3 py-2.5 text-right">Total Stock</th>
                    <th className="px-3 py-2.5 text-right">Located</th>
                    <th className="px-3 py-2.5 text-right">In Transit</th>
                    <th className="px-3 py-2.5 text-right">Difference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reconRows.slice(0, 100).map((row) => {
                    const balanced = isCustodyBalanced(row);
                    return (
                      <tr key={row.productId} className={balanced ? "" : "bg-amber-50/60"}>
                        <td className="px-3 py-2 font-bold text-slate-900">
                          {productById.get(row.productId)?.name ?? row.productId}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{row.sourceQty}</td>
                        <td className="px-3 py-2 text-right font-mono">{row.locatedQty}</td>
                        <td className="px-3 py-2 text-right font-mono">{row.transitQty}</td>
                        <td className={`px-3 py-2 text-right font-mono font-bold ${balanced ? "text-emerald-700" : "text-rose-700"}`}>
                          {row.difference}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}
    </div>
  );
}
