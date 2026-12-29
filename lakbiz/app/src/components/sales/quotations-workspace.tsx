"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ProBadge, ProPageHeader } from "@/components/ui/pro-shell";
import { useToast } from "@/components/ui/toast";
import { WriteDisabledHint } from "@/components/write-disabled-hint";
import { printHtmlDocument } from "@/lib/barcode-labels";
import { formatLkrFixed, newId } from "@/lib/format";
import { useLocale } from "@/lib/i18n/locale-provider";
import { buildQuoteTextFromLines, whatsappShareUrl } from "@/lib/invoice";
import { productSellingUnit } from "@/lib/product-units";
import {
  buildPosDraftFromDocument,
  buildPrintableQuotationHtml,
  computeDocumentTotals,
  convertQuotationToSalesOrder,
  createDocumentNo,
  createQuotationRevision,
  deriveSalesOrderFulfillmentStatus,
  effectiveQuotationStatus,
  readQuotations,
  readSalesOrders,
  writeQuotations,
  writeSalesOrders,
  type QuotationLine,
  type QuotationRecord,
  type SalesOrderRecord,
} from "@/lib/quotations";
import { useAppStore } from "@/lib/store/use-app-store";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { useWriteAccess } from "@/lib/subscription/use-can-write";
import { saveSaleDraft } from "@/lib/supabase/sale-drafts";

type Tab = "quotations" | "orders";

function copyFor(locale: string) {
  if (locale === "si") {
    return {
      eyebrow: "මිල ගණන් සහ විකුණුම් ඇණවුම්",
      title: "මිල ගණන් සහ ඇණවුම්",
      description: "වෘත්තීය මිල ගණන් (Quotations) සාදන්න, WhatsApp/PDF බෙදාගන්න, ඇණවුම් බවට පත් කර POS බිල්පත් වෙත යවන්න.",
      tabQuotes: "මිල ගණන් (Quotations)",
      tabOrders: "විකුණුම් ඇණවුම් (Orders)",
      newQuote: "නව මිල ගණනක්",
      convertOrder: "ඇණවුමක් කරන්න",
      sendToPos: "POS ඉන්වොයිසියට",
      printPdf: "PDF මුද්‍රණය",
      whatsapp: "WhatsApp",
      revise: "නව සංස්කරණය",
      noQuotes: "තවම මිල ගණන් නැත.",
      noOrders: "තවම විකුණුම් ඇණවුම් නැත.",
    };
  }
  if (locale === "ta") {
    return {
      eyebrow: "விலைப்புள்ளிகள் & விற்பனை ஆர்டர்கள்",
      title: "விலைப்புள்ளிகள் & ஆர்டர்கள்",
      description: "விலைப்புள்ளிகளை (Quotations) உருவாக்கவும், PDF/WhatsApp பகிரவும், ஆர்டராக மாற்றி POS பில்லிங்கிற்கு அனுப்பவும்.",
      tabQuotes: "விலைப்புள்ளிகள்",
      tabOrders: "விற்பனை ஆர்டர்கள்",
      newQuote: "புதிய விலைப்புள்ளி",
      convertOrder: "ஆர்டராக மாற்று",
      sendToPos: "POS பில்லிற்கு அனுப்பு",
      printPdf: "PDF அச்சு",
      whatsapp: "WhatsApp",
      revise: "புதிய திருத்தம்",
      noQuotes: "இன்னும் விலைப்புள்ளிகள் இல்லை.",
      noOrders: "இன்னும் விற்பனை ஆர்டர்கள் இல்லை.",
    };
  }
  return {
    eyebrow: "Pre-sale quotations & order fulfillment",
    title: "Quotations & Sales Orders",
    description: "Create versioned quotations, share PDF/WhatsApp quotes, track sales order fulfillment, and hand off directly to POS checkout.",
    tabQuotes: "Quotations",
    tabOrders: "Sales Orders",
    newQuote: "New quotation",
    convertOrder: "Convert to Order",
    sendToPos: "Send to POS",
    printPdf: "Print / PDF",
    whatsapp: "WhatsApp",
    revise: "Revise",
    noQuotes: "No quotations yet.",
    noOrders: "No sales orders yet.",
  };
}

