import { describe, expect, it } from "vitest";
import { calculateReceiptSavings } from "./invoice";

describe("calculateReceiptSavings", () => {
  it("matches Ammar Farm Shop sample receipt when retail price equals our price and no discount", () => {
    const summary = calculateReceiptSavings({
      lines: [
        { productId: "p1", productName: "සන්ලයිට්", qty: 2, unitPrice: 30, buyPrice: 25 },
        { productId: "p2", productName: "maliban milk powder 18g", qty: 1, unitPrice: 70, buyPrice: 60 },
        { productId: "p3", productName: "කිරි TOFFEE", qty: 2, unitPrice: 10, buyPrice: 8 },
      ],
      discount: 0,
      total: 150,
    });

    expect(summary.grossTotal).toBe(150);
    expect(summary.netTotal).toBe(150);
    expect(summary.totalSavings).toBe(0);
    expect(summary.itemLineCount).toBe(3);
    expect(summary.totalQty).toBe(5);
    expect(summary.lines[0]?.retailPrice).toBe(30);
    expect(summary.lines[0]?.ourPrice).toBe(30);
  });

  it("calculates combined MRP-vs-Our-Price savings plus bill discount", () => {
    const summary = calculateReceiptSavings(
      {
        lines: [
          { productId: "p1", productName: "Chicken", qty: 1.5, unitPrice: 1350, buyPrice: 1100 },
          { productId: "p2", productName: "Chili Powder", qty: 0.456, unitPrice: 1000, buyPrice: 800 },
        ],
        discount: 25,
        total: 2456,
      },
      { p1: 1450, p2: 1000 },
    );

    expect(summary.lines[0]?.retailPrice).toBe(1450);
    expect(summary.lines[0]?.lineSavings).toBe(150);
    expect(summary.lines[1]?.lineSavings).toBe(0);
    expect(summary.totalSavings).toBe(175);
    expect(summary.totalQty).toBe(1.956);
  });

  it("never produces negative savings if retail price is lower than billed price", () => {
    const summary = calculateReceiptSavings(
      {
        lines: [{ productId: "p1", productName: "Item", qty: 2, unitPrice: 120, buyPrice: 90 }],
        discount: 0,
        total: 240,
      },
      { p1: 100 },
    );

    expect(summary.lines[0]?.retailPrice).toBe(120);
    expect(summary.totalSavings).toBe(0);
  });
});
