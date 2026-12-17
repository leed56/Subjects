import { describe, expect, it } from "vitest";
import { collectAccountingPages } from "./return-accounting-client";

describe("return accounting pagination", () => {
  it("reads all pages and stops after the last page", async () => {
    const ranges: number[][] = [];
    const result = await collectAccountingPages(async (from, to) => {
      ranges.push([from, to]);
      return { data: Array.from({ length: from === 0 ? 500 : 2 }, (_, i) => ({ id: from + i })), error: null };
    });
    expect(result.data).toHaveLength(502);
    expect(ranges).toEqual([[0, 499], [500, 999]]);
  });

  it("does not return partial totals when a later page fails", async () => {
    const result = await collectAccountingPages(async from => from === 0
      ? { data: Array.from({ length: 500 }, (_, i) => ({ id: i })), error: null }
      : { data: null, error: { message: "Unavailable" } });
    expect(result).toEqual({ data: [], error: "Unavailable" });
  });
});