export function QuotationsWorkspace() {
  const router = useRouter();
  const { data } = useAppStore();
  const { org } = useSubscription();
  const { canWrite } = useWriteAccess();
  const { t, locale } = useLocale();
  const { toast } = useToast();
  const c = copyFor(locale);
  const orgKey = org.id ?? "demo";

  const [tab, setTab] = useState<Tab>("quotations");
  const [quotes, setQuotes] = useState<QuotationRecord[]>([]);
  const [orders, setOrders] = useState<SalesOrderRecord[]>([]);
  const [creating, setCreating] = useState(false);

  // Composer state
  const [customerId, setCustomerId] = useState("");
  const [walkInName, setWalkInName] = useState("");
  const [walkInPhone, setWalkInPhone] = useState("");
  const [validUntil, setValidUntil] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [notes, setNotes] = useState("");
  const [discount, setDiscount] = useState<number | "">("");
  const [draftLines, setDraftLines] = useState<QuotationLine[]>([]);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [handingOffId, setHandingOffId] = useState<string | null>(null);

  useEffect(() => {
    setQuotes(readQuotations(orgKey));
    setOrders(readSalesOrders(orgKey));
  }, [orgKey]);

  const persistQuotes = (next: QuotationRecord[]) => {
    setQuotes(next);
    writeQuotations(orgKey, next);
  };
  const persistOrders = (next: SalesOrderRecord[]) => {
    setOrders(next);
    writeSalesOrders(orgKey, next);
  };

  const activeProducts = useMemo(
    () => (data?.products ?? []).filter((p) => p.active),
    [data?.products],
  );
  const selectedCustomer = useMemo(
    () => (data?.customers ?? []).find((cust) => cust.id === customerId),
    [data?.customers, customerId],
  );

  const totals = useMemo(
    () => computeDocumentTotals(draftLines, Number(discount) || 0, Boolean(data?.business.vatRegistered)),
    [draftLines, discount, data?.business.vatRegistered],
  );

  const addProductLine = () => {
    const product = activeProducts.find((p) => p.id === selectedProductId);
    if (!product) return;
    setDraftLines((cur) => {
      const existing = cur.find((l) => l.productId === product.id);
      if (existing) {
        return cur.map((l) => (l.productId === product.id ? { ...l, qty: l.qty + 1 } : l));
      }
      return [
        ...cur,
        {
          productId: product.id,
          productName: product.name,
          sku: product.sku || undefined,
          unit: productSellingUnit(product),
          qty: 1,
          unitPrice: product.sellPrice,
        },
      ];
    });
    setSelectedProductId("");
  };

  const handleSaveQuotation = () => {
    if (draftLines.length === 0) {
      toast({ tone: "error", title: "Add at least one product to the quotation." });
      return;
    }
    const now = new Date().toISOString();
    const record: QuotationRecord = {
      id: newId(),
      quoteNo: createDocumentNo("QT"),
      revision: 1,
      orgId: orgKey,
      customerId: selectedCustomer?.id,
      customerName: selectedCustomer?.name ?? (walkInName.trim() || "Walk-in Customer"),
      customerPhone: selectedCustomer?.phone ?? (walkInPhone.trim() || undefined),
      validUntil,
      status: "draft",
      notes: notes.trim(),
      lines: draftLines,
      discount: totals.discountClamped,
      subtotal: totals.subtotal,
      vatAmount: totals.vatAmount,
      total: totals.total,
      createdAt: now,
      updatedAt: now,
    };
    persistQuotes([record, ...quotes]);
    setCreating(false);
    setDraftLines([]);
    setCustomerId("");
    setWalkInName("");
    setWalkInPhone("");
    setNotes("");
    setDiscount("");
    toast({ tone: "success", title: `Quotation ${record.quoteNo} saved.` });
  };

  const handleConvertToOrder = (quote: QuotationRecord) => {
    const order = convertQuotationToSalesOrder(quote);
    persistOrders([order, ...orders]);
    persistQuotes(
      quotes.map((q) =>
        q.id === quote.id
          ? { ...q, status: "converted", convertedOrderId: order.id, updatedAt: new Date().toISOString() }
          : q,
      ),
    );
    setTab("orders");
    toast({ tone: "success", title: `Converted ${quote.quoteNo} → ${order.orderNo}` });
  };

  const handleSendToPos = async (doc: QuotationRecord | SalesOrderRecord, kind: "quote" | "order") => {
    if (!canWrite || handingOffId) return;
    setHandingOffId(doc.id);
    const payload = buildPosDraftFromDocument(doc);
    const label = `${"quoteNo" in doc ? doc.quoteNo : doc.orderNo} · ${doc.customerName}`;
    if (org.id && org.isAuthenticated) {
      const saved = await saveSaleDraft(org.id, null, label, payload).catch(() => ({ ok: false as const }));
      if (saved.ok) {
        if (kind === "quote") {
          persistQuotes(
            quotes.map((q) => (q.id === doc.id ? { ...q, status: "converted", updatedAt: new Date().toISOString() } : q)),
          );
        } else {
          persistOrders(
            orders.map((o) => (o.id === doc.id ? { ...o, status: "invoiced", updatedAt: new Date().toISOString() } : o)),
          );
        }
        setHandingOffId(null);
        toast({ tone: "success", title: `Sent ${label} to POS Held Bills. Open Recall Bill in POS to complete payment.` });
        router.push("/sales");
        return;
      }
    }
    setHandingOffId(null);
    toast({ tone: "error", title: "Sign in online to transfer this document directly into POS Held Bills." });
  };

  return (
    <div className="space-y-4">
      <ProPageHeader
        eyebrow={c.eyebrow}
        title={c.title}
        description={c.description}
        actions={
          canWrite && (
            <button
              type="button"
              onClick={() => {
                setTab("quotations");
                setCreating((v) => !v);
              }}
              className="h-10 rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white hover:bg-teal-800"
            >
              + {c.newQuote}
            </button>
          )
        }
      />

      <WriteDisabledHint />

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setTab("quotations")}
          className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
            tab === "quotations"
              ? "bg-teal-700 text-white"
              : "border border-slate-200 bg-white text-slate-600 hover:border-teal-300"
          }`}
        >
          {c.tabQuotes} ({quotes.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("orders")}
          className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
            tab === "orders"
              ? "bg-teal-700 text-white"
              : "border border-slate-200 bg-white text-slate-600 hover:border-teal-300"
          }`}
        >
          {c.tabOrders} ({orders.length})
        </button>
      </div>

      {/* Quotation Composer */}
      {creating && (
        <section className="space-y-3 rounded-2xl border border-teal-200 bg-teal-50/40 p-4 shadow-sm">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-xs font-bold text-slate-700">
              Customer
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
              >
                <option value="">Walk-in Customer</option>
                {(data?.customers ?? []).map((cust) => (
                  <option key={cust.id} value={cust.id}>
                    {cust.name}
                  </option>
                ))}
              </select>
            </label>
            {!customerId && (
              <>
                <label className="block text-xs font-bold text-slate-700">
                  Name
                  <input
                    value={walkInName}
                    onChange={(e) => setWalkInName(e.target.value)}
                    placeholder="Customer name"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
                  />
                </label>
                <label className="block text-xs font-bold text-slate-700">
                  Phone
                  <input
                    value={walkInPhone}
                    onChange={(e) => setWalkInPhone(e.target.value)}
                    placeholder="07X XXX XXXX"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
                  />
                </label>
              </>
            )}
            <label className="block text-xs font-bold text-slate-700">
              Valid until
              <input
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              className="h-9 min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
            >
              <option value="">Select product to add…</option>
              {activeProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatLkrFixed(p.sellPrice)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={addProductLine}
              className="h-9 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
            >
              + Add item
            </button>
          </div>

          {draftLines.length > 0 && (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {draftLines.map((line, idx) => (
                <div key={line.productId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                  <span className="min-w-[160px] flex-1 font-bold text-slate-900">{line.productName}</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0.001}
                      step="any"
                      value={line.qty}
                      onChange={(e) =>
                        setDraftLines((cur) =>
                          cur.map((r, i) => (i === idx ? { ...r, qty: Math.max(0.001, Number(e.target.value) || 0) } : r)),
                        )
                      }
                      className="h-8 w-16 rounded-lg border border-slate-200 px-2 text-right font-mono font-bold"
                    />
                    <span className="text-slate-400">×</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={line.unitPrice}
                      onChange={(e) =>
                        setDraftLines((cur) =>
                          cur.map((r, i) => (i === idx ? { ...r, unitPrice: Math.max(0, Number(e.target.value) || 0) } : r)),
                        )
                      }
                      className="h-8 w-24 rounded-lg border border-slate-200 px-2 text-right font-mono font-bold"
                    />
                    <span className="min-w-[85px] text-right font-mono font-extrabold text-slate-950">
                      {formatLkrFixed(line.qty * line.unitPrice)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDraftLines((cur) => cur.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Terms / delivery notes"
                className="h-9 w-64 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold"
              />
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                Discount:
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value === "" ? "" : Math.max(0, Number(e.target.value)))}
                  placeholder="0.00"
                  className="h-9 w-24 rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-xs font-bold"
                />
              </label>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-sm font-extrabold text-slate-950">
                Total: {formatLkrFixed(totals.total)}
              </span>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveQuotation}
                className="h-9 rounded-lg bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800"
              >
                Save Quotation
              </button>
            </div>
          </div>
        </section>
      )}

      {/* TAB 1: Quotations List */}
      {tab === "quotations" && (
        <section className="space-y-2.5">
          {quotes.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              {c.noQuotes}
            </div>
          ) : (
            quotes.map((quote) => {
              const status = effectiveQuotationStatus(quote);
              const quoteText = data
                ? buildQuoteTextFromLines(
                    quote.lines.map((l) => ({ productName: l.productName, qty: l.qty, unitPrice: l.unitPrice })),
                    quote.total,
                    data.business,
                    { customerName: quote.customerName, discount: quote.discount, t },
                  )
                : "";
              const waUrl = whatsappShareUrl(quoteText, quote.customerPhone);
              return (
                <article key={quote.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-extrabold text-slate-950">{quote.quoteNo}</span>
                        <ProBadge
                          tone={
                            status === "accepted" || status === "converted"
                              ? "emerald"
                              : status === "rejected" || status === "expired"
                                ? "amber"
                                : "slate"
                          }
                        >
                          {status}
                        </ProBadge>
                        <span className="text-xs font-bold text-slate-800">{quote.customerName}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {quote.lines.length} items · Valid until {quote.validUntil} · Total:{" "}
                        <strong className="font-mono text-slate-950">{formatLkrFixed(quote.total)}</strong>
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {data && (
                        <button
                          type="button"
                          onClick={() => printHtmlDocument(buildPrintableQuotationHtml(quote, data.business))}
                          className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                        >
                          {c.printPdf}
                        </button>
                      )}
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                      >
                        {c.whatsapp}
                      </a>
                      {canWrite && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const rev = createQuotationRevision(quote);
                              persistQuotes([rev, ...quotes]);
                              toast({ tone: "success", title: `Created ${rev.quoteNo}` });
                            }}
                            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                          >
                            {c.revise}
                          </button>
                          {status !== "converted" && status !== "rejected" && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleConvertToOrder(quote)}
                                className="h-8 rounded-lg border border-teal-300 bg-teal-50 px-2.5 text-xs font-bold text-teal-800 hover:bg-teal-100"
                              >
                                {c.convertOrder}
                              </button>
                              <button
                                type="button"
                                disabled={handingOffId === quote.id}
                                onClick={() => void handleSendToPos(quote, "quote")}
                                className="h-8 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                              >
                                {c.sendToPos}
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}

      {/* TAB 2: Sales Orders List */}
      {tab === "orders" && (
        <section className="space-y-2.5">
          {orders.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              {c.noOrders}
            </div>
          ) : (
            orders.map((order) => (
              <article key={order.id} className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-extrabold text-slate-950">{order.orderNo}</span>
                      <ProBadge
                        tone={
                          order.status === "invoiced" || order.status === "delivered"
                            ? "emerald"
                            : order.status === "cancelled"
                              ? "slate"
                              : "amber"
                        }
                      >
                        {order.status.replace("_", " ")}
                      </ProBadge>
                      <span className="text-xs font-bold text-slate-800">{order.customerName}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Total: <strong className="font-mono text-slate-950">{formatLkrFixed(order.total)}</strong>
                    </p>
                  </div>
                  {canWrite && order.status !== "invoiced" && order.status !== "cancelled" && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        disabled={handingOffId === order.id}
                        onClick={() => void handleSendToPos(order, "order")}
                        className="h-8 rounded-lg bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        {c.sendToPos}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          persistOrders(
                            orders.map((o) =>
                              o.id === order.id ? { ...o, status: "cancelled", updatedAt: new Date().toISOString() } : o,
                            ),
                          )
                        }
                        className="h-8 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-xs font-bold text-rose-700"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-100 text-xs">
                  {order.lines.map((line) => (
                    <div key={line.productId} className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <span className="font-semibold text-slate-800">{line.productName}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-slate-500">Delivered:</span>
                        <input
                          type="number"
                          min={0}
                          max={line.qty}
                          step="any"
                          disabled={!canWrite || order.status === "invoiced" || order.status === "cancelled"}
                          value={line.qtyDelivered}
                          onChange={(e) => {
                            const nextDelivered = Math.max(0, Math.min(line.qty, Number(e.target.value) || 0));
                            persistOrders(
                              orders.map((o) => {
                                if (o.id !== order.id) return o;
                                const nextLines = o.lines.map((l) =>
                                  l.productId === line.productId ? { ...l, qtyDelivered: nextDelivered } : l,
                                );
                                return {
                                  ...o,
                                  lines: nextLines,
                                  status: deriveSalesOrderFulfillmentStatus({ ...o, lines: nextLines }),
                                  updatedAt: new Date().toISOString(),
                                };
                              }),
                            );
                          }}
                          className="h-7 w-16 rounded border border-slate-200 px-1.5 text-right font-mono font-bold"
                        />
                        <span className="font-mono text-slate-500">/ {line.qty} {line.unit}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            ))
          )}
        </section>
      )}
    </div>
  );
}
