import { describe, expect, it } from "vitest";
import { computePaymentSplit } from "./payment-split";

describe("computePaymentSplit", () => {
  it("splits a Rs. 1,000 mixed bill paid Rs. 400 cash + Rs. 600 card accurately using tenders", () => {
    const split = computePaymentSplit([
      {
        id: "sale-1",
        paymentMethod: "mixed",
        total: 1000,
        creditAmount: 0,
        tenders: [
          { kind: "cash", amount: 400 },
          { kind: "card", amount: 600 },
        ],
      },
    ]);

    expect(split.cashTotal).toBe(400);
    expect(split.digitalTotal).toBe(600);
    expect(split.creditTotal).toBe(0);
    expect(split.cashTotal + split.digitalTotal).toBe(1000);
  });

  it("falls back to recorded mixedCashMap when tenders are not yet attached", () => {
    const split = computePaymentSplit(
      [
        {
          id: "sale-2",
          paymentMethod: "mixed",
          total: 1000,
          creditAmount: 0,
        },
      ],
      { "sale-2": 400 },
    );

    expect(split.cashTotal).toBe(400);
    expect(split.digitalTotal).toBe(600);
  });

  it("handles mixed partial credit + cash without inflating digital total", () => {
    const split = computePaymentSplit([
      {
        id: "sale-3",
        paymentMethod: "mixed",
        total: 1500,
        creditAmount: 500,
        tenders: [
          { kind: "cash", amount: 1000 },
          { kind: "credit", amount: 500 },
        ],
      },
    ]);

    expect(split.cashTotal).toBe(1000);
    expect(split.digitalTotal).toBe(0);
    expect(split.creditTotal).toBe(500);
  });
});
