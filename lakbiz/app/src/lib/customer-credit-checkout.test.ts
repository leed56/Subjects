import { describe, expect, it } from "vitest";
import { computeCustomerCreditCheckout } from "./customer-credit-checkout";

describe("computeCustomerCreditCheckout", () => {
  it("adds unpaid remainder of today's bill to previous credit when customer makes a partial payment", () => {
    const res = computeCustomerCreditCheckout({
      previousCredit: 2000,
      currentBill: 1500,
      amountPaidNow: 1000,
      applyOverpaymentToOldCredit: true,
    });
    expect(res.combinedTotalOwed).toBe(3500);
    expect(res.paidTowardCurrentBill).toBe(1000);
    expect(res.addedToCreditFromCurrentBill).toBe(500);
    expect(res.paidTowardPreviousCredit).toBe(0);
    expect(res.changeDue).toBe(0);
    expect(res.newCreditBalance).toBe(2500);
  });

  it("applies overpayment above today's bill to reduce previous credit when enabled", () => {
    const res = computeCustomerCreditCheckout({
      previousCredit: 2000,
      currentBill: 1500,
      amountPaidNow: 2500,
      applyOverpaymentToOldCredit: true,
    });
    expect(res.paidTowardCurrentBill).toBe(1500);
    expect(res.addedToCreditFromCurrentBill).toBe(0);
    expect(res.paidTowardPreviousCredit).toBe(1000);
    expect(res.changeDue).toBe(0);
    expect(res.newCreditBalance).toBe(1000);
  });

  it("settles full combined balance and returns exact change when customer pays more than combined total", () => {
    const res = computeCustomerCreditCheckout({
      previousCredit: 2000,
      currentBill: 1500,
      amountPaidNow: 4000,
      applyOverpaymentToOldCredit: true,
    });
    expect(res.paidTowardCurrentBill).toBe(1500);
    expect(res.paidTowardPreviousCredit).toBe(2000);
    expect(res.newCreditBalance).toBe(0);
    expect(res.changeDue).toBe(500);
  });

  it("returns overpayment as cash change without touching previous credit when toggle is off", () => {
    const res = computeCustomerCreditCheckout({
      previousCredit: 2000,
      currentBill: 1500,
      amountPaidNow: 2000,
      applyOverpaymentToOldCredit: false,
    });
    expect(res.paidTowardCurrentBill).toBe(1500);
    expect(res.paidTowardPreviousCredit).toBe(0);
    expect(res.changeDue).toBe(500);
    expect(res.newCreditBalance).toBe(2000);
  });

  it("puts full bill on credit when customer pays 0", () => {
    const res = computeCustomerCreditCheckout({
      previousCredit: 2000,
      currentBill: 1500,
      amountPaidNow: 0,
      applyOverpaymentToOldCredit: true,
    });
    expect(res.paidTowardCurrentBill).toBe(0);
    expect(res.addedToCreditFromCurrentBill).toBe(1500);
    expect(res.newCreditBalance).toBe(3500);
  });
});
