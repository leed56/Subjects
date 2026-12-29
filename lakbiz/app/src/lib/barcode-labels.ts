import { chooseBarcodeFormat, encodeBarcode, moduleRuns } from "@/lib/barcode";

export type LabelTemplateId =
  | "thermal-50x30"
  | "thermal-40x25"
  | "thermal-58x40"
  | "thermal-80x50"
  | "a4-3x8"
  | "a4-4x10"
  | "a4-2x7";

export type LabelTemplate = {
  id: LabelTemplateId;
  name: string;
  kind: "roll" | "sheet";
  labelWidthMm: number;
  labelHeightMm: number;
  /** Sheet layouts only. */
  columns?: number;
  rows?: number;
  gapXmm?: number;
  gapYmm?: number;
  /** Defaults for page margins (sheet) or inner padding (roll). */
  marginTopMm: number;
  marginLeftMm: number;
};

export const LABEL_TEMPLATES: LabelTemplate[] = [
  { id: "thermal-50x30", name: "Thermal 50 × 30 mm", kind: "roll", labelWidthMm: 50, labelHeightMm: 30, marginTopMm: 1, marginLeftMm: 1 },
  { id: "thermal-40x25", name: "Thermal 40 × 25 mm", kind: "roll", labelWidthMm: 40, labelHeightMm: 25, marginTopMm: 1, marginLeftMm: 1 },
  { id: "thermal-58x40", name: "Thermal 58 × 40 mm", kind: "roll", labelWidthMm: 58, labelHeightMm: 40, marginTopMm: 1.5, marginLeftMm: 1.5 },
  { id: "thermal-80x50", name: "Thermal 80 × 50 mm", kind: "roll", labelWidthMm: 80, labelHeightMm: 50, marginTopMm: 2, marginLeftMm: 2 },
  { id: "a4-3x8", name: "A4 sheet 3 × 8 (70 × 37 mm)", kind: "sheet", labelWidthMm: 70, labelHeightMm: 37, columns: 3, rows: 8, gapXmm: 0, gapYmm: 0, marginTopMm: 0, marginLeftMm: 0 },
  { id: "a4-4x10", name: "A4 sheet 4 × 10 (48.5 × 25.4 mm)", kind: "sheet", labelWidthMm: 48.5, labelHeightMm: 25.4, columns: 4, rows: 10, gapXmm: 2.5, gapYmm: 0, marginTopMm: 21.5, marginLeftMm: 8 },
  { id: "a4-2x7", name: "A4 sheet 2 × 7 (99.1 × 38.1 mm)", kind: "sheet", labelWidthMm: 99.1, labelHeightMm: 38.1, columns: 2, rows: 7, gapXmm: 2.5, gapYmm: 0, marginTopMm: 15.1, marginLeftMm: 4.7 },
];

export function getLabelTemplate(id: LabelTemplateId): LabelTemplate {
  const found = LABEL_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`Unknown label template: ${id}`);
  return found;
}

export type LabelOptions = {
  template: LabelTemplateId;
  showName: boolean;
  showPrice: boolean;
  showSku: boolean;
  /** Extra offsets so a sheet can be aligned to a specific printer. */
  offsetTopMm: number;
  offsetLeftMm: number;
  currencyLabel: string;
};

export const DEFAULT_LABEL_OPTIONS: LabelOptions = {
  template: "thermal-50x30",
  showName: true,
  showPrice: true,
  showSku: false,
  offsetTopMm: 0,
  offsetLeftMm: 0,
  currencyLabel: "Rs.",
};

export type LabelItem = {
  productId: string;
  name: string;
  barcode: string;
  sku?: string;
  price: number;
  copies: number;
};

