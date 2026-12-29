"use client";

import { useMemo, useState } from "react";
import { useAppStore } from "@/lib/store/use-app-store";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { formatLkrFixed } from "@/lib/format";
import {
  calculateBomUnitCost,
  computeMaterialRequirements,
  computeProductionCostAndYield,
  type BillOfMaterials,
  type BomComponentLine,
  type ProductionOrder,
} from "@/lib/manufacturing";

const LABELS = {
  en: {
    title: "Manufacturing & Production",
    subtitle: "Versioned Bills of Materials (BOM), MRP shortage checks, WIP production orders, yield & costing.",
    boms: "Bills of Materials (BOM)",
    orders: "Production Orders (WIP)",
  },
  si: {
    title: "නිෂ්පාදන කළමනාකරණය",
    subtitle: "අමුද්‍රව්‍ය ලැයිස්තු (BOM), තොග හිඟ පරීක්ෂාව, නිෂ්පාදන ඇණවුම් සහ පිරිවැය.",
    boms: "අමුද්‍රව්‍ය ලැයිස්තු (BOM)",
    orders: "නිෂ්පාදන ඇණවුම් (WIP)",
  },
  ta: {
    title: "உற்பத்தி & தயாரிப்பு",
    subtitle: "மூலப்பொருள் பட்டியல் (BOM), பற்றாக்குறை சரிபார்ப்பு, உற்பத்தி ஆர்டர்கள் & செலவு.",
    boms: "மூலப்பொருள் பட்டியல் (BOM)",
    orders: "உற்பத்தி ஆர்டர்கள் (WIP)",
  },
} as const;

function nextId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function loadJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson<T>(key: string, val: T) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore
  }
}

