"use client";

import { useEffect, useMemo, useState } from "react";
import { ProBadge, ProPageHeader } from "@/components/ui/pro-shell";
import { useToast } from "@/components/ui/toast";
import { WriteDisabledHint } from "@/components/write-disabled-hint";
import { formatLkrFixed, fromMinorUnits, newId, toMinorUnits } from "@/lib/format";
import { useLocale } from "@/lib/i18n/locale-provider";
import {
  applyInstalmentPayment,
  buildInstalmentSchedule,
  canRestockReturnedCod,
  createRefNo,
  readCodOrders,
  readInstalmentPlans,
  summarizeCodOrders,
  summarizeInstalmentPlan,
  writeCodOrders,
  writeInstalmentPlans,
  type CodChannel,
  type CodOrderRecord,
  type CodOrderStatus,
  type InstalmentFrequency,
  type InstalmentPlan,
} from "@/lib/instalments-cod";
import { useAppStore } from "@/lib/store/use-app-store";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useWriteAccess } from "@/lib/subscription/use-can-write";

type Tab = "instalments" | "cod";

function copyFor(locale: string) {
  if (locale === "si") {
    return {
      eyebrow: "වාරික ගෙවීම් සහ COD ඇණවුම්",
      title: "වාරික සහ අන්තර්ජාල ඇණවුම් (COD)",
      description: "පාරිභෝගික වාරික කාලසටහන්, හිඟ මුදල් පාලනය, සහ කුරියර් COD බෙදාහැරීම් හා ආපසු තොග සැකසුම.",
      tabIns: "වාරික ගෙවීම්",
      tabCod: "අන්තර්ජාල සහ COD",
      newPlan: "නව වාරික සැලැස්ම",
      newCod: "නව COD ඇණවුම",
      recordPay: "ගෙවීමක් සටහන් කරන්න",
      restock: "ආපසු තොගයට එක් කරන්න",
      markSettled: "COD ගෙවීම සම්පූර්ණයි",
    };
  }
  if (locale === "ta") {
    return {
      eyebrow: "தவணைகள் & COD ஆர்டர்கள்",
      title: "தவணைகள் & ஆன்லைன் COD",
      description: "வாடிக்கையாளர் தவணை அட்டவணைகள், நிலுவை கண்காணிப்பு, மற்றும் கூரியர் COD விநியோகம் & திருப்பி வந்த சரக்கு மீட்டெடுப்பு.",
      tabIns: "தவணைத் திட்டங்கள்",
      tabCod: "ஆன்லைன் & COD",
      newPlan: "புதிய தவணைத் திட்டம்",
      newCod: "புதிய COD ஆர்டர்",
      recordPay: "கட்டணம் பதிவு செய்",
      restock: "திரும்பிய சரக்கைச் சேர்",
      markSettled: "COD தீர்வு முடிந்தது",
    };
  }
  return {
    eyebrow: "Instalment schedules & COD delivery tracking",
    title: "Instalments & Online COD Orders",
    description: "Manage customer instalment plans (invoiced vs collected cash) and courier COD orders with settlement and return restocking.",
    tabIns: "Instalment Plans",
    tabCod: "Online Orders & COD",
    newPlan: "New instalment plan",
    newCod: "New COD order",
    recordPay: "Record payment",
    restock: "Restore returned stock",
    markSettled: "Mark COD settled",
  };
}

