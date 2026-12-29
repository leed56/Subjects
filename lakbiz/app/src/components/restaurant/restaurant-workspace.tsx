"use client";

import { useMemo, useState } from "react";
import { useLocale } from "@/lib/i18n/locale-provider";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { formatLkrFixed } from "@/lib/format";
import {
  calculateMenuItemMargin,
  calculateRestaurantOrderTotals,
  calculateWastageLossLkr,
  mergeRestaurantOrders,
  splitRestaurantBillEqual,
  type FoodWastageEntry,
  type KotStatus,
  type RestaurantMenuItem,
  type RestaurantOrder,
  type RestaurantOrderChannel,
  type RestaurantTable,
} from "@/lib/restaurant";

type RestaurantTab = "floor" | "kds" | "menu" | "wastage";

const DEFAULT_TABLES: RestaurantTable[] = [
  { id: "T1", label: "Table 1", seats: 4, zone: "Main Hall" },
  { id: "T2", label: "Table 2", seats: 4, zone: "Main Hall" },
  { id: "T3", label: "Table 3", seats: 2, zone: "Window" },
  { id: "T4", label: "Table 4", seats: 6, zone: "Family" },
  { id: "T5", label: "Table 5", seats: 4, zone: "Patio" },
  { id: "T6", label: "Table 6", seats: 8, zone: "VIP" },
];

