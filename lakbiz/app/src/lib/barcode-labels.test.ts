import { describe, expect, it } from "vitest";
import {
  DEFAULT_LABEL_OPTIONS,
  LABEL_TEMPLATES,
  buildLabelDocument,
  escapeHtml,
  expandLabels,
  formatLabelPrice,
  labelPageCount,
  type LabelItem,
} from "./barcode-labels";

const item: LabelItem = { productId: "p1", name: "Edin <Tomato> Sauce & Co", barcode: "4006381333931", sku: "GRC-1", price: 87.5, copies: 3 };

describe("label layout", () => {
  it("formats prices with two decimals", () => {
    expect(formatLabelPrice(175, "Rs.")).toBe("Rs. 175.00");
    expect(formatLabelPrice(1180.37, "Rs.")).toBe("Rs. 1,180.37");
  });

  it("expands copies and caps runaway quantities", () => {
    expect(expandLabels([item])).toHaveLength(3);
    expect(expandLabels([{ ...item, copies: 0 }])).toHaveLength(0);
    expect(expandLabels([{ ...item, copies: 9999 }], 50)).toHaveLength(50);
  });

  it("escapes product text so names cannot inject markup", () => {
    expect(escapeHtml(item.name)).toBe("Edin &lt;Tomato&gt; Sauce &amp; Co");
    const html = buildLabelDocument([item], DEFAULT_LABEL_OPTIONS);
    expect(html).not.toContain("<Tomato>");
    expect(html).toContain("Edin &lt;Tomato&gt; Sauce &amp; Co");
  });

  it("prints one page per label on thermal rolls with an exact page size", () => {
    const html = buildLabelDocument([item], { ...DEFAULT_LABEL_OPTIONS, template: "thermal-50x30" });
    expect(html).toContain("@page{size:50mm 30mm;margin:0}");
    expect((html.match(/class="page"/g) ?? []).length).toBe(3);
    expect(html).toContain("Rs. 87.50");
  });

  it("fills A4 sheets in a grid and paginates", () => {
    const html = buildLabelDocument([{ ...item, copies: 30 }], { ...DEFAULT_LABEL_OPTIONS, template: "a4-3x8" });
    expect((html.match(/class="sheet"/g) ?? []).length).toBe(2);
    expect(html).toContain("@page{size:A4;margin:0}");
    expect(html).toContain("grid-template-columns:repeat(3,70mm)");
    expect(labelPageCount(30, "a4-3x8")).toBe(2);
    expect(labelPageCount(30, "thermal-50x30")).toBe(30);
  });

  it("applies printer alignment offsets", () => {
    const html = buildLabelDocument([item], { ...DEFAULT_LABEL_OPTIONS, template: "a4-4x10", offsetTopMm: 1.5, offsetLeftMm: -1 });
    expect(html).toContain("padding:23mm 0 0 7mm");
  });

  it("hides optional fields and flags unprintable barcodes instead of crashing", () => {
    const bare = buildLabelDocument([item], { ...DEFAULT_LABEL_OPTIONS, showName: false, showPrice: false });
    expect(bare).not.toContain('class="name"');
    expect(bare).not.toContain("Rs. 87.50");
    const bad = buildLabelDocument([{ ...item, barcode: "සිංහල" }], DEFAULT_LABEL_OPTIONS);
    expect(bad).toContain("Invalid barcode");
  });

  it("defines valid geometry for every template", () => {
    for (const t of LABEL_TEMPLATES) {
      if (t.kind === "sheet") {
        const width = (t.marginLeftMm) + (t.columns ?? 1) * t.labelWidthMm + ((t.columns ?? 1) - 1) * (t.gapXmm ?? 0);
        const height = t.marginTopMm + (t.rows ?? 1) * t.labelHeightMm + ((t.rows ?? 1) - 1) * (t.gapYmm ?? 0);
        expect(width).toBeLessThanOrEqual(210);
        expect(height).toBeLessThanOrEqual(297);
      }
    }
  });
});
