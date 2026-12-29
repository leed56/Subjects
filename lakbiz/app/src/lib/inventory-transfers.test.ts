import { describe, expect, it } from "vitest";
import {
  availableLocationQty,
  isCustodyBalanced,
  nextTransferActions,
  validateTransferDraft,
} from "./inventory-transfers";

describe("multi-warehouse & stock transfer domain", () => {
  it("computes available location quantity excluding reserved stock", () => {
    expect(availableLocationQty({ qtyOnHand: 25, qtyReserved: 4.5 })).toBe(20.5);
    expect(availableLocationQty({ qtyOnHand: 3, qtyReserved: 5 })).toBe(0);
  });

  it("enforces valid transfer lifecycle transitions", () => {
    expect(nextTransferActions("draft")).toEqual(["dispatch", "cancel"]);
    expect(nextTransferActions("dispatched")).toEqual(["in_transit"]);
    expect(nextTransferActions("in_transit")).toEqual(["receive"]);
    expect(nextTransferActions("received")).toEqual([]);
    expect(nextTransferActions("cancelled")).toEqual([]);
  });

  it("validates transfer drafts and blocks same-location, duplicate or over-stock lines", () => {
    expect(
      validateTransferDraft({
        fromLocationId: "loc-1",
        toLocationId: "loc-1",
        lines: [{ productId: "p1", qty: 2 }],
      }),
    ).toMatch(/different/i);

    expect(
      validateTransferDraft({
        fromLocationId: "loc-1",
        toLocationId: "loc-2",
        lines: [
          { productId: "p1", qty: 2 },
          { productId: "p1", qty: 3 },
        ],
      }),
    ).toMatch(/duplicate/i);

    expect(
      validateTransferDraft({
        fromLocationId: "loc-1",
        toLocationId: "loc-2",
        lines: [{ productId: "p1", qty: 12 }],
        availableByProductId: { p1: 10 },
      }),
    ).toMatch(/exceeds available/i);

    expect(
      validateTransferDraft({
        fromLocationId: "loc-1",
        toLocationId: "loc-2",
        lines: [{ productId: "p1", qty: 8 }],
        availableByProductId: { p1: 10 },
      }),
    ).toBeNull();
  });

  it("checks custody reconciliation tolerance accurately", () => {
    expect(isCustodyBalanced({ difference: 0 })).toBe(true);
    expect(isCustodyBalanced({ difference: 0.0001 })).toBe(true);
    expect(isCustodyBalanced({ difference: -1 })).toBe(false);
  });
});
