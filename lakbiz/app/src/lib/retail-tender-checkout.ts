import type { PaymentMethod } from "@/lib/types";
import { fromMinorUnits, toMinorUnits } from "@/lib/format";
import {
  roundMoney,
  type SaleTenderDraft,
  type SaleTenderKind,
} from "@/lib/sale-tender";

export type CheckoutTenderKind = Exclude<SaleTenderKind, "return_credit">;

export type CheckoutChequeDetails = {
  chequeNo: string;
  chequeBank: string;
  chequeDate: string;
  postDated: boolean;
};

export type BuildCheckoutTendersInput = {
  saleTotal: number;
  primaryKind: CheckoutTenderKind;
  primaryId: string;
  /** Optional explicit Payment 1 amount when split=true; validated against saleTotal without silent adjustment. */
  primaryAmount?: number;
  split: boolean;
  secondaryKind: CheckoutTenderKind;
  secondaryAmount: number;
  secondaryId: string;
  cheque: CheckoutChequeDetails;
};

export type BuildCheckoutTendersResult = {
  tenders: SaleTenderDraft[];
  paymentMethod: PaymentMethod;
  cashTenderAmount: number;
  creditTenderAmount: number;
  error: string | null;
};

export type CashTenderValidation = {
  valid: boolean;
  changeDue: number;
  shortfall: number;
  error: string | null;
};

export function validateCashTenderPayment(
  cashTenderAmount: number,
  cashReceived: number | "",
): CashTenderValidation {
  const cashCents = Math.max(0, toMinorUnits(cashTenderAmount));
  if (cashCents <= 0 || cashReceived === "") {
    return { valid: true, changeDue: 0, shortfall: 0, error: null };
  }
  const receivedCents = toMinorUnits(Number(cashReceived));
  if (!Number.isFinite(Number(cashReceived)) || receivedCents < 0) {
    return {
      valid: false,
      changeDue: 0,
      shortfall: fromMinorUnits(cashCents),
      error: "Enter a valid cash received amount.",
    };
  }
  if (receivedCents < cashCents) {
    return {
      valid: false,
      changeDue: 0,
      shortfall: fromMinorUnits(cashCents - receivedCents),
      error: "Cash received is below the cash payment amount.",
    };
  }
  return {
    valid: true,
    changeDue: fromMinorUnits(receivedCents - cashCents),
    shortfall: 0,
    error: null,
  };
}

function withChequeDetails(
  tender: SaleTenderDraft,
  cheque: CheckoutChequeDetails,
): SaleTenderDraft {
  if (tender.kind !== "cheque") return tender;
  return {
    ...tender,
    chequeNo: cheque.chequeNo.trim(),
    chequeBank: cheque.chequeBank.trim(),
    chequeDate: cheque.chequeDate,
    postDated: cheque.postDated,
  };
}

export function buildCheckoutTenders(
  input: BuildCheckoutTendersInput,
): BuildCheckoutTendersResult {
  const totalCents = Math.max(0, toMinorUnits(input.saleTotal));
  const total = fromMinorUnits(totalCents);
  if (totalCents <= 0) {
    return {
      tenders: [],
      paymentMethod: input.primaryKind,
      cashTenderAmount: 0,
      creditTenderAmount: 0,
      error: "Sale total must be greater than zero.",
    };
  }

  let tenders: SaleTenderDraft[];
  if (!input.split) {
    tenders = [
      withChequeDetails(
        { id: input.primaryId, kind: input.primaryKind, amount: total },
        input.cheque,
      ),
    ];
  } else {
    if (input.secondaryKind === input.primaryKind) {
      return {
        tenders: [],
        paymentMethod: "mixed",
        cashTenderAmount: 0,
        creditTenderAmount: 0,
        error: "Choose two different payment methods for a split payment.",
      };
    }

    const secondaryCents = toMinorUnits(input.secondaryAmount);
    const hasExplicitPrimary = input.primaryAmount !== undefined;
    const primaryCents = hasExplicitPrimary
      ? toMinorUnits(input.primaryAmount!)
      : totalCents - secondaryCents;

    if (secondaryCents <= 0 || secondaryCents >= totalCents || primaryCents <= 0 || primaryCents >= totalCents) {
      return {
        tenders: [],
        paymentMethod: "mixed",
        cashTenderAmount: 0,
        creditTenderAmount: 0,
        error: "Split payment amount must be greater than zero and below the invoice total.",
      };
    }

    if (primaryCents + secondaryCents !== totalCents) {
      const diffCents = totalCents - (primaryCents + secondaryCents);
      return {
        tenders: [],
        paymentMethod: "mixed",
        cashTenderAmount: 0,
        creditTenderAmount: 0,
        error:
          diffCents > 0
            ? "Split payment allocations are below the invoice total."
            : "Split payment allocations exceed the invoice total.",
      };
    }

    tenders = [
      withChequeDetails(
        { id: input.primaryId, kind: input.primaryKind, amount: fromMinorUnits(primaryCents) },
        input.cheque,
      ),
      withChequeDetails(
        { id: input.secondaryId, kind: input.secondaryKind, amount: fromMinorUnits(secondaryCents) },
        input.cheque,
      ),
    ];
  }

  return {
    tenders,
    paymentMethod: tenders.length > 1 ? "mixed" : input.primaryKind,
    cashTenderAmount: roundMoney(
      tenders
        .filter((tender) => tender.kind === "cash")
        .reduce((sum, tender) => sum + tender.amount, 0),
    ),
    creditTenderAmount: roundMoney(
      tenders
        .filter((tender) => tender.kind === "credit")
        .reduce((sum, tender) => sum + tender.amount, 0),
    ),
    error: null,
  };
}
