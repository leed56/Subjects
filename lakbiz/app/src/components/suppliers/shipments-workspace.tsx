"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ProBadge, ProButton, ProPageHeader } from "@/components/ui/pro-shell";
import { useToast } from "@/components/ui/toast";
import { WriteDisabledHint } from "@/components/write-disabled-hint";
import { formatLkrFixed, fromMinorUnits, newId } from "@/lib/format";
import { useLocale } from "@/lib/i18n/locale-provider";
import {
  fetchPurchaseShipments,
  runPurchaseShipmentCommandRpc,
  type PurchaseShipmentLineRow,
  type PurchaseShipmentSummary,
} from "@/lib/supabase/purchase-shipments-client";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useWriteAccess } from "@/lib/subscription/use-can-write";

function copyFor(locale: string) {
  if (locale === "si") {
    return {
      eyebrow: "ආනයන සහ නැව්ගත කිරීම් කළමනාකරණය",
      title: "මිලදී ගැනීම් නැව්ගත කිරීම්",
      description: "විදේශීය මුදල් මිලදී ගැනීම්, විනිමය අනුපාත, ගැලවුම්/රේගු වියදම් බෙදාහැරීම (Landed Cost) සහ භාණ්ඩ ලැබීම්.",
      backToSuppliers: "සැපයුම්කරුවන් වෙත",
      refresh: "යාවත්කාලීන",
      ownerOnly: "ආනයන නැව්ගත කිරීම් සජීවී පුරනය වූ හිමිකරු/කළමනාකරු ගිණුම් සඳහා පමණි.",
      empty: "තවම මිලදී ගැනීම් නැව්ගත කිරීම් නැත.",
    };
  }
  if (locale === "ta") {
    return {
      eyebrow: "இறக்குமதி & கப்பல் சரக்கு மேலாண்மை",
      title: "கொள்முதல் சரக்குகள் (Shipments)",
      description: "வெளிநாட்டு நாணய கொள்முதல், நாணய மாற்று விகிதம், சரக்கு/சுங்கச் செலவுப் பகிர்வு (Landed Cost) மற்றும் சரக்குப் பெறுதல்.",
      backToSuppliers: "விநியோகஸ்தர்கள்",
      refresh: "புதுப்பி",
      ownerOnly: "இறக்குமதி சரக்குகள் உள்நுழைந்த உரிமையாளர்/மேலாளர் கணக்குகளுக்கு மட்டுமே.",
      empty: "இன்னும் கொள்முதல் சரக்குகள் இல்லை.",
    };
  }
  return {
    eyebrow: "Import & landed-cost procurement",
    title: "Purchase Shipments & Landed Costs",
    description: "Track foreign-currency purchase shipments, FX rates, freight/duty/insurance landed-cost allocation, and partial receiving.",
    backToSuppliers: "Back to Suppliers",
    refresh: "Refresh",
    ownerOnly: "Purchase shipments require an authenticated owner or manager session.",
    empty: "No purchase shipments recorded yet.",
  };
}

