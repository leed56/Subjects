import { describe, expect, it } from "vitest";
import {
  buildPosDraftFromDocument,
  buildPrintableQuotationHtml,
  computeDocumentTotals,
  convertQuotationToSalesOrder,
  createQuotationRevision,
  deriveSalesOrderFulfillmentStatus,
  effectiveQuotationStatus,
  type QuotationRecord,
} from "./quotations";

const sampleQuote: QuotationRecord = {
  id: "qt-1",
  quoteNo: "QT-20261229-101",
  revision: 1,
  orgId: "org-1",
  customerId: "cust-1",
  customerName: "Jami Traders",
  customerPhone: "0771234567",
  validUntil: "2026-12-31",
  status: "sent",
  notes: "Valid for 7 days",
  lines: [
    { productId: "p1", productName: "Samba Rice", sku: "RIC-1", unit: "kg", qty: 10, unitPrice: 250 },
    { productId: "p2", productName: "Tomato Sauce", unit: "pcs", qty: 2, unitPrice: 175.5 },
  ],
  discount: 51,
  subtotal: 2851,
  vatAmount: 0,
  total: 2800,
  createdAt: "2026-12-29T05:00:00Z",
  updatedAt: "2026-12-29T05:00:00Z",
};

describe("quotations & sales orders domain", () => {
  it("calculates exact minor-unit totals and clamps discount", () => {
    const res = computeDocumentTotals(sampleQuote.lines, 51, false);
    expect(res.subtotal).toBe(2851);
    expect(res.discountClamped).toBe(51);
    expect(res.total).toBe(2800);

    const vatRes = computeDocumentTotals([{ qty: 1, unitPrice: 1180 }], 0, true);
    expect(vatRes.vatAmount).toBe(180);
  });

  it("detects expired quotations and creates numbered revisions cleanly", () => {
    expect(effectiveQuotationStatus(sampleQuote, "2026-12-30")).toBe("sent");
    expect(effectiveQuotationStatus(sampleQuote, "2027-01-01")).toBe("expired");
    expect(effectiveQuotationStatus({ ...sampleQuote, status: "accepted" }, "2027-01-01")).toBe("accepted");

    const rev2 = createQuotationRevision(sampleQuote);
    expect(rev2.revision).toBe(2);
    expect(rev2.quoteNo).toBe("QT-20261229-101-R2");
    expect(rev2.status).toBe("draft");
  });

  it("converts quotation to sales order and tracks partial/full delivery", () => {
    const order = convertQuotationToSalesOrder(sampleQuote);
    expect(order.sourceQuotationId).toBe("qt-1");
    expect(order.status).toBe("confirmed");
    expect(order.lines).toHaveLength(2);
    expect(order.lines[0].qtyDelivered).toBe(0);

    const partial = deriveSalesOrderFulfillmentStatus({
      ...order,
      lines: [{ ...order.lines[0], qtyDelivered: 5 }, order.lines[1]],
    });
    expect(partial).toBe("partially_fulfilled");

    const full = deriveSalesOrderFulfillmentStatus({
      ...order,
      lines: [
        { ...order.lines[0], qtyDelivered: 10 },
        { ...order.lines[1], qtyDelivered: 2 },
      ],
    });
    expect(full).toBe("delivered");
  });

  it("converts quotation into a POS held-bill payload and renders printable HTML clearly marked as Quotation", () => {
    const draft = buildPosDraftFromDocument(sampleQuote);
    expect(draft.cart).toEqual({ p1: 10, p2: 2 });
    expect(draft.priceOverrides).toEqual({ p1: 250, p2: 175.5 });
    expect(draft.discount).toBe(51);
    expect(draft.customerId).toBe("cust-1");

    const html = buildPrintableQuotationHtml(sampleQuote, {
      name: "Demo Shop",
      address: "Colombo",
      phone: "0112223334",
      vatRegistered: false,
    });
    expect(html).toContain("QUOTATION");
    expect(html).toContain("QT-20261229-101");
    expect(html).toContain("not a tax invoice");
  });
});
