import { escapeHtml, formatLabelPrice } from "@/lib/barcode-labels";
import { fromMinorUnits, newId, toMinorUnits } from "@/lib/format";
import type { BusinessInfo } from "@/lib/invoice";
import type { SaleDraftPayload } from "@/lib/supabase/sale-drafts";
import { splitInclusiveTotal } from "@/lib/vat";

export type QuotationStatus =
  | "draft"
  | "sent"
  | "accepted"
  | "rejected"
  | "expired"
  | "converted";

export type SalesOrderStatus =
  | "draft"
  | "confirmed"
  | "partially_fulfilled"
  | "delivered"
  | "invoiced"
  | "cancelled";

export interface QuotationLine {
  productId: string;
  productName: string;
  sku?: string;
  unit: string;
  qty: number;
  unitPrice: number;
}

export interface QuotationRecord {
  id: string;
  quoteNo: string;
  revision: number;
  orgId: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  validUntil: string;
  status: QuotationStatus;
  notes: string;
  lines: QuotationLine[];
  discount: number;
  subtotal: number;
  vatAmount: number;
  total: number;
  createdAt: string;
  updatedAt: string;
  convertedOrderId?: string;
}

export interface SalesOrderLine extends QuotationLine {
  qtyDelivered: number;
}

export interface SalesOrderRecord {
  id: string;
  orderNo: string;
  orgId: string;
  sourceQuotationId?: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  deliveryAddress: string;
  status: SalesOrderStatus;
  notes: string;
  lines: SalesOrderLine[];
  discount: number;
  subtotal: number;
  vatAmount: number;
  total: number;
  createdAt: string;
  updatedAt: string;
}

export function createDocumentNo(prefix: "QT" | "SO", date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const suffix = String(Math.floor(100 + Math.random() * 900));
  return `${prefix}-${y}${m}${d}-${suffix}`;
}

export function computeDocumentTotals(
  lines: Array<{ qty: number; unitPrice: number }>,
  discount: number,
  vatRegistered: boolean,
): { subtotal: number; discountClamped: number; vatAmount: number; total: number } {
  const grossCents = lines.reduce(
    (sum, line) => sum + Math.max(0, toMinorUnits((Number(line.qty) || 0) * (Number(line.unitPrice) || 0))),
    0,
  );
  const discountCents = Math.min(grossCents, Math.max(0, toMinorUnits(Number(discount) || 0)));
  const netCents = Math.max(0, grossCents - discountCents);
  const total = fromMinorUnits(netCents);
  const vatAmount = vatRegistered ? splitInclusiveTotal(total).vat : 0;
  return {
    subtotal: fromMinorUnits(grossCents),
    discountClamped: fromMinorUnits(discountCents),
    vatAmount,
    total,
  };
}

export function effectiveQuotationStatus(
  quote: Pick<QuotationRecord, "status" | "validUntil">,
  todayIso = new Date().toISOString().slice(0, 10),
): QuotationStatus {
  if (
    (quote.status === "draft" || quote.status === "sent") &&
    quote.validUntil &&
    quote.validUntil < todayIso
  ) {
    return "expired";
  }
  return quote.status;
}

