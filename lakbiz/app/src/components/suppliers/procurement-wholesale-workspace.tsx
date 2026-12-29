"use client";

import { useMemo, useState } from "react";
import { useAppStore } from "@/lib/store/use-app-store";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { formatLkrFixed } from "@/lib/format";
import {
  applyGrnReceipt,
  calculateProcurementTotals,
  convertPacksToUnits,
  resolveWholesalePrice,
  type ProcurementOrder,
  type WholesalePriceTier,
} from "@/lib/procurement-wholesale";

const LABELS = {
  en: {
    title: "Procurement & General Wholesale",
    subtitle: "PR → PO → GRN receiving with idempotent stock updates, plus multi-sector wholesale tiers, MOQ & pack conversions.",
    tabProc: "Procurement (PR / PO / GRN)",
    tabWholesale: "Wholesale Price Tiers",
  },
  si: {
    title: "මිලදී ගැනීම් සහ තොග වෙළඳාම",
    subtitle: "මිලදී ගැනීමේ ඇණවුම්, GRN භාණ්ඩ ලබාගැනීම සහ පාරිභෝගික තොග මිල මට්ටම්.",
    tabProc: "මිලදී ගැනීම් (PO / GRN)",
    tabWholesale: "තොග මිල මට්ටම්",
  },
  ta: {
    title: "கொள்முதல் & மொத்த விற்பனை",
    subtitle: "கொள்முதல் ஆர்டர்கள், GRN சரக்கு பெறுதல் மற்றும் மொத்த விலை நிலைகள்.",
    tabProc: "கொள்முதல் (PO / GRN)",
    tabWholesale: "மொத்த விலை நிலைகள்",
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

export function ProcurementWholesaleWorkspace() {
  const { data, stockInToCloud } = useAppStore();
  const { locale } = useLocale();
  const { org } = useSubscription();
  const lang: keyof typeof LABELS = locale === "si" || locale === "ta" ? locale : "en";
  const t = LABELS[lang];
  const scope = org.id ?? "local";

  const products = useMemo(() => data?.products ?? [], [data?.products]);
  const suppliers = useMemo(() => data?.suppliers ?? [], [data?.suppliers]);
  const customers = useMemo(() => data?.customers ?? [], [data?.customers]);

  const [tab, setTab] = useState<"proc" | "wholesale">("proc");
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Procurement state
  const [orders, setOrders] = useState<ProcurementOrder[]>(() =>
    loadJson(`lakbiz_proc_orders_${scope}`, []),
  );
  const [supplierId, setSupplierId] = useState("");
  const [prodId, setProdId] = useState("");
  const [reqQty, setReqQty] = useState("20");
  const [unitCost, setUnitCost] = useState("");

  // Wholesale tier state
  const [tiers, setTiers] = useState<WholesalePriceTier[]>(() =>
    loadJson(`lakbiz_wholesale_tiers_${scope}`, []),
  );
  const [tierProdId, setTierProdId] = useState("");
  const [tierCustId, setTierCustId] = useState("");
  const [tierMinQty, setTierMinQty] = useState("12");
  const [tierPrice, setTierPrice] = useState("");
  const [tierPackLabel, setTierPackLabel] = useState("Carton (12)");
  const [tierUnitsPerPack, setTierUnitsPerPack] = useState("12");
  const [tierCreditDays, setTierCreditDays] = useState("30");

  // Wholesale quote simulator
  const [simProdId, setSimProdId] = useState("");
  const [simCustId, setSimCustId] = useState("");
  const [simPacks, setSimPacks] = useState("2");
  const [simUnitsPerPack, setSimUnitsPerPack] = useState("12");

  const persistOrders = (next: ProcurementOrder[]) => {
    setOrders(next);
    saveJson(`lakbiz_proc_orders_${scope}`, next);
  };
  const persistTiers = (next: WholesalePriceTier[]) => {
    setTiers(next);
    saveJson(`lakbiz_wholesale_tiers_${scope}`, next);
  };

  const handleCreatePr = () => {
    const prod = products.find((p) => p.id === prodId);
    if (!prod) {
      setNotice({ kind: "err", text: "Select a product for the purchase request." });
      return;
    }
    const sup = suppliers.find((s) => s.id === supplierId);
    const cost = Number(unitCost) > 0 ? Number(unitCost) : Number(prod.buyPrice ?? 0);
    const order: ProcurementOrder = {
      id: nextId("po"),
      docNo: `PO-${String(orders.length + 1).padStart(4, "0")}`,
      supplierId: sup?.id ?? "walk-in-supplier",
      supplierName: sup?.name ?? "General Supplier",
      status: "pr_draft",
      lines: [
        {
          productId: prod.id,
          productName: prod.name,
          requestedQty: Math.max(1, Number(reqQty) || 1),
          receivedQty: 0,
          returnedQty: 0,
          unitCostLkr: cost,
        },
      ],
      paidAmountLkr: 0,
      createdAt: new Date().toISOString(),
      postedGrnIds: [],
    };
    persistOrders([order, ...orders]);
    setProdId("");
    setUnitCost("");
    setNotice({ kind: "ok", text: `Created Purchase Request ${order.docNo}.` });
  };

  const handleApproveAndIssue = (id: string) => {
    persistOrders(
      orders.map((o) =>
        o.id === id ? { ...o, status: "po_issued", approvedBy: org.role ?? "owner" } : o,
      ),
    );
  };

  const handleReceiveFullGrn = async (order: ProcurementOrder) => {
    if (busy) return;
    const grnId = nextId("GRN");
    const incoming: Record<string, number> = {};
    for (const l of order.lines) {
      incoming[l.productId] = Math.max(0, l.requestedQty - l.receivedQty);
    }
    const res = applyGrnReceipt(order, grnId, incoming);
    if (!res.ok) {
      setNotice({ kind: "err", text: res.error });
      return;
    }
    setBusy(true);
    try {
      for (const delta of res.stockDeltas) {
        await stockInToCloud(delta.productId, delta.qty, `GRN ${grnId} · ${order.docNo}`);
      }
      persistOrders(orders.map((o) => (o.id === order.id ? res.updated : o)));
      setNotice({ kind: "ok", text: `Posted ${grnId} and updated inventory for ${order.docNo}.` });
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Failed to post GRN." });
    } finally {
      setBusy(false);
    }
  };

  const handleAddTier = () => {
    const prod = products.find((p) => p.id === tierProdId);
    const price = Number(tierPrice);
    if (!prod || !Number.isFinite(price) || price <= 0) {
      setNotice({ kind: "err", text: "Select a product and enter a valid wholesale unit price." });
      return;
    }
    const cust = customers.find((c) => c.id === tierCustId);
    const tier: WholesalePriceTier = {
      id: nextId("wt"),
      productId: prod.id,
      productName: prod.name,
      customerId: cust?.id,
      customerName: cust?.name,
      minQty: Math.max(1, Number(tierMinQty) || 1),
      unitPriceLkr: price,
      packLabel: tierPackLabel.trim() || "Pack",
      unitsPerPack: Math.max(1, Number(tierUnitsPerPack) || 1),
      creditTermsDays: Math.max(0, Number(tierCreditDays) || 0),
    };
    persistTiers([tier, ...tiers]);
    setTierPrice("");
    setNotice({ kind: "ok", text: `Saved wholesale tier for ${prod.name} (MOQ ${tier.minQty}).` });
  };

  const simProduct = products.find((p) => p.id === simProdId);
  const simResult = useMemo(() => {
    if (!simProduct) return null;
    const totalUnits = convertPacksToUnits(Number(simPacks) || 0, Number(simUnitsPerPack) || 1);
    return {
      totalUnits,
      ...resolveWholesalePrice({
        productId: simProduct.id,
        retailPriceLkr: Number(simProduct.sellPrice ?? 0),
        qty: totalUnits,
        customerId: simCustId || undefined,
        tiers,
      }),
    };
  }, [simProduct, simPacks, simUnitsPerPack, simCustId, tiers]);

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
            onClick={() => setTab("proc")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              tab === "proc" ? "bg-teal-600 text-white" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            {t.tabProc}
          </button>
          <button
            type="button"
            onClick={() => setTab("wholesale")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              tab === "wholesale" ? "bg-teal-600 text-white" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            {t.tabWholesale}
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

      {tab === "proc" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold uppercase text-slate-500">New Purchase Request / Order</div>
            <div className="mt-3 grid gap-2 sm:grid-cols-5">
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              >
                <option value="">Supplier...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select
                value={prodId}
                onChange={(e) => setProdId(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm sm:col-span-2"
              >
                <option value="">Product...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (Stock: {p.stockQty})
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                placeholder="Qty"
                value={reqQty}
                onChange={(e) => setReqQty(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
              <input
                type="number"
                placeholder="Unit Cost LKR"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={handleCreatePr}
              className="mt-3 rounded-lg bg-teal-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-teal-700"
            >
              Create Purchase Request
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Doc No</th>
                  <th className="px-4 py-2">Supplier</th>
                  <th className="px-4 py-2">Items</th>
                  <th className="px-4 py-2 text-right">Ordered / Balance</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2 text-right">Workflow</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((o) => {
                  const tot = calculateProcurementTotals(o);
                  return (
                    <tr key={o.id}>
                      <td className="px-4 py-2 font-mono text-xs font-semibold">{o.docNo}</td>
                      <td className="px-4 py-2 font-medium text-slate-900">{o.supplierName}</td>
                      <td className="px-4 py-2 text-xs text-slate-600">
                        {o.lines.map((l) => `${l.productName} (${l.receivedQty}/${l.requestedQty})`).join(", ")}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-xs">
                        {formatLkrFixed(tot.orderedTotalLkr)} / {formatLkrFixed(tot.outstandingSupplierBalanceLkr)}
                      </td>
                      <td className="px-4 py-2 text-xs uppercase font-semibold text-slate-600">
                        {o.status.replace("_", " ")}
                      </td>
                      <td className="px-4 py-2 text-right space-x-1.5">
                        {o.status === "pr_draft" && (
                          <button
                            type="button"
                            onClick={() => handleApproveAndIssue(o.id)}
                            className="rounded bg-slate-900 px-2.5 py-1 text-xs text-white"
                          >
                            Approve &amp; Issue PO
                          </button>
                        )}
                        {(o.status === "po_issued" || o.status === "partially_received") && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleReceiveFullGrn(o)}
                            className="rounded bg-teal-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                          >
                            Receive GRN
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No purchase requests or POs yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "wholesale" && (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-5">
            <div className="text-xs font-semibold uppercase text-slate-500">Define Wholesale Tier / Customer Price</div>
            <select
              value={tierProdId}
              onChange={(e) => setTierProdId(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
            >
              <option value="">Product...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Retail: {formatLkrFixed(p.sellPrice)})
                </option>
              ))}
            </select>
            <select
              value={tierCustId}
              onChange={(e) => setTierCustId(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
            >
              <option value="">All Wholesale Buyers (General Tier)</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  Customer Override: {c.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <input
                type="number"
                min={1}
                placeholder="Min Qty (MOQ)"
                value={tierMinQty}
                onChange={(e) => setTierMinQty(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5"
              />
              <input
                type="number"
                placeholder="Wholesale Unit LKR"
                value={tierPrice}
                onChange={(e) => setTierPrice(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <input
                placeholder="Pack label"
                value={tierPackLabel}
                onChange={(e) => setTierPackLabel(e.target.value)}
                className="rounded-md border border-slate-300 px-2 py-1.5"
              />
              <input
                type="number"
                min={1}
                placeholder="Units/pack"
                value={tierUnitsPerPack}
                onChange={(e) => setTierUnitsPerPack(e.target.value)}
                className="rounded-md border border-slate-300 px-2 py-1.5"
              />
              <input
                type="number"
                min={0}
                placeholder="Credit days"
                value={tierCreditDays}
                onChange={(e) => setTierCreditDays(e.target.value)}
                className="rounded-md border border-slate-300 px-2 py-1.5"
              />
            </div>
            <button
              type="button"
              onClick={handleAddTier}
              className="w-full rounded-lg bg-teal-600 py-2 text-sm font-semibold text-white hover:bg-teal-700"
            >
              Save Wholesale Price Tier
            </button>
          </div>

          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="text-xs font-semibold uppercase text-slate-500">Carton / Pack Price Calculator</div>
              <div className="grid gap-2 sm:grid-cols-4">
                <select
                  value={simProdId}
                  onChange={(e) => setSimProdId(e.target.value)}
                  className="rounded-md border border-slate-300 px-2 py-1.5 text-xs sm:col-span-2"
                >
                  <option value="">Select product...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={simPacks}
                  onChange={(e) => setSimPacks(e.target.value)}
                  className="rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                  placeholder="Packs"
                />
                <input
                  type="number"
                  min={1}
                  value={simUnitsPerPack}
                  onChange={(e) => setSimUnitsPerPack(e.target.value)}
                  className="rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                  placeholder="Units/pack"
                />
              </div>
              <select
                value={simCustId}
                onChange={(e) => setSimCustId(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="">General Buyer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {simResult && (
                <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span>Converted Quantity</span>
                    <span className="font-mono font-semibold">{simResult.totalUnits} units</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Effective Unit Price</span>
                    <span className="font-mono font-semibold">{formatLkrFixed(simResult.unitPriceLkr)}</span>
                  </div>
                  <div className="flex justify-between text-teal-800 font-bold">
                    <span>Line Total (Saved {formatLkrFixed(simResult.savingsLkr)})</span>
                    <span className="font-mono">{formatLkrFixed(simResult.lineTotalLkr)}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Product</th>
                    <th className="px-4 py-2">Scope / Pack</th>
                    <th className="px-4 py-2 text-right">MOQ</th>
                    <th className="px-4 py-2 text-right">Tier Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tiers.map((tier) => (
                    <tr key={tier.id}>
                      <td className="px-4 py-2 font-medium text-slate-900">{tier.productName}</td>
                      <td className="px-4 py-2 text-xs text-slate-600">
                        {tier.customerName ? `VIP: ${tier.customerName}` : "All Wholesale"} · {tier.packLabel} ({tier.creditTermsDays}d)
                      </td>
                      <td className="px-4 py-2 text-right font-mono">{tier.minQty}</td>
                      <td className="px-4 py-2 text-right font-mono font-semibold text-teal-700">
                        {formatLkrFixed(tier.unitPriceLkr)}
                      </td>
                    </tr>
                  ))}
                  {tiers.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                        No wholesale price tiers configured yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