export function InstalmentsCodWorkspace() {
  const { data, recordCustomerPaymentToCloud, stockInToCloud } = useAppStore();
  const { org } = useSubscription();
  const { canWrite } = useWriteAccess();
  const { locale } = useLocale();
  const { toast } = useToast();
  const c = copyFor(locale);
  const orgKey = org.id ?? "demo";

  const [tab, setTab] = useState<Tab>("instalments");
  const [plans, setPlans] = useState<InstalmentPlan[]>([]);
  const [codOrders, setCodOrders] = useState<CodOrderRecord[]>([]);

  // New Instalment Plan form
  const [creatingPlan, setCreatingPlan] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [invoiceTotal, setInvoiceTotal] = useState<number | "">("");
  const [depositAmount, setDepositAmount] = useState<number | "">("");
  const [instalmentCount, setInstalmentCount] = useState(3);
  const [frequency, setFrequency] = useState<InstalmentFrequency>("monthly");
  const [firstDueDate, setFirstDueDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [payingPlanId, setPayingPlanId] = useState<string | null>(null);
  const [payInput, setPayInput] = useState<number | "">("");
  const [savingPay, setSavingPay] = useState(false);

  // New COD Order form
  const [creatingCod, setCreatingCod] = useState(false);
  const [codChannel, setCodChannel] = useState<CodChannel>("whatsapp");
  const [codName, setCodName] = useState("");
  const [codPhone, setCodPhone] = useState("");
  const [codAddress, setCodAddress] = useState("");
  const [codCourier, setCodCourier] = useState("");
  const [codTracking, setCodTracking] = useState("");
  const [codProductId, setCodProductId] = useState("");
  const [codQty, setCodQty] = useState(1);
  const [codDeliveryCharge, setCodDeliveryCharge] = useState<number | "">(350);
  const [restockingId, setRestockingId] = useState<string | null>(null);

  useEffect(() => {
    setPlans(readInstalmentPlans(orgKey));
    setCodOrders(readCodOrders(orgKey));
  }, [orgKey]);

  const persistPlans = (next: InstalmentPlan[]) => {
    setPlans(next);
    writeInstalmentPlans(orgKey, next);
  };
  const persistCod = (next: CodOrderRecord[]) => {
    setCodOrders(next);
    writeCodOrders(orgKey, next);
  };

  const codSummary = useMemo(() => summarizeCodOrders(codOrders), [codOrders]);
  const activeProducts = useMemo(() => (data?.products ?? []).filter((p) => p.active), [data?.products]);

  const handleCreatePlan = () => {
    const cust = (data?.customers ?? []).find((x) => x.id === customerId);
    const total = Number(invoiceTotal) || 0;
    if (!cust) {
      toast({ tone: "error", title: "Select a customer for the instalment plan." });
      return;
    }
    if (total <= 0) {
      toast({ tone: "error", title: "Enter an invoice total greater than zero." });
      return;
    }
    const built = buildInstalmentSchedule({
      invoiceTotal: total,
      depositAmount: Number(depositAmount) || 0,
      count: instalmentCount,
      firstDueDate,
      frequency,
    });
    const now = new Date().toISOString();
    const plan: InstalmentPlan = {
      id: newId(),
      planNo: createRefNo("INS"),
      orgId: orgKey,
      customerId: cust.id,
      customerName: cust.name,
      customerPhone: cust.phone,
      invoiceTotal: total,
      depositAmount: built.depositClamped,
      financedAmount: built.financedAmount,
      instalmentCount: built.schedule.length,
      frequency,
      schedule: built.schedule,
      status: built.financedAmount === 0 ? "completed" : "active",
      createdAt: now,
      updatedAt: now,
    };
    persistPlans([plan, ...plans]);
    setCreatingPlan(false);
    setCustomerId("");
    setInvoiceTotal("");
    setDepositAmount("");
    toast({ tone: "success", title: `Created instalment plan ${plan.planNo}` });
  };

  const handleRecordInstalmentPayment = async (plan: InstalmentPlan) => {
    const amount = Number(payInput) || 0;
    if (amount <= 0 || savingPay) return;
    setSavingPay(true);
    if (plan.customerId && org.isAuthenticated) {
      const res = await recordCustomerPaymentToCloud(
        plan.customerId,
        amount,
        "cash",
        `Instalment payment · ${plan.planNo}`,
      );
      if (!res.ok) {
        setSavingPay(false);
        toast({ tone: "error", title: res.error ?? "Could not post payment to customer ledger." });
        return;
      }
    }
    const { plan: updated, appliedAmount } = applyInstalmentPayment(
      plan,
      amount,
      new Date().toISOString(),
      "cash",
    );
    persistPlans(plans.map((p) => (p.id === updated.id ? updated : p)));
    setSavingPay(false);
    setPayingPlanId(null);
    setPayInput("");
    toast({ tone: "success", title: `Recorded ${formatLkrFixed(appliedAmount)} on ${plan.planNo}` });
  };

  const handleCreateCodOrder = () => {
    const product = activeProducts.find((p) => p.id === codProductId);
    if (!codName.trim() || !codPhone.trim() || !codAddress.trim() || !product) {
      toast({ tone: "error", title: "Enter customer name, phone, address, and select a product." });
      return;
    }
    const qty = Math.max(1, Number(codQty) || 1);
    const itemsCents = toMinorUnits(product.sellPrice * qty);
    const deliveryCents = Math.max(0, toMinorUnits(Number(codDeliveryCharge) || 0));
    const now = new Date().toISOString();
    const record: CodOrderRecord = {
      id: newId(),
      orderNo: createRefNo("COD"),
      orgId: orgKey,
      channel: codChannel,
      customerName: codName.trim(),
      customerPhone: codPhone.trim(),
      deliveryAddress: codAddress.trim(),
      courierName: codCourier.trim() || "Local Courier",
      trackingRef: codTracking.trim(),
      itemsTotal: fromMinorUnits(itemsCents),
      deliveryCharge: fromMinorUnits(deliveryCents),
      codAmount: fromMinorUnits(itemsCents + deliveryCents),
      status: "pending",
      courierSettled: false,
      items: [{ productId: product.id, productName: product.name, qty, unitPrice: product.sellPrice }],
      restockedOnReturn: false,
      createdAt: now,
      updatedAt: now,
    };
    persistCod([record, ...codOrders]);
    setCreatingCod(false);
    setCodName("");
    setCodPhone("");
    setCodAddress("");
    setCodTracking("");
    setCodProductId("");
    setCodQty(1);
    toast({ tone: "success", title: `Created COD order ${record.orderNo}` });
  };

  const handleRestockReturn = async (order: CodOrderRecord) => {
    if (!canRestockReturnedCod(order) || !canWrite || restockingId) return;
    setRestockingId(order.id);
    for (const item of order.items) {
      const res = await stockInToCloud(item.productId, item.qty, `COD Return Restock · ${order.orderNo}`);
      if (!res.ok) {
        setRestockingId(null);
        toast({ tone: "error", title: res.error ?? "Failed to restore stock." });
        return;
      }
    }
    persistCod(
      codOrders.map((o) =>
        o.id === order.id ? { ...o, restockedOnReturn: true, updatedAt: new Date().toISOString() } : o,
      ),
    );
    setRestockingId(null);
    toast({ tone: "success", title: `Restored returned inventory for ${order.orderNo}` });
  };

  return (
    <div className="space-y-4">
      <ProPageHeader
        eyebrow={c.eyebrow}
        title={c.title}
        description={c.description}
        actions={
          canWrite && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setTab("instalments");
                  setCreatingPlan((v) => !v);
                }}
                className="h-10 rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white hover:bg-teal-800"
              >
                + {c.newPlan}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab("cod");
                  setCreatingCod((v) => !v);
                }}
                className="h-10 rounded-xl border border-teal-300 bg-teal-50 px-3.5 text-xs font-bold text-teal-800 hover:bg-teal-100"
              >
                + {c.newCod}
              </button>
            </div>
          )
        }
      />

      <WriteDisabledHint />

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setTab("instalments")}
          className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
            tab === "instalments"
              ? "bg-teal-700 text-white"
              : "border border-slate-200 bg-white text-slate-600 hover:border-teal-300"
          }`}
        >
          {c.tabIns} ({plans.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("cod")}
          className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
            tab === "cod"
              ? "bg-teal-700 text-white"
              : "border border-slate-200 bg-white text-slate-600 hover:border-teal-300"
          }`}
        >
          {c.tabCod} ({codOrders.length})
        </button>
      </div>

      {/* Create Instalment Plan */}
      {creatingPlan && tab === "instalments" && (
        <section className="grid gap-3 rounded-2xl border border-teal-200 bg-teal-50/40 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block text-xs font-bold text-slate-700">
            Customer
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
            >
              <option value="">Select customer…</option>
              {(data?.customers ?? []).map((cust) => (
                <option key={cust.id} value={cust.id}>{cust.name}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-bold text-slate-700">
            Invoice Total (LKR)
            <input
              type="number"
              min={0}
              step="0.01"
              value={invoiceTotal}
              onChange={(e) => setInvoiceTotal(e.target.value === "" ? "" : Number(e.target.value))}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-right font-mono text-xs font-bold"
            />
          </label>
          <label className="block text-xs font-bold text-slate-700">
            Initial Deposit (LKR)
            <input
              type="number"
              min={0}
              step="0.01"
              value={depositAmount}
              onChange={(e) => setDepositAmount(e.target.value === "" ? "" : Number(e.target.value))}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-right font-mono text-xs font-bold"
            />
          </label>
          <label className="block text-xs font-bold text-slate-700">
            Instalments
            <input
              type="number"
              min={1}
              max={60}
              value={instalmentCount}
              onChange={(e) => setInstalmentCount(Math.max(1, Number(e.target.value) || 1))}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-right font-mono text-xs font-bold"
            />
          </label>
          <label className="block text-xs font-bold text-slate-700">
            Frequency
            <select
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as InstalmentFrequency)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
            >
              <option value="monthly">Monthly</option>
              <option value="biweekly">Bi-weekly</option>
              <option value="weekly">Weekly</option>
            </select>
          </label>
          <label className="block text-xs font-bold text-slate-700">
            First Due Date
            <input
              type="date"
              value={firstDueDate}
              onChange={(e) => setFirstDueDate(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
            />
          </label>
          <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-3">
            <button type="button" onClick={() => setCreatingPlan(false)} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600">
              Cancel
            </button>
            <button type="button" onClick={handleCreatePlan} className="h-9 rounded-lg bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800">
              Create Schedule
            </button>
          </div>
        </section>
      )}

      {/* TAB 1: Instalment Plans */}
      {tab === "instalments" && (
        <section className="space-y-3">
          {plans.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              No instalment plans created yet.
            </div>
          ) : (
            plans.map((plan) => {
              const sum = summarizeInstalmentPlan(plan);
              return (
                <article key={plan.id} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-extrabold text-slate-950">{plan.planNo}</span>
                        <ProBadge tone={plan.status === "completed" ? "emerald" : sum.overdueCount > 0 ? "amber" : "slate"}>
                          {plan.status === "completed" ? "Completed" : sum.overdueCount > 0 ? `${sum.overdueCount} Overdue` : "Active"}
                        </ProBadge>
                        <span className="text-xs font-bold text-slate-800">{plan.customerName}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        Invoiced: <strong className="font-mono">{formatLkrFixed(sum.invoicedTotal)}</strong>
                        {" · "}Collected Cash: <strong className="font-mono text-emerald-700">{formatLkrFixed(sum.collectedCash)}</strong>
                        {" · "}Remaining: <strong className="font-mono text-amber-800">{formatLkrFixed(sum.remainingBalance)}</strong>
                        {sum.nextDueDate && ` · Next due: ${sum.nextDueDate}`}
                      </p>
                    </div>
                    {canWrite && sum.remainingBalance > 0 && (
                      <div className="flex items-center gap-2">
                        {payingPlanId === plan.id ? (
                          <>
                            <input
                              type="number"
                              min={0.01}
                              step="0.01"
                              placeholder="Amount"
                              value={payInput}
                              onChange={(e) => setPayInput(e.target.value === "" ? "" : Number(e.target.value))}
                              className="h-8 w-28 rounded-lg border border-slate-300 px-2 text-right font-mono text-xs font-bold"
                            />
                            <button
                              type="button"
                              disabled={savingPay}
                              onClick={() => void handleRecordInstalmentPayment(plan)}
                              className="h-8 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white"
                            >
                              Save
                            </button>
                            <button type="button" onClick={() => setPayingPlanId(null)} className="text-xs font-bold text-slate-500">
                              ×
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setPayingPlanId(plan.id);
                              setPayInput(plan.schedule.find((s) => s.amountPaid < s.amountDue)?.amountDue ?? sum.remainingBalance);
                            }}
                            className="h-8 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
                          >
                            {c.recordPay}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                    {plan.schedule.map((item) => {
                      const paidFull = toMinorUnits(item.amountPaid) >= toMinorUnits(item.amountDue);
                      return (
                        <div
                          key={item.index}
                          className={`rounded-xl border px-3 py-2 text-xs ${
                            paidFull ? "border-emerald-200 bg-emerald-50/50" : "border-slate-200 bg-slate-50/50"
                          }`}
                        >
                          <div className="flex justify-between font-bold text-slate-800">
                            <span>#{item.index} · {item.dueDate}</span>
                            <span className="font-mono">{formatLkrFixed(item.amountDue)}</span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            Paid: <strong className="font-mono text-slate-800">{formatLkrFixed(item.amountPaid)}</strong>
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}

      {/* Create COD Order */}
      {creatingCod && tab === "cod" && (
        <section className="grid gap-3 rounded-2xl border border-teal-200 bg-teal-50/40 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <select value={codChannel} onChange={(e) => setCodChannel(e.target.value as CodChannel)} className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold">
            <option value="whatsapp">WhatsApp</option>
            <option value="website">Website</option>
            <option value="marketplace">Marketplace</option>
            <option value="manual">Manual</option>
          </select>
          <input value={codName} onChange={(e) => setCodName(e.target.value)} placeholder="Customer name" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold" />
          <input value={codPhone} onChange={(e) => setCodPhone(e.target.value)} placeholder="Phone (07X...)" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold" />
          <input value={codAddress} onChange={(e) => setCodAddress(e.target.value)} placeholder="Delivery address" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold" />
          <select value={codProductId} onChange={(e) => setCodProductId(e.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold">
            <option value="">Select product…</option>
            {activeProducts.map((p) => (
              <option key={p.id} value={p.id}>{p.name} — {formatLkrFixed(p.sellPrice)}</option>
            ))}
          </select>
          <input type="number" min={1} value={codQty} onChange={(e) => setCodQty(Math.max(1, Number(e.target.value) || 1))} placeholder="Qty" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-right font-mono text-xs font-bold" />
          <input value={codCourier} onChange={(e) => setCodCourier(e.target.value)} placeholder="Courier (e.g. PromptX)" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold" />
          <div className="flex gap-2">
            <input value={codTracking} onChange={(e) => setCodTracking(e.target.value)} placeholder="Tracking #" className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold" />
            <input type="number" min={0} value={codDeliveryCharge} onChange={(e) => setCodDeliveryCharge(e.target.value === "" ? "" : Number(e.target.value))} placeholder="Deliv Rs." className="h-9 w-24 rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-xs font-bold" />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-4">
            <button type="button" onClick={() => setCreatingCod(false)} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600">Cancel</button>
            <button type="button" onClick={handleCreateCodOrder} className="h-9 rounded-lg bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800">Save COD Order</button>
          </div>
        </section>
      )}

      {/* TAB 2: Online Orders & COD */}
      {tab === "cod" && (
        <section className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="text-[11px] font-bold uppercase text-slate-500">Pending / Dispatched</p>
              <p className="mt-1 font-mono text-lg font-extrabold text-slate-950">
                {codSummary.pendingCount} / {codSummary.dispatchedCount}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
              <p className="text-[11px] font-bold uppercase text-amber-800">Unsettled Courier COD</p>
              <p className="mt-1 font-mono text-lg font-extrabold text-amber-950">
                {formatLkrFixed(codSummary.deliveredUnsettledCod)}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
              <p className="text-[11px] font-bold uppercase text-emerald-800">Settled COD Cash</p>
              <p className="mt-1 font-mono text-lg font-extrabold text-emerald-950">
                {formatLkrFixed(codSummary.settledCod)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="text-[11px] font-bold uppercase text-slate-500">Returned / Failed</p>
              <p className="mt-1 font-mono text-lg font-extrabold text-slate-900">{codSummary.returnedCount}</p>
            </div>
          </div>

          {codOrders.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              No online or COD orders yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {codOrders.map((order) => (
                <article key={order.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-extrabold text-slate-950">{order.orderNo}</span>
                      <ProBadge tone={order.status === "delivered" ? "emerald" : order.status === "returned" || order.status === "failed" ? "amber" : "slate"}>
                        {order.status}
                      </ProBadge>
                      <ProBadge tone="slate">{order.channel}</ProBadge>
                      {order.courierSettled && <ProBadge tone="emerald">COD Settled</ProBadge>}
                      {order.restockedOnReturn && <ProBadge tone="emerald">Restocked</ProBadge>}
                    </div>
                    <p className="mt-1 text-xs font-bold text-slate-900">
                      {order.customerName} · {order.customerPhone} · {order.deliveryAddress}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {order.courierName}{order.trackingRef ? ` (${order.trackingRef})` : ""} · COD:{" "}
                      <strong className="font-mono text-slate-950">{formatLkrFixed(order.codAmount)}</strong>
                    </p>
                  </div>
                  {canWrite && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        aria-label={`Status for ${order.orderNo}`}
                        value={order.status}
                        onChange={(e) =>
                          persistCod(
                            codOrders.map((o) =>
                              o.id === order.id ? { ...o, status: e.target.value as CodOrderStatus, updatedAt: new Date().toISOString() } : o,
                            ),
                          )
                        }
                        className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold"
                      >
                        <option value="pending">Pending</option>
                        <option value="dispatched">Dispatched</option>
                        <option value="delivered">Delivered</option>
                        <option value="failed">Failed</option>
                        <option value="returned">Returned</option>
                      </select>
                      {order.status === "delivered" && !order.courierSettled && (
                        <button
                          type="button"
                          onClick={() =>
                            persistCod(
                              codOrders.map((o) =>
                                o.id === order.id
                                  ? { ...o, courierSettled: true, courierSettledAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
                                  : o,
                              ),
                            )
                          }
                          className="h-8 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800"
                        >
                          {c.markSettled}
                        </button>
                      )}
                      {canRestockReturnedCod(order) && (
                        <button
                          type="button"
                          disabled={restockingId === order.id}
                          onClick={() => void handleRestockReturn(order)}
                          className="h-8 rounded-lg border border-teal-300 bg-teal-50 px-3 text-xs font-bold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
                        >
                          {c.restock}
                        </button>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