export function ManufacturingWorkspace() {
  const { data, stockInToCloud, stockOutToCloud } = useAppStore();
  const products = useMemo(() => data?.products ?? [], [data?.products]);
  const { locale } = useLocale();
  const { org } = useSubscription();
  const lang: keyof typeof LABELS = locale === "si" || locale === "ta" ? locale : "en";
  const t = LABELS[lang];
  const scope = org.id ?? "local";

  const [tab, setTab] = useState<"boms" | "orders">("boms");
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [boms, setBoms] = useState<BillOfMaterials[]>(() => loadJson(`lakbiz_mfg_boms_${scope}`, []));
  const [orders, setOrders] = useState<ProductionOrder[]>(() => loadJson(`lakbiz_mfg_orders_${scope}`, []));

  // New BOM form
  const [fgProductId, setFgProductId] = useState("");
  const [rmProductId, setRmProductId] = useState("");
  const [rmQty, setRmQty] = useState("1");
  const [draftComponents, setDraftComponents] = useState<BomComponentLine[]>([]);
  const [stdLabour, setStdLabour] = useState("50");
  const [stdOverhead, setStdOverhead] = useState("25");

  // New Production Order form
  const [selectedBomId, setSelectedBomId] = useState("");
  const [plannedQty, setPlannedQty] = useState("10");

  const stockMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of products) map[p.id] = Number(p.stockQty ?? 0);
    return map;
  }, [products]);

  const persistBoms = (next: BillOfMaterials[]) => {
    setBoms(next);
    saveJson(`lakbiz_mfg_boms_${scope}`, next);
  };
  const persistOrders = (next: ProductionOrder[]) => {
    setOrders(next);
    saveJson(`lakbiz_mfg_orders_${scope}`, next);
  };

  const handleAddDraftComponent = () => {
    const prod = products.find((p) => p.id === rmProductId);
    const qty = Number(rmQty);
    if (!prod || !Number.isFinite(qty) || qty <= 0) return;
    setDraftComponents((prev) => [
      ...prev,
      {
        productId: prod.id,
        productName: prod.name,
        qtyPerUnit: qty,
        unitCostLkr: Number(prod.buyPrice ?? 0),
        unitLabel: "unit",
      },
    ]);
    setRmProductId("");
    setRmQty("1");
  };

  const handleSaveBom = () => {
    const fg = products.find((p) => p.id === fgProductId);
    if (!fg || draftComponents.length === 0) {
      setNotice({ kind: "err", text: "Select a finished product and add at least one raw material." });
      return;
    }
    const priorVersions = boms.filter((b) => b.finishedProductId === fg.id).length;
    const bom: BillOfMaterials = {
      id: nextId("bom"),
      bomCode: `BOM-${String(boms.length + 1).padStart(3, "0")}`,
      version: priorVersions + 1,
      finishedProductId: fg.id,
      finishedProductName: fg.name,
      components: draftComponents,
      standardLabourCostPerUnitLkr: Math.max(0, Number(stdLabour) || 0),
      standardOverheadCostPerUnitLkr: Math.max(0, Number(stdOverhead) || 0),
      active: true,
      createdAt: new Date().toISOString(),
    };
    persistBoms([bom, ...boms]);
    setDraftComponents([]);
    setFgProductId("");
    setNotice({ kind: "ok", text: `Saved ${bom.bomCode} v${bom.version} for ${bom.finishedProductName}.` });
  };

  const selectedBom = boms.find((b) => b.id === selectedBomId) ?? null;
  const previewMrp = useMemo(() => {
    if (!selectedBom) return null;
    return computeMaterialRequirements(selectedBom, Math.max(1, Number(plannedQty) || 1), stockMap);
  }, [selectedBom, plannedQty, stockMap]);

  const handleCreateOrder = () => {
    if (!selectedBom || !previewMrp) {
      setNotice({ kind: "err", text: "Select a BOM first." });
      return;
    }
    const qty = Math.max(1, Math.floor(Number(plannedQty) || 1));
    const order: ProductionOrder = {
      id: nextId("po"),
      orderNo: `MFG-${String(orders.length + 1).padStart(4, "0")}`,
      bomId: selectedBom.id,
      bomVersion: selectedBom.version,
      finishedProductId: selectedBom.finishedProductId,
      finishedProductName: selectedBom.finishedProductName,
      plannedQty: qty,
      goodOutputQty: qty,
      scrapQty: 0,
      materialCostLkr: previewMrp.totalMaterialCostLkr,
      labourCostLkr: selectedBom.standardLabourCostPerUnitLkr * qty,
      overheadCostLkr: selectedBom.standardOverheadCostPerUnitLkr * qty,
      status: "draft",
      stage: "Materials Ready",
      stockPosted: false,
      createdAt: new Date().toISOString(),
    };
    persistOrders([order, ...orders]);
    setTab("orders");
    setNotice({ kind: "ok", text: `Created production order ${order.orderNo}.` });
  };

  const handleStartWip = (id: string) => {
    persistOrders(
      orders.map((o) => (o.id === id ? { ...o, status: "in_progress", stage: "In Assembly" } : o)),
    );
  };

  const handleCompleteProduction = async (order: ProductionOrder) => {
    if (order.stockPosted || busy) return;
    const bom = boms.find((b) => b.id === order.bomId);
    if (!bom) return;
    setBusy(true);
    try {
      // Deduct raw materials and receive finished goods via store stock cloud actions
      for (const comp of bom.components) {
        const consumed = Math.round(comp.qtyPerUnit * order.plannedQty * 1000) / 1000;
        if (consumed > 0) {
          await stockOutToCloud(comp.productId, consumed, `Production consumption · ${order.orderNo}`);
        }
      }
      if (order.goodOutputQty > 0) {
        await stockInToCloud(
          order.finishedProductId,
          order.goodOutputQty,
          `Production output · ${order.orderNo} (scrap: ${order.scrapQty})`,
        );
      }
      persistOrders(
        orders.map((o) =>
          o.id === order.id
            ? {
                ...o,
                status: "completed",
                stage: "Finished",
                stockPosted: true,
                completedAt: new Date().toISOString(),
              }
            : o,
        ),
      );
      setNotice({
        kind: "ok",
        text: `Completed ${order.orderNo}: consumed raw materials and received ${order.goodOutputQty} finished unit(s).`,
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to post production stock movements.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t.title}</h1>
          <p className="text-sm text-slate-500">{t.subtitle}</p>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-xs">
          <button
            type="button"
            onClick={() => setTab("boms")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
              tab === "boms" ? "bg-teal-600 text-white" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            {t.boms}
          </button>
          <button
            type="button"
            onClick={() => setTab("orders")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
              tab === "orders" ? "bg-teal-600 text-white" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            {t.orders}
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-2 text-sm ${
            notice.kind === "ok"
              ? "border-teal-200 bg-teal-50 text-teal-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {tab === "boms" && (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-5">
            <div className="text-xs font-semibold uppercase text-slate-500">Create Bill of Materials</div>
            <select
              value={fgProductId}
              onChange={(e) => setFgProductId(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
            >
              <option value="">Finished product...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Stock: {p.stockQty})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-3 gap-2">
              <select
                value={rmProductId}
                onChange={(e) => setRmProductId(e.target.value)}
                className="col-span-2 rounded-md border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="">Raw material...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (Cost: {formatLkrFixed(p.buyPrice)})
                  </option>
                ))}
              </select>
              <input
                type="number"
                step={0.01}
                min={0.01}
                value={rmQty}
                onChange={(e) => setRmQty(e.target.value)}
                className="rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                placeholder="Qty/unit"
              />
            </div>
            <button
              type="button"
              onClick={handleAddDraftComponent}
              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700"
            >
              + Add Component
            </button>
            {draftComponents.length > 0 && (
              <div className="space-y-1 rounded-lg bg-slate-50 p-2 text-xs">
                {draftComponents.map((c, idx) => (
                  <div key={idx} className="flex justify-between">
                    <span>{c.productName} × {c.qtyPerUnit}</span>
                    <span className="font-mono">{formatLkrFixed(c.qtyPerUnit * c.unitCostLkr)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-1">
                <span className="text-slate-500">Labour / unit (LKR)</span>
                <input
                  type="number"
                  value={stdLabour}
                  onChange={(e) => setStdLabour(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500">Overhead / unit (LKR)</span>
                <input
                  type="number"
                  value={stdOverhead}
                  onChange={(e) => setStdOverhead(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={handleSaveBom}
              className="w-full rounded-lg bg-teal-600 py-2 text-sm font-semibold text-white hover:bg-teal-700"
            >
              Save BOM Version
            </button>
          </div>

          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">MRP &amp; Launch Production Order</div>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <select
                  value={selectedBomId}
                  onChange={(e) => setSelectedBomId(e.target.value)}
                  className="sm:col-span-2 rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                >
                  <option value="">Select BOM...</option>
                  {boms.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bomCode} v{b.version} — {b.finishedProductName}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={plannedQty}
                  onChange={(e) => setPlannedQty(e.target.value)}
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                  placeholder="Batch Qty"
                />
              </div>
              {previewMrp && (
                <div className="mt-3 space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs">
                  {previewMrp.lines.map((ln) => (
                    <div key={ln.productId} className="flex items-center justify-between">
                      <span>{ln.productName}</span>
                      <span className={ln.shortageQty > 0 ? "font-semibold text-rose-700" : "text-teal-700"}>
                        Need {ln.requiredQty} · Avail {ln.availableQty}
                        {ln.shortageQty > 0 ? ` (Short ${ln.shortageQty})` : " ✓"}
                      </span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold">
                    <span>Estimated Material Cost</span>
                    <span className="font-mono">{formatLkrFixed(previewMrp.totalMaterialCostLkr)}</span>
                  </div>
                </div>
              )}
              <button
                type="button"
                onClick={handleCreateOrder}
                disabled={!selectedBom}
                className="mt-3 rounded-lg bg-slate-900 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
              >
                Create Production Order
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2">BOM</th>
                    <th className="px-4 py-2">Finished Product</th>
                    <th className="px-4 py-2 text-right">Material / Unit</th>
                    <th className="px-4 py-2 text-right">Std Total / Unit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {boms.map((b) => {
                    const cost = calculateBomUnitCost(b);
                    return (
                      <tr key={b.id}>
                        <td className="px-4 py-2 font-mono text-xs">{b.bomCode} v{b.version}</td>
                        <td className="px-4 py-2 font-medium text-slate-900">{b.finishedProductName}</td>
                        <td className="px-4 py-2 text-right font-mono">{formatLkrFixed(cost.materialCostPerUnitLkr)}</td>
                        <td className="px-4 py-2 text-right font-mono font-semibold text-teal-700">
                          {formatLkrFixed(cost.totalStandardUnitCostLkr)}
                        </td>
                      </tr>
                    );
                  })}
                  {boms.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                        No Bills of Materials created yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === "orders" && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2">Order</th>
                <th className="px-4 py-2">Product</th>
                <th className="px-4 py-2 text-right">Planned / Good</th>
                <th className="px-4 py-2 text-right">Unit Mfg Cost</th>
                <th className="px-4 py-2">Stage</th>
                <th className="px-4 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((o) => {
                const metrics = computeProductionCostAndYield(o);
                return (
                  <tr key={o.id}>
                    <td className="px-4 py-2 font-mono text-xs font-semibold">{o.orderNo}</td>
                    <td className="px-4 py-2 font-medium text-slate-900">{o.finishedProductName}</td>
                    <td className="px-4 py-2 text-right font-mono text-xs">
                      {o.plannedQty} / {o.goodOutputQty} ({metrics.yieldPercent}%)
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-semibold">
                      {formatLkrFixed(metrics.unitManufacturingCostLkr)}
                    </td>
                    <td className="px-4 py-2 text-xs uppercase font-semibold text-slate-600">{o.stage}</td>
                    <td className="px-4 py-2 text-right space-x-1.5">
                      {o.status === "draft" && (
                        <button
                          type="button"
                          onClick={() => handleStartWip(o.id)}
                          className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-xs text-white"
                        >
                          Start WIP
                        </button>
                      )}
                      {o.status === "in_progress" && !o.stockPosted && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleCompleteProduction(o)}
                          className="inline-flex items-center gap-1 rounded bg-teal-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                        >
                          Receive Finished Goods
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {orders.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    No production orders yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