const LABELS = {
  en: {
    title: "Restaurant & Café Workspace",
    subtitle: "Dine-in tables, takeaway & delivery, Kitchen Display (KOT/KDS), recipe costing & wastage.",
    floor: "Tables & Orders",
    kds: "Kitchen Display (KDS)",
    menu: "Menu & Recipe Costing",
    wastage: "Food Wastage",
  },
  si: {
    title: "අවන්හල් සහ කැෆේ වැඩබිම",
    subtitle: "මේස කළමනාකරණය, කුස්සියේ KOT/KDS, වට්ටෝරු පිරිවැය සහ ආහාර නාස්තිය.",
    floor: "මේස සහ ඇණවුම්",
    kds: "කුස්සියේ තිරය (KDS)",
    menu: "මෙනුව සහ පිරිවැය",
    wastage: "ආහාර නාස්තිය",
  },
  ta: {
    title: "உணவகம் & கஃபே பணியிடம்",
    subtitle: "மேசைகள், சமையலறை KOT/KDS, சமையல் செலவு மற்றும் உணவு வீணாக்கம்.",
    floor: "மேசைகள் & ஆர்டர்கள்",
    kds: "சமையலறை திரை (KDS)",
    menu: "மெனு & செலவு",
    wastage: "உணவு வீணாக்கம்",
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

export function RestaurantWorkspace() {
  const { locale } = useLocale();
  const { org } = useSubscription();
  const lang: keyof typeof LABELS = locale === "si" || locale === "ta" ? locale : "en";
  const t = LABELS[lang];
  const scope = org.id ?? "local";

  const [tab, setTab] = useState<RestaurantTab>("floor");
  const [notice, setNotice] = useState<string | null>(null);

  const [tables] = useState<RestaurantTable[]>(DEFAULT_TABLES);
  const [menu, setMenu] = useState<RestaurantMenuItem[]>(() =>
    loadJson(`lakbiz_rest_menu_${scope}`, []),
  );
  const [orders, setOrders] = useState<RestaurantOrder[]>(() =>
    loadJson(`lakbiz_rest_orders_${scope}`, []),
  );
  const [wastage, setWastage] = useState<FoodWastageEntry[]>(() =>
    loadJson(`lakbiz_rest_wastage_${scope}`, []),
  );

  // Active order creation / editing
  const [selectedOrderId, setSelectedOrderId] = useState<string>("");
  const [splitCount, setSplitCount] = useState("2");
  const [mergeSourceId, setMergeSourceId] = useState("");

  // New menu dish form
  const [dishName, setDishName] = useState("");
  const [dishCategory, setDishCategory] = useState("Mains");
  const [dishPrice, setDishPrice] = useState("1200");
  const [dishRecipeCost, setDishRecipeCost] = useState("450");
  const [dishStation, setDishStation] = useState<RestaurantMenuItem["station"]>("Main Kitchen");

  // Wastage form
  const [wasteItem, setWasteItem] = useState("");
  const [wasteQty, setWasteQty] = useState("1");
  const [wasteCost, setWasteCost] = useState("250");
  const [wasteReason, setWasteReason] = useState<FoodWastageEntry["reason"]>("spoiled");

  const persistMenu = (next: RestaurantMenuItem[]) => {
    setMenu(next);
    saveJson(`lakbiz_rest_menu_${scope}`, next);
  };
  const persistOrders = (next: RestaurantOrder[]) => {
    setOrders(next);
    saveJson(`lakbiz_rest_orders_${scope}`, next);
  };
  const persistWastage = (next: FoodWastageEntry[]) => {
    setWastage(next);
    saveJson(`lakbiz_rest_wastage_${scope}`, next);
  };

  const openOrders = useMemo(() => orders.filter((o) => o.status === "open"), [orders]);
  const activeOrder = openOrders.find((o) => o.id === selectedOrderId) ?? openOrders[0] ?? null;

  const handleOpenOrder = (channel: RestaurantOrderChannel, table?: RestaurantTable) => {
    if (table) {
      const existing = openOrders.find((o) => o.tableId === table.id);
      if (existing) {
        setSelectedOrderId(existing.id);
        return;
      }
    }
    const order: RestaurantOrder = {
      id: nextId("ord"),
      orderNo: `KOT-${String(orders.length + 1).padStart(3, "0")}`,
      channel,
      tableId: table?.id,
      tableLabel: table?.label ?? (channel === "takeaway" ? "Takeaway" : "Delivery"),
      guestCount: table ? 2 : 1,
      lines: [],
      serviceChargePercent: channel === "dine_in" ? 10 : 0,
      status: "open",
      openedAt: new Date().toISOString(),
    };
    persistOrders([order, ...orders]);
    setSelectedOrderId(order.id);
    setNotice(`Opened ${order.orderNo} (${order.tableLabel}).`);
  };

  const handleAddMenuToOrder = (item: RestaurantMenuItem) => {
    if (!activeOrder) {
      setNotice("Open a table, takeaway, or delivery order first.");
      return;
    }
    const nextOrders = orders.map((o) =>
      o.id === activeOrder.id
        ? {
            ...o,
            lines: [
              ...o.lines,
              {
                id: nextId("ln"),
                menuItemId: item.id,
                name: item.name,
                qty: 1,
                basePriceLkr: item.sellPriceLkr,
                selectedModifiers: [],
                kotStatus: "queued" as KotStatus,
                station: item.station,
              },
            ],
          }
        : o,
    );
    persistOrders(nextOrders);
  };

  const handleAdvanceKotStatus = (orderId: string, lineId: string, status: KotStatus) => {
    persistOrders(
      orders.map((o) =>
        o.id === orderId
          ? {
              ...o,
              lines: o.lines.map((l) => (l.id === lineId ? { ...l, kotStatus: status } : l)),
            }
          : o,
      ),
    );
  };

  const handleMergeOrders = () => {
    if (!activeOrder || !mergeSourceId || mergeSourceId === activeOrder.id) return;
    const src = openOrders.find((o) => o.id === mergeSourceId);
    if (!src) return;
    const merged = mergeRestaurantOrders(activeOrder, src);
    persistOrders(
      orders.map((o) => {
        if (o.id === activeOrder.id) return merged;
        if (o.id === src.id) return { ...o, status: "cancelled" as const, closedAt: new Date().toISOString() };
        return o;
      }),
    );
    setMergeSourceId("");
    setNotice(`Merged ${src.orderNo} into ${activeOrder.orderNo}.`);
  };

  const handleCloseOrder = (order: RestaurantOrder) => {
    persistOrders(
      orders.map((o) =>
        o.id === order.id ? { ...o, status: "billed" as const, closedAt: new Date().toISOString() } : o,
      ),
    );
    setNotice(`Closed ${order.orderNo} — ready for cashier settlement.`);
  };

  const handleAddDish = () => {
    if (!dishName.trim()) return;
    const item: RestaurantMenuItem = {
      id: nextId("dish"),
      name: dishName.trim(),
      category: dishCategory,
      sellPriceLkr: Math.max(0, Number(dishPrice) || 0),
      station: dishStation,
      modifiers: [],
      recipe:
        Number(dishRecipeCost) > 0
          ? [{ ingredientName: "Standard Recipe Ingredients", qty: 1, unit: "portion", unitCostLkr: Number(dishRecipeCost) }]
          : [],
      active: true,
    };
    persistMenu([item, ...menu]);
    setDishName("");
    setNotice(`Added menu dish ${item.name}.`);
  };

  const handleLogWastage = () => {
    if (!wasteItem.trim()) return;
    const qty = Math.max(0.1, Number(wasteQty) || 1);
    const unitCost = Math.max(0, Number(wasteCost) || 0);
    const entry: FoodWastageEntry = {
      id: nextId("wst"),
      itemName: wasteItem.trim(),
      qty,
      unit: "portion",
      unitCostLkr: unitCost,
      totalLossLkr: calculateWastageLossLkr(qty, unitCost),
      reason: wasteReason,
      recordedAt: new Date().toISOString(),
    };
    persistWastage([entry, ...wastage]);
    setWasteItem("");
    setNotice(`Recorded wastage loss of ${formatLkrFixed(entry.totalLossLkr)}.`);
  };

  const activeTotals = activeOrder ? calculateRestaurantOrderTotals(activeOrder) : null;
  const splitShares = activeTotals
    ? splitRestaurantBillEqual(activeTotals.grandTotalLkr, Number(splitCount) || 2)
    : [];

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t.title}</h1>
          <p className="text-sm text-slate-500">{t.subtitle}</p>
        </div>
        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-1 shadow-xs">
          {(
            [
              { id: "floor", label: t.floor },
              { id: "kds", label: t.kds },
              { id: "menu", label: t.menu },
              { id: "wastage", label: t.wastage },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                tab === item.id ? "bg-teal-600 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-sm text-teal-900">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {tab === "floor" && (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">Dining Floor &amp; Channels</div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenOrder("takeaway")}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  + Takeaway Order
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenOrder("delivery")}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  + Delivery Order
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {tables.map((tbl) => {
                const occ = openOrders.find((o) => o.tableId === tbl.id);
                const tot = occ ? calculateRestaurantOrderTotals(occ).grandTotalLkr : 0;
                return (
                  <button
                    key={tbl.id}
                    type="button"
                    onClick={() => handleOpenOrder("dine_in", tbl)}
                    className={`rounded-xl border p-4 text-left transition ${
                      occ
                        ? "border-teal-500 bg-teal-50/70 shadow-xs"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">{tbl.label}</span>
                      <span className="text-xs text-slate-500">{tbl.seats} seats</span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">{tbl.zone}</div>
                    <div className="mt-2 text-xs font-semibold text-teal-800">
                      {occ ? `${occ.orderNo} · ${formatLkrFixed(tot)}` : "Available"}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">Quick Menu Add</div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {menu.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleAddMenuToOrder(item)}
                    className="rounded-lg border border-slate-200 p-2.5 text-left hover:border-teal-500 hover:bg-teal-50/40"
                  >
                    <div className="text-sm font-semibold text-slate-900">{item.name}</div>
                    <div className="text-xs text-slate-500">
                      {item.category} · {formatLkrFixed(item.sellPriceLkr)}
                    </div>
                  </button>
                ))}
                {menu.length === 0 && (
                  <div className="col-span-full py-4 text-center text-xs text-slate-400">
                    Add dishes in the &ldquo;Menu &amp; Recipe Costing&rdquo; tab first.
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-5">
            {activeOrder && activeTotals ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      {activeOrder.orderNo} · {activeOrder.tableLabel}
                    </div>
                    <div className="text-xs text-slate-500 uppercase">{activeOrder.channel}</div>
                  </div>
                  <div className="text-right font-mono text-lg font-bold text-teal-700">
                    {formatLkrFixed(activeTotals.grandTotalLkr)}
                  </div>
                </div>

                <div className="space-y-1.5">
                  {activeOrder.lines.map((l) => (
                    <div key={l.id} className="flex items-center justify-between text-sm">
                      <div>
                        <span className="font-medium text-slate-800">{l.qty}× {l.name}</span>
                        <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase font-semibold text-slate-600">
                          {l.kotStatus}
                        </span>
                      </div>
                      <span className="font-mono text-slate-700">{formatLkrFixed(l.basePriceLkr * l.qty)}</span>
                    </div>
                  ))}
                  {activeOrder.lines.length === 0 && (
                    <p className="py-4 text-center text-xs text-slate-400">Select menu items to fire KOT.</p>
                  )}
                </div>

                <div className="space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="font-mono">{formatLkrFixed(activeTotals.subtotalLkr)}</span>
                  </div>
                  {activeTotals.serviceChargeLkr > 0 && (
                    <div className="flex justify-between">
                      <span>Service Charge ({activeOrder.serviceChargePercent}%)</span>
                      <span className="font-mono">{formatLkrFixed(activeTotals.serviceChargeLkr)}</span>
                    </div>
                  )}
                </div>

                <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-700">Split Bill</span>
                    <input
                      type="number"
                      min={2}
                      max={12}
                      value={splitCount}
                      onChange={(e) => setSplitCount(e.target.value)}
                      className="w-16 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {splitShares.map((amt, idx) => (
                      <span key={idx} className="rounded bg-white px-2 py-0.5 font-mono border border-slate-200">
                        Guest {idx + 1}: {formatLkrFixed(amt)}
                      </span>
                    ))}
                  </div>
                </div>

                {openOrders.length > 1 && (
                  <div className="flex gap-2">
                    <select
                      value={mergeSourceId}
                      onChange={(e) => setMergeSourceId(e.target.value)}
                      className="flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                    >
                      <option value="">Merge another open table...</option>
                      {openOrders
                        .filter((o) => o.id !== activeOrder.id)
                        .map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.orderNo} ({o.tableLabel})
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleMergeOrders}
                      className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      Merge
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => handleCloseOrder(activeOrder)}
                  className="w-full rounded-lg bg-teal-600 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
                >
                  Close &amp; Send to Billing ({formatLkrFixed(activeTotals.grandTotalLkr)})
                </button>
              </div>
            ) : (
              <p className="py-12 text-center text-sm text-slate-400">
                Select a table or open a takeaway/delivery order to start.
              </p>
            )}
          </div>
        </div>
      )}

      {tab === "kds" && (
        <div className="grid gap-4 md:grid-cols-3">
          {openOrders.map((o) => (
            <div key={o.id} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="font-bold text-slate-900">{o.orderNo} · {o.tableLabel}</span>
                <span className="text-xs uppercase text-slate-500">{o.channel}</span>
              </div>
              <div className="space-y-2">
                {o.lines.map((l) => (
                  <div key={l.id} className="flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-800">{l.qty}× {l.name}</div>
                      <div className="text-slate-500">{l.station}</div>
                    </div>
                    <select
                      value={l.kotStatus}
                      onChange={(e) => handleAdvanceKotStatus(o.id, l.id, e.target.value as KotStatus)}
                      className="rounded border border-slate-300 px-2 py-1 text-xs"
                    >
                      <option value="queued">Queued</option>
                      <option value="preparing">Preparing</option>
                      <option value="ready">Ready</option>
                      <option value="served">Served</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {openOrders.length === 0 && (
            <div className="col-span-full rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
              No active Kitchen Order Tickets.
            </div>
          )}
        </div>
      )}

      {tab === "menu" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold uppercase text-slate-500">Add Menu Item &amp; Recipe Cost</div>
            <div className="mt-3 grid gap-2 sm:grid-cols-5">
              <input
                placeholder="Dish name"
                value={dishName}
                onChange={(e) => setDishName(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm sm:col-span-2"
              />
              <input
                placeholder="Category"
                value={dishCategory}
                onChange={(e) => setDishCategory(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
              <input
                type="number"
                placeholder="Sell Price LKR"
                value={dishPrice}
                onChange={(e) => setDishPrice(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
              <input
                type="number"
                placeholder="Recipe Cost LKR"
                value={dishRecipeCost}
                onChange={(e) => setDishRecipeCost(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>
            <div className="mt-2 flex items-center justify-between">
              <select
                value={dishStation}
                onChange={(e) => setDishStation(e.target.value as RestaurantMenuItem["station"])}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="Main Kitchen">Main Kitchen</option>
                <option value="Grill">Grill</option>
                <option value="Beverage Bar">Beverage Bar</option>
                <option value="Bakery">Bakery</option>
              </select>
              <button
                type="button"
                onClick={handleAddDish}
                className="rounded-lg bg-teal-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-teal-700"
              >
                Save Dish
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Dish</th>
                  <th className="px-4 py-2">Station</th>
                  <th className="px-4 py-2 text-right">Sell Price</th>
                  <th className="px-4 py-2 text-right">Recipe Cost</th>
                  <th className="px-4 py-2 text-right">Margin / Food Cost %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {menu.map((item) => {
                  const m = calculateMenuItemMargin(item);
                  return (
                    <tr key={item.id}>
                      <td className="px-4 py-2 font-medium text-slate-900">{item.name}</td>
                      <td className="px-4 py-2 text-xs text-slate-600">{item.station}</td>
                      <td className="px-4 py-2 text-right font-mono">{formatLkrFixed(item.sellPriceLkr)}</td>
                      <td className="px-4 py-2 text-right font-mono text-slate-600">{formatLkrFixed(m.recipeCostLkr)}</td>
                      <td className="px-4 py-2 text-right font-mono font-semibold text-teal-700">
                        {formatLkrFixed(m.grossProfitLkr)} ({m.foodCostPercent}%)
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "wastage" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold uppercase text-slate-500">Log Food Wastage</div>
            <div className="mt-3 grid gap-2 sm:grid-cols-5">
              <input
                placeholder="Ingredient or dish"
                value={wasteItem}
                onChange={(e) => setWasteItem(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm sm:col-span-2"
              />
              <input
                type="number"
                step={0.1}
                placeholder="Qty"
                value={wasteQty}
                onChange={(e) => setWasteQty(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
              <input
                type="number"
                placeholder="Unit Cost LKR"
                value={wasteCost}
                onChange={(e) => setWasteCost(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              />
              <select
                value={wasteReason}
                onChange={(e) => setWasteReason(e.target.value as FoodWastageEntry["reason"])}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
              >
                <option value="spoiled">Spoiled</option>
                <option value="overcooked">Overcooked</option>
                <option value="returned">Customer Return</option>
                <option value="expired">Expired</option>
                <option value="prep_trim">Prep Trim</option>
              </select>
            </div>
            <button
              type="button"
              onClick={handleLogWastage}
              className="mt-3 rounded-lg bg-rose-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-rose-700"
            >
              Record Wastage Loss
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Item</th>
                  <th className="px-4 py-2">Reason</th>
                  <th className="px-4 py-2 text-right">Qty</th>
                  <th className="px-4 py-2 text-right">Total Loss</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {wastage.map((w) => (
                  <tr key={w.id}>
                    <td className="px-4 py-2 font-medium text-slate-900">{w.itemName}</td>
                    <td className="px-4 py-2 uppercase text-xs text-slate-600">{w.reason}</td>
                    <td className="px-4 py-2 text-right font-mono">{w.qty}</td>
                    <td className="px-4 py-2 text-right font-mono font-semibold text-rose-700">
                      {formatLkrFixed(w.totalLossLkr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
