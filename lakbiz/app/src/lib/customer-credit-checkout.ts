export interface CustomerCreditCheckoutInput {
  previousCredit: number;
  currentBill: number;
  amountPaidNow: number;
  applyOverpaymentToOldCredit: boolean;
}

export interface CustomerCreditCheckoutResult {
  previousCredit: number;
  currentBill: number;
  combinedTotalOwed: number;
  amountPaidNow: number;
  /** Portion of amountPaidNow that pays today's bill */
  paidTowardCurrentBill: number;
  /** Unpaid portion of today's bill added to customer credit */
  addedToCreditFromCurrentBill: number;
  /** Extra portion of amountPaidNow applied to reduce previous credit */
  paidTowardPreviousCredit: number;
  /** Cash change to hand back to customer */
  changeDue: number;
  /** Resulting customer credit balance after this transaction */
  newCreditBalance: number;
}

function roundLkr(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Pure, exact financial breakdown when a customer with an optional existing
 * credit (Naya) balance makes a purchase and pays any amount (0, partial,
 * exact bill, partial combined, or full combined + change).
 */
export function computeCustomerCreditCheckout(
  input: CustomerCreditCheckoutInput,
): CustomerCreditCheckoutResult {
  const previousCredit = Math.max(0, roundLkr(input.previousCredit || 0));
  const currentBill = Math.max(0, roundLkr(input.currentBill || 0));
  const amountPaidNow = Math.max(0, roundLkr(input.amountPaidNow || 0));
  const combinedTotalOwed = roundLkr(previousCredit + currentBill);

  if (amountPaidNow < currentBill) {
    const paidTowardCurrentBill = amountPaidNow;
    const addedToCreditFromCurrentBill = roundLkr(currentBill - amountPaidNow);
    const newCreditBalance = roundLkr(previousCredit + addedToCreditFromCurrentBill);
    return {
      previousCredit,
      currentBill,
      combinedTotalOwed,
      amountPaidNow,
      paidTowardCurrentBill,
      addedToCreditFromCurrentBill,
      paidTowardPreviousCredit: 0,
      changeDue: 0,
      newCreditBalance,
    };
  }

  const paidTowardCurrentBill = currentBill;
  const extra = roundLkr(amountPaidNow - currentBill);

  if (input.applyOverpaymentToOldCredit && previousCredit > 0 && extra > 0) {
    const paidTowardPreviousCredit = Math.min(previousCredit, extra);
    const changeDue = roundLkr(Math.max(0, extra - paidTowardPreviousCredit));
    const newCreditBalance = roundLkr(Math.max(0, previousCredit - paidTowardPreviousCredit));
    return {
      previousCredit,
      currentBill,
      combinedTotalOwed,
      amountPaidNow,
      paidTowardCurrentBill,
      addedToCreditFromCurrentBill: 0,
      paidTowardPreviousCredit,
      changeDue,
      newCreditBalance,
    };
  }

  return {
    previousCredit,
    currentBill,
    combinedTotalOwed,
    amountPaidNow,
    paidTowardCurrentBill,
    addedToCreditFromCurrentBill: 0,
    paidTowardPreviousCredit: 0,
    changeDue: extra,
    newCreditBalance: previousCredit,
  };
}