export function createQuotationRevision(
  quote: QuotationRecord,
  nowIso = new Date().toISOString(),
): QuotationRecord {
  const nextRevision = quote.revision + 1;
  const baseNo = quote.quoteNo.replace(/-R\d+$/, "");
  return {
    ...quote,
    id: newId(),
    quoteNo: `${baseNo}-R${nextRevision}`,
    revision: nextRevision,
    status: "draft",
    convertedOrderId: undefined,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function convertQuotationToSalesOrder(
  quote: QuotationRecord,
  nowIso = new Date().toISOString(),
): SalesOrderRecord {
  return {
    id: newId(),
    orderNo: createDocumentNo("SO", new Date(nowIso)),
    orgId: quote.orgId,
    sourceQuotationId: quote.id,
    customerId: quote.customerId,
    customerName: quote.customerName,
    customerPhone: quote.customerPhone,
    deliveryAddress: "",
    status: "confirmed",
    notes: quote.notes,
    lines: quote.lines.map((line) => ({ ...line, qtyDelivered: 0 })),
    discount: quote.discount,
    subtotal: quote.subtotal,
    vatAmount: quote.vatAmount,
    total: quote.total,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function deriveSalesOrderFulfillmentStatus(
  order: Pick<SalesOrderRecord, "status" | "lines">,
): SalesOrderStatus {
  if (order.status === "cancelled" || order.status === "invoiced") return order.status;
  const totalOrdered = order.lines.reduce((s, l) => s + Math.max(0, l.qty), 0);
  const totalDelivered = order.lines.reduce((s, l) => s + Math.max(0, Math.min(l.qty, l.qtyDelivered)), 0);
  if (totalOrdered > 0 && totalDelivered >= totalOrdered - 0.0005) return "delivered";
  if (totalDelivered > 0) return "partially_fulfilled";
  return order.status;
}

/**
 * Converts a Quotation or Sales Order into a POS Held Bill payload so items,
 * quantities, prices, discount and customer transfer directly into POS checkout
 * without double entry or premature revenue posting.
 */
export function buildPosDraftFromDocument(
  doc: Pick<QuotationRecord, "lines" | "discount" | "total" | "customerId" | "customerName" | "customerPhone">,
): SaleDraftPayload {
  const cart: Record<string, number> = {};
  const priceOverrides: Record<string, number> = {};
  for (const line of doc.lines) {
    if (line.qty <= 0) continue;
    cart[line.productId] = Math.round(((cart[line.productId] ?? 0) + line.qty) * 1000) / 1000;
    priceOverrides[line.productId] = line.unitPrice;
  }
  return {
    cart,
    priceOverrides,
    inventoryStates: {},
    discount: doc.discount,
    cashReceived: "",
    payment: "cash",
    splitPayment: false,
    secondaryPayment: "card",
    secondaryAmount: "",
    customerId: doc.customerId ?? "",
    walkInName: doc.customerId ? "" : doc.customerName,
    walkInPhone: doc.customerId ? "" : doc.customerPhone ?? "",
    chequeNo: "",
    chequeBank: "",
    chequeDate: new Date().toISOString().slice(0, 10),
    postDated: false,
    pendingSaleId: null,
    snapshotTotal: doc.total,
  };
}

export function buildPrintableQuotationHtml(
  quote: QuotationRecord,
  business: BusinessInfo,
): string {
  const rows = quote.lines
    .map(
      (l, i) => `<tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(l.productName)}${l.sku ? ` <span class="muted">(${escapeHtml(l.sku)})</span>` : ""}</td>
        <td class="num">${l.qty} ${escapeHtml(l.unit)}</td>
        <td class="num">${escapeHtml(formatLabelPrice(l.unitPrice, "Rs."))}</td>
        <td class="num">${escapeHtml(formatLabelPrice(l.qty * l.unitPrice, "Rs."))}</td>
      </tr>`,
    )
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(quote.quoteNo)}</title>
  <style>
    body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:18mm;font-size:12px}
    .hdr{display:flex;justify-content:space-between;border-bottom:2px solid #0f766e;padding-bottom:10px;margin-bottom:14px}
    h1{margin:0;font-size:20px;color:#0f766e}
    .muted{color:#64748b;font-size:11px}
    table{width:100%;border-collapse:collapse;margin-top:12px}
    th,td{border-bottom:1px solid #e2e8f0;padding:7px 6px;text-align:left}
    th{background:#f8fafc;font-size:11px;text-transform:uppercase;color:#475569}
    .num{text-align:right;font-family:"Courier New",monospace}
    .totals{margin-top:14px;margin-left:auto;width:260px}
    .totals div{display:flex;justify-content:space-between;padding:4px 0}
    .grand{border-top:2px solid #0f172a;font-weight:700;font-size:14px;padding-top:6px}
    .note{margin-top:16px;padding:10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px}
    .disclaimer{margin-top:22px;font-size:10px;color:#64748b;text-align:center}
  </style></head><body>
  <div class="hdr">
    <div>
      <h1>${escapeHtml(business.name || "LakBiz")}</h1>
      <div class="muted">${escapeHtml(business.address || "")} ${business.phone ? `· ${escapeHtml(business.phone)}` : ""}</div>
    </div>
    <div style="text-align:right">
      <div style="font-size:16px;font-weight:700">QUOTATION</div>
      <div><strong>${escapeHtml(quote.quoteNo)}</strong></div>
      <div class="muted">Valid until: ${escapeHtml(quote.validUntil)}</div>
    </div>
  </div>
  <div><strong>Prepared for:</strong> ${escapeHtml(quote.customerName || "Walk-in Customer")}${quote.customerPhone ? ` · ${escapeHtml(quote.customerPhone)}` : ""}</div>
  <table>
    <thead><tr><th>#</th><th>Item</th><th class="num">Qty</th><th class="num">Unit Price</th><th class="num">Total</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="totals">
    <div><span>Subtotal</span><span class="num">${escapeHtml(formatLabelPrice(quote.subtotal, "Rs."))}</span></div>
    ${quote.discount > 0 ? `<div><span>Discount</span><span class="num">-${escapeHtml(formatLabelPrice(quote.discount, "Rs."))}</span></div>` : ""}
    ${quote.vatAmount > 0 ? `<div><span>Included VAT</span><span class="num">${escapeHtml(formatLabelPrice(quote.vatAmount, "Rs."))}</span></div>` : ""}
    <div class="grand"><span>Total</span><span class="num">${escapeHtml(formatLabelPrice(quote.total, "Rs."))}</span></div>
  </div>
  ${quote.notes ? `<div class="note"><strong>Notes:</strong> ${escapeHtml(quote.notes)}</div>` : ""}
  <div class="disclaimer">This is a quotation, not a tax invoice or payment receipt. Prices and stock are subject to confirmation.</div>
  </body></html>`;
}

function quotesKey(orgId: string) {
  return `lakbiz-quotations:${orgId || "default"}`;
}
function ordersKey(orgId: string) {
  return `lakbiz-sales-orders:${orgId || "default"}`;
}

export function readQuotations(orgId: string): QuotationRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(quotesKey(orgId));
    return raw ? (JSON.parse(raw) as QuotationRecord[]) : [];
  } catch {
    return [];
  }
}

export function writeQuotations(orgId: string, list: QuotationRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(quotesKey(orgId), JSON.stringify(list.slice(0, 100)));
  } catch {
    // ignore
  }
}

export function readSalesOrders(orgId: string): SalesOrderRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ordersKey(orgId));
    return raw ? (JSON.parse(raw) as SalesOrderRecord[]) : [];
  } catch {
    return [];
  }
}

export function writeSalesOrders(orgId: string, list: SalesOrderRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ordersKey(orgId), JSON.stringify(list.slice(0, 100)));
  } catch {
    // ignore
  }
}
