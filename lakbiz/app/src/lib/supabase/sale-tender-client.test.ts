import { describe, expect, it } from "vitest";
import { decodeSaleFinalization } from "./sale-tender-client";

describe("atomic sale response acknowledgement", () => {
  const valid = { ok: true, sale_id: "sale-1", bill_no: "LB-1", total: 100, replayed: true };
  it("accepts an explicit matching acknowledgement, including replays", () => {
    expect(decodeSaleFinalization(valid, "sale-1")).toMatchObject({ ok: true, saleId: "sale-1", billNo: "LB-1", total: 100, replayed: true });
  });
  it.each([null, {}, [], { ...valid, ok: undefined }, { ...valid, sale_id: "other" },
    { ...valid, bill_no: "" }, { ...valid, total: null }, { ...valid, total: "unknown" }])("preserves uncertainty on invalid acknowledgement %j", response => {
    expect(decodeSaleFinalization(response, "sale-1")).toMatchObject({ ok: false, retryable: true });
  });
  it("does not treat an explicit server rejection as confirmed", () => {
    expect(decodeSaleFinalization({ ok: false, error: "Insufficient stock" }, "sale-1")).toEqual({ ok: false, error: "Insufficient stock" });
  });
});
