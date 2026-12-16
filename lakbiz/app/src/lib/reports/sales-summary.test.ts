import { describe, expect, it } from "vitest";
import { groupSalesByDay, slDayKey, summarizeSales, type SummarySale } from "./sales-summary";

const sale = (over: Partial<SummarySale> & { id: string }): SummarySale => ({
  date: "2026-12-14T08:00:00.000Z",
  total: 1000,
  profit: 100,
  paymentMethod: "cash",
  creditAmount: 0,
  ...over,
});

describe("slDayKey", () => {
  it("moves late-evening UTC sales to the next Sri Lanka day", () => {
    expect(slDayKey("2026-12-14T20:00:00.000Z")).toBe("2026-12-15");
    expect(slDayKey("2026-12-14T08:00:00.000Z")).toBe("2026-12-14");
  });
});

describe("summarizeSales", () => {
  it("splits a Rs 1,000 bill paid 400 cash + 600 card without changing total", () => {
    const result = summarizeSales([
      sale({
        id: "a",
        paymentMethod: "mixed",
        tenders: [
          { kind: "cash", amount: 400 },
          { kind: "card", amount: 600 },
        ],
      }),
    ]);
    expect(result.total).toBe(1000);
    const cash = result.mix.find((row) => row.kind === "cash")!;
    const digital = result.mix.find((row) => row.kind === "digital")!;
    expect(cash.amount).toBe(400);
    expect(digital.amount).toBe(600);
    expect(cash.bills).toBe(1);
    expect(digital.bills).toBe(1);
    expect(cash.pct + digital.pct).toBe(100);
  });

  it("reports credit separately and computes averages", () => {
    const result = summarizeSales([
      sale({ id: "a", total: 600 }),
      sale({ id: "b", total: 400, paymentMethod: "credit" }),
    ]);
    expect(result.bills).toBe(2);
    expect(result.avgBill).toBe(500);
    expect(result.mix.find((row) => row.kind === "credit")!.amount).toBe(400);
    expect(result.mix.find((row) => row.kind === "cash")!.amount).toBe(600);
  });

  it("handles an empty period", () => {
    const result = summarizeSales([]);
    expect(result.total).toBe(0);
    expect(result.avgBill).toBe(0);
    expect(result.mix.every((row) => row.amount === 0 && row.pct === 0)).toBe(true);
  });
});

describe("groupSalesByDay", () => {
  it("groups by Sri Lanka day, newest first", () => {
    const rows = groupSalesByDay([
      sale({ id: "a", date: "2026-12-14T08:00:00.000Z", total: 500 }),
      sale({ id: "b", date: "2026-12-14T20:00:00.000Z", total: 300, paymentMethod: "card" }),
      sale({ id: "c", date: "2026-12-14T09:00:00.000Z", total: 200 }),
    ]);
    expect(rows.map((row) => row.day)).toEqual(["2026-12-15", "2026-12-14"]);
    expect(rows[1].cashTotal).toBe(700);
    expect(rows[1].bills).toBe(2);
    expect(rows[0].digitalTotal).toBe(300);
  });
});