export function expandLabels(items: LabelItem[], maxTotal = 2000): LabelItem[] {
  const out: LabelItem[] = [];
  for (const item of items) {
    const copies = Math.max(0, Math.min(500, Math.floor(item.copies)));
    for (let i = 0; i < copies; i += 1) {
      if (out.length >= maxTotal) return out;
      out.push(item);
    }
  }
  return out;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatLabelPrice(amount: number, currencyLabel: string): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${currencyLabel} ${safe.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const QUIET_MODULES = 9;

export function barcodeSvg(code: string, heightMm: number): string {
  const { modules, format } = encodeBarcode(code);
  const total = modules.length + QUIET_MODULES * 2;
  const bars = moduleRuns(modules)
    .map(([start, width]) => `<rect x="${start + QUIET_MODULES}" y="0" width="${width}" height="1" />`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} 1" preserveAspectRatio="none" style="width:100%;height:${heightMm}mm" shape-rendering="crispEdges" role="img" aria-label="${escapeHtml(format)} ${escapeHtml(code)}" fill="#000">${bars}</svg>`;
}

function labelHtml(item: LabelItem, template: LabelTemplate, options: LabelOptions): string {
  const padX = template.kind === "roll" ? template.marginLeftMm : 2;
  const padY = template.kind === "roll" ? template.marginTopMm : 1.5;
  const compact = template.labelHeightMm < 28;
  const barcodeHeight = Math.max(8, template.labelHeightMm * (compact ? 0.42 : 0.38));
  const nameSize = compact ? 6.5 : template.labelWidthMm >= 70 ? 9 : 7.5;
  const priceSize = compact ? 9 : template.labelWidthMm >= 70 ? 13 : 11;
  const format = chooseBarcodeFormat(item.barcode);
  const body = format
    ? `<div class="bc">${barcodeSvg(item.barcode, barcodeHeight)}<div class="digits">${escapeHtml(item.barcode)}</div></div>`
    : `<div class="bc err">Invalid barcode</div>`;
  return `<div class="label" style="width:${template.labelWidthMm}mm;height:${template.labelHeightMm}mm;padding:${padY}mm ${padX}mm">
${options.showName ? `<div class="name" style="font-size:${nameSize}pt">${escapeHtml(item.name)}</div>` : ""}
${body}
<div class="row">${options.showSku && item.sku ? `<span class="sku">${escapeHtml(item.sku)}</span>` : "<span></span>"}${options.showPrice ? `<span class="price" style="font-size:${priceSize}pt">${escapeHtml(formatLabelPrice(item.price, options.currencyLabel))}</span>` : ""}</div>
</div>`;
}

const BASE_CSS = `*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#000;font-family:Arial,Helvetica,sans-serif}
.label{overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;page-break-inside:avoid;break-inside:avoid}
.name{font-weight:700;line-height:1.1;max-height:2.3em;overflow:hidden}
.bc{flex:1;display:flex;flex-direction:column;justify-content:center;min-height:0}
.digits{font-family:"Courier New",monospace;font-size:6.5pt;text-align:center;letter-spacing:.08em;line-height:1}
.row{display:flex;justify-content:space-between;align-items:baseline;gap:2mm}
.sku{font-size:6pt;color:#222}.price{font-weight:800}.err{color:#b00;font-size:8pt;text-align:center}`;

/** Builds a complete print document (one page per label for rolls, grid pages for A4 sheets). */
export function buildLabelDocument(items: LabelItem[], options: LabelOptions): string {
  const template = getLabelTemplate(options.template);
  const labels = expandLabels(items);
  if (template.kind === "roll") {
    const pages = labels
      .map(
        (item) =>
          `<section class="page" style="width:${template.labelWidthMm}mm;height:${template.labelHeightMm}mm;padding:${options.offsetTopMm}mm 0 0 ${options.offsetLeftMm}mm;page-break-after:always;break-after:page">${labelHtml(item, template, options)}</section>`,
      )
      .join("\n");
    return `<!doctype html><html><head><meta charset="utf-8"><title>Labels</title><style>${BASE_CSS}@page{size:${template.labelWidthMm}mm ${template.labelHeightMm}mm;margin:0}.page:last-child{page-break-after:auto;break-after:auto}</style></head><body>${pages}</body></html>`;
  }
  const columns = template.columns ?? 1;
  const rows = template.rows ?? 1;
  const perPage = columns * rows;
  const chunks: LabelItem[][] = [];
  for (let i = 0; i < labels.length; i += perPage) chunks.push(labels.slice(i, i + perPage));
  const pages = chunks
    .map(
      (chunk) =>
        `<section class="sheet" style="padding:${template.marginTopMm + options.offsetTopMm}mm 0 0 ${template.marginLeftMm + options.offsetLeftMm}mm;grid-template-columns:repeat(${columns},${template.labelWidthMm}mm);grid-auto-rows:${template.labelHeightMm}mm;column-gap:${template.gapXmm ?? 0}mm;row-gap:${template.gapYmm ?? 0}mm">${chunk.map((item) => labelHtml(item, template, options)).join("")}</section>`,
    )
    .join("\n");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Labels</title><style>${BASE_CSS}@page{size:A4;margin:0}.sheet{display:grid;width:210mm;height:297mm;page-break-after:always;break-after:page;overflow:hidden}.sheet:last-child{page-break-after:auto;break-after:auto}</style></head><body>${pages}</body></html>`;
}

/** Number of printed pages for the current selection (for the preview summary). */
export function labelPageCount(totalLabels: number, templateId: LabelTemplateId): number {
  const template = getLabelTemplate(templateId);
  if (template.kind === "roll") return totalLabels;
  const perPage = (template.columns ?? 1) * (template.rows ?? 1);
  return Math.ceil(totalLabels / perPage);
}

/** Prints an HTML document through a hidden iframe (same approach as receipt printing). */
export function printHtmlDocument(html: string): boolean {
  if (typeof window === "undefined") return false;
  document.getElementById("lakbiz-label-print-frame")?.remove();
  const iframe = document.createElement("iframe");
  iframe.id = "lakbiz-label-print-frame";
  iframe.setAttribute("aria-hidden", "true");
  Object.assign(iframe.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0", opacity: "0", pointerEvents: "none" });
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    return false;
  }
  doc.open();
  doc.write(html);
  doc.close();
  window.setTimeout(() => {
    win.focus();
    win.print();
  }, 150);
  return true;
}