export function ShipmentsWorkspace() {
  const { org, orgRole, canSeeFinancials } = useSubscription();
  const { canWrite } = useWriteAccess();
  const { locale } = useLocale();
  const { toast } = useToast();
  const c = copyFor(locale);
  const authorized = org.isAuthenticated && canSeeFinancials && (orgRole === "owner" || orgRole === "manager");

  const [loading, setLoading] = useState(false);
  const [shipments, setShipments] = useState<PurchaseShipmentSummary[]>([]);
  const [lines, setLines] = useState<PurchaseShipmentLineRow[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!org.id || !authorized) return;
    setLoading(true);
    setLoadError(null);
    const res = await fetchPurchaseShipments(org.id);
    setLoading(false);
    if (res.error) setLoadError(res.error);
    setShipments(res.data);
    setLines(res.lines);
  }, [org.id, authorized]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const linesByShipment = useMemo(() => {
    const map = new Map<string, PurchaseShipmentLineRow[]>();
    for (const l of lines) {
      map.set(l.shipmentId, [...(map.get(l.shipmentId) ?? []), l]);
    }
    return map;
  }, [lines]);

  const runStageAction = async (
    shipment: PurchaseShipmentSummary,
    action: "dispatch" | "land" | "receive" | "cancel",
  ) => {
    if (!org.id || !canWrite || busyId) return;
    let payload: Record<string, unknown> = {};
    if (action === "cancel") {
      const reason = window.prompt("Enter cancellation reason (min 5 characters):");
      if (!reason || reason.trim().length < 5) return;
      payload = { reason: reason.trim() };
    } else if (action === "receive") {
      const shipLines = linesByShipment.get(shipment.id) ?? [];
      const remaining = shipLines
        .map((l) => ({ line_id: l.lineId, qty: Math.round((l.qty - l.receivedQty) * 1000) / 1000 }))
        .filter((l) => l.qty > 0);
      if (remaining.length === 0) return;
      if (!window.confirm(`Receive remaining quantities on ${remaining.length} line(s) for shipment ${shipment.reference}?`)) return;
      payload = { lines: remaining };
    }

    setBusyId(shipment.id);
    const res = await runPurchaseShipmentCommandRpc(org.id, {
      commandId: newId(),
      shipmentId: shipment.id,
      expectedVersion: shipment.version,
      action,
      payload,
    });
    setBusyId(null);
    if (!res.ok) {
      toast({ tone: "error", title: res.error ?? "Shipment command failed." });
      return;
    }
    toast({ tone: "success", title: `Shipment ${shipment.reference}: ${action} completed.` });
    void loadAll();
  };

  return (
    <div className="space-y-4">
      <ProPageHeader
        eyebrow={c.eyebrow}
        title={c.title}
        description={c.description}
        actions={
          <div className="flex flex-wrap gap-2">
            <ProButton href="/suppliers" variant="secondary">
              {c.backToSuppliers}
            </ProButton>
            {authorized && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadAll()}
                className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                {c.refresh}
              </button>
            )}
          </div>
        }
      />

      <WriteDisabledHint />

      {!authorized ? (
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

          {shipments.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              {c.empty}
            </div>
          ) : (
            <div className="space-y-3">
              {shipments.map((s) => {
                const shipLines = linesByShipment.get(s.id) ?? [];
                const totalGoodsMinor = shipLines.reduce((sum, l) => sum + l.goodsMinor, 0);
                const totalLandedMinor = totalGoodsMinor + s.chargesMinor;
                return (
                  <article key={s.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-mono text-sm font-extrabold text-slate-950">{s.reference}</h2>
                          <ProBadge
                            tone={
                              s.status === "received"
                                ? "emerald"
                                : s.status === "cancelled" || s.status === "closed_short"
                                  ? "slate"
                                  : "amber"
                            }
                          >
                            {s.status.replace("_", " ")}
                          </ProBadge>
                          <span className="font-mono text-xs font-semibold text-slate-600">
                            {s.currency} @ {s.exchangeRate} · Basis: {s.allocationBasis}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          Goods: <strong className="font-mono">{formatLkrFixed(fromMinorUnits(totalGoodsMinor))}</strong>
                          {" · "}Landed charges: <strong className="font-mono">{formatLkrFixed(fromMinorUnits(s.chargesMinor))}</strong>
                          {" · "}Total landed: <strong className="font-mono text-slate-950">{formatLkrFixed(fromMinorUnits(totalLandedMinor))}</strong>
                        </p>
                      </div>
                      {canWrite && (
                        <div className="flex flex-wrap gap-1.5">
                          {s.status === "draft" && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === s.id}
                                onClick={() => void runStageAction(s, "dispatch")}
                                className="h-8 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                              >
                                Dispatch
                              </button>
                              <button
                                type="button"
                                disabled={busyId === s.id}
                                onClick={() => void runStageAction(s, "cancel")}
                                className="h-8 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                          {s.status === "in_transit" && (
                            <button
                              type="button"
                              disabled={busyId === s.id}
                              onClick={() => void runStageAction(s, "land")}
                              className="h-8 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                            >
                              Mark landed
                            </button>
                          )}
                          {s.status === "landed" && (
                            <button
                              type="button"
                              disabled={busyId === s.id}
                              onClick={() => void runStageAction(s, "receive")}
                              className="h-8 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                            >
                              Receive remaining
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {shipLines.length > 0 && (
                      <div className="mt-2.5 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="text-[10px] font-bold uppercase text-slate-500">
                            <tr>
                              <th className="py-1.5 pr-3">Product</th>
                              <th className="py-1.5 pr-3 text-right">Qty / Rcvd</th>
                              <th className="py-1.5 pr-3 text-right">Goods (LKR)</th>
                              <th className="py-1.5 pr-3 text-right">Allocated Charges</th>
                              <th className="py-1.5 text-right">Landed / Unit</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {shipLines.map((l) => {
                              const landedMinor = l.goodsMinor + l.allocatedMinor;
                              const unitLanded = l.qty > 0 ? fromMinorUnits(landedMinor) / l.qty : 0;
                              return (
                                <tr key={l.lineId}>
                                  <td className="py-1.5 pr-3 font-bold text-slate-900">{l.productName}</td>
                                  <td className="py-1.5 pr-3 text-right font-mono">{l.receivedQty} / {l.qty}</td>
                                  <td className="py-1.5 pr-3 text-right font-mono">{formatLkrFixed(fromMinorUnits(l.goodsMinor))}</td>
                                  <td className="py-1.5 pr-3 text-right font-mono">{formatLkrFixed(fromMinorUnits(l.allocatedMinor))}</td>
                                  <td className="py-1.5 text-right font-mono font-bold text-teal-800">{formatLkrFixed(unitLanded)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
