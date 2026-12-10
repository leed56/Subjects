"use client";

import type { Sale } from "@/lib/store/types";
import {
  calculateReceiptSavings,
  whatsappShareUrl,
  type BusinessInfo,
} from "@/lib/invoice";
import { translateGroceryNameToSinhala } from "@/lib/grocery-localization";
import type { ThermalReceiptLang } from "@/components/receipts/thermal-supermarket-receipt";

export interface ReceiptImageOptions {
  sale: Sale;
  business: BusinessInfo;
  receiptLang: ThermalReceiptLang;
  retailPriceByProductId?: Record<string, number>;
  sinhalaNameByProductId?: Record<string, string>;
  cashReceived?: number | null;
  changeDue?: number | null;
  customerPhone?: string;
}

const IMAGE_COPY: Record<
  ThermalReceiptLang,
  {
    tel: string;
    billNo: string;
    customer: string;
    qty: string;
    retail: string;
    ourPrice: string;
    amount: string;
    billValue: string;
    discount: string;
    grandTotal: string;
    payments: string;
    change: string;
    savings: string;
    itemCount: string;
    thanks: string;
  }
> = {
  si: {
    tel: "දුර",
    billNo: "බිල්පත් අංකය",
    customer: "පාරිභෝගික",
    qty: "ප්‍රමාණය",
    retail: "වෙළඳ මිල",
    ourPrice: "අපේ මිල",
    amount: "වටිනාකම",
    billValue: "බිල්පත් වටිනාකම",
    discount: "වට්ටම",
    grandTotal: "මුළු එකතුව",
    payments: "ගෙවීම්",
    change: "ඉතිරි මුදල",
    savings: "ඔබ ලැබූ ලාභය",
    itemCount: "භාණ්ඩ සංඛ්‍යාව",
    thanks: "ස්තූතියි.. නැවත එන්න..!",
  },
  en: {
    tel: "Tel",
    billNo: "Invoice No",
    customer: "Customer",
    qty: "Qty",
    retail: "Retail",
    ourPrice: "Our Price",
    amount: "Amount",
    billValue: "Bill Value",
    discount: "Discount",
    grandTotal: "Grand Total",
    payments: "Payments",
    change: "Balance",
    savings: "Your Savings",
    itemCount: "No. of Items",
    thanks: "Thank you.. Come again..!",
  },
  ta: {
    tel: "தொலைபேசி",
    billNo: "பில் எண்",
    customer: "வாடிக்கையாளர்",
    qty: "அளவு",
    retail: "சந்தை விலை",
    ourPrice: "எமது விலை",
    amount: "தொகை",
    billValue: "பில் தொகை",
    discount: "தள்ளுபடி",
    grandTotal: "மொத்த தொகை",
    payments: "கட்டணங்கள்",
    change: "மீதி பணம்",
    savings: "உங்கள் சேமிப்பு",
    itemCount: "பொருட்கள் எண்ணிக்கை",
    thanks: "நன்றி.. மீண்டும் வாருங்கள்..!",
  },
};

function fmt2(n: number): string {
  return (Number.isFinite(n) ? n : 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtDate(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: iso.slice(0, 10), time: "" };
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const time = d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  return { date, time };
}

function paymentMethodText(method: Sale["paymentMethod"], lang: ThermalReceiptLang): string {
  if (method === "credit") {
    return lang === "si" ? "ණය (Credit)" : lang === "ta" ? "கடன் (Credit)" : "Credit (Naya)";
  }
  if (method === "bank_transfer") return "Bank";
  if (method === "card") return "Card";
  if (method === "cheque") return "Cheque";
  if (method === "mixed") return "Mixed";
  return "Cash";
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Renders the exact 80mm Sri Lankan supermarket receipt to a crisp 640px-wide PNG Blob
 * using native Canvas 2D (works offline, supports Sinhala/Tamil/English, zero CORS issues).
 */
export async function renderThermalReceiptPng(options: ReceiptImageOptions): Promise<Blob> {
  const {
    sale,
    business,
    receiptLang,
    retailPriceByProductId,
    sinhalaNameByProductId,
    cashReceived,
    changeDue,
  } = options;
  const copy = IMAGE_COPY[receiptLang];
  const summary = calculateReceiptSavings(sale, retailPriceByProductId);
  const billNo = sale.billNo ?? sale.id.slice(0, 8).toUpperCase();
  const { date, time } = fmtDate(sale.date);

  const hasCashTender = sale.paymentMethod === "cash" && typeof cashReceived === "number" && cashReceived > 0;
  const paidDisplay = hasCashTender ? cashReceived : summary.netTotal;
  const computedChange =
    typeof changeDue === "number" && Number.isFinite(changeDue)
      ? Math.max(0, changeDue)
      : hasCashTender
        ? Math.max(0, cashReceived - summary.netTotal)
        : 0;

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready.catch(() => undefined);
  }

  const W = 640;
  const PAD = 34;
  const INNER = W - PAD * 2;
  const fontFamily =
    typeof window !== "undefined"
      ? getComputedStyle(document.body).fontFamily || "system-ui, sans-serif"
      : "system-ui, sans-serif";

  // Pre-measure wrapped lines so we allocate exact canvas height.
  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d");
  if (!mctx) throw new Error("Canvas 2D context unavailable");

  mctx.font = `700 26px ${fontFamily}`;
  const shopNameLines = wrapText(mctx, business.name || "LakBiz Shop", INNER);
  mctx.font = `500 18px ${fontFamily}`;
  const addressLines = business.address ? wrapText(mctx, business.address, INNER) : [];
  const footerText = business.invoiceFooter?.trim() || copy.thanks;
  mctx.font = `700 20px ${fontFamily}`;
  const footerLines = wrapText(mctx, footerText, INNER);

  mctx.font = `700 20px ${fontFamily}`;
  const preparedLines = summary.lines.map((line) => {
    const label =
      receiptLang === "si"
        ? sinhalaNameByProductId?.[line.productId] || translateGroceryNameToSinhala(line.productName)
        : line.productName;
    return {
      ...line,
      nameLines: wrapText(mctx, label, INNER),
    };
  });

  // Compute total height
  let totalH = 44; // top padding + cart icon
  totalH += 46; // cart icon block
  totalH += shopNameLines.length * 34;
  if (addressLines.length > 0) totalH += addressLines.length * 24 + 6;
  if (business.phone) totalH += 26;
  totalH += 24; // divider gap
  totalH += 34 + 26 + 26 + 16; // billNo + date/time + customer + spacing
  totalH += 38; // 4-col header
  for (const item of preparedLines) {
    totalH += item.nameLines.length * 26 + 32;
  }
  totalH += 22; // dashed divider
  totalH += 30; // bill value
  if (summary.discount > 0) totalH += 28;
  totalH += 38; // grand total
  totalH += 28 + 30 + 30 + 18; // payments + paid + change
  totalH += 66; // savings rounded pill box
  totalH += 30; // item count
  totalH += footerLines.length * 26 + 18; // thank you
  totalH += 36; // Powered by LakBiz POS + bottom padding

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = totalH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  // White paper background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, totalH);
  ctx.fillStyle = "#0f172a";
  ctx.strokeStyle = "#0f172a";

  let y = 32;

  // Draw crisp shopping cart icon centered
  ctx.save();
  ctx.translate(W / 2 - 22, y);
  ctx.lineWidth = 2.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(2, 5);
  ctx.lineTo(9, 5);
  ctx.lineTo(14, 24);
  ctx.lineTo(36, 24);
  ctx.lineTo(41, 10);
  ctx.lineTo(11, 10);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(17, 32, 3, 0, Math.PI * 2);
  ctx.arc(33, 32, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  y += 50;

  // Shop name
  ctx.textAlign = "center";
  ctx.font = `800 26px ${fontFamily}`;
  for (const line of shopNameLines) {
    ctx.fillText(line, W / 2, y);
    y += 34;
  }

  // Address & Phone
  ctx.font = `500 18px ${fontFamily}`;
  ctx.fillStyle = "#1e293b";
  for (const line of addressLines) {
    ctx.fillText(line, W / 2, y);
    y += 24;
  }
  if (business.phone) {
    y += 4;
    ctx.fillText(`${copy.tel} : ${business.phone}`, W / 2, y);
    y += 26;
  }

  // Solid divider
  y += 8;
  ctx.fillStyle = "#0f172a";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();
  y += 28;

  // Bill Number
  ctx.textAlign = "left";
  ctx.font = `700 20px ${fontFamily}`;
  ctx.fillText(`${copy.billNo} :`, PAD, y);
  ctx.textAlign = "right";
  ctx.font = `800 23px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(billNo, W - PAD, y);
  y += 28;

  // Date & Time
  ctx.font = `500 17px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = "left";
  ctx.fillText(date, PAD, y);
  ctx.textAlign = "right";
  ctx.fillText(time, W - PAD, y);
  y += 26;

  // Customer
  ctx.textAlign = "left";
  ctx.font = `600 18px ${fontFamily}`;
  ctx.fillText(`${copy.customer} : ${sale.customerName || ""}`, PAD, y);
  y += 18;

  // 4-Column Table Header
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();
  y += 24;

  const col1 = PAD;
  const col2 = PAD + INNER * 0.48;
  const col3 = PAD + INNER * 0.73;
  const col4 = W - PAD;

  ctx.font = `800 17px ${fontFamily}`;
  ctx.textAlign = "left";
  ctx.fillText(copy.qty, col1, y);
  ctx.textAlign = "right";
  ctx.fillText(copy.retail, col2, y);
  ctx.fillText(copy.ourPrice, col3, y);
  ctx.fillText(copy.amount, col4, y);
  y += 12;

  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();
  y += 26;

  // Item lines
  for (const item of preparedLines) {
    ctx.textAlign = "left";
    ctx.font = `700 20px ${fontFamily}`;
    for (const nLine of item.nameLines) {
      ctx.fillText(nLine, PAD, y);
      y += 26;
    }
    ctx.font = `600 19px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = "left";
    ctx.fillText(item.qty.toFixed(3), col1, y);
    ctx.textAlign = "right";
    ctx.fillText(fmt2(item.retailPrice), col2, y);
    ctx.fillText(fmt2(item.ourPrice), col3, y);
    ctx.font = `800 19px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillText(fmt2(item.lineTotal), col4, y);
    y += 30;
  }

  // Dashed divider
  ctx.save();
  ctx.setLineDash([7, 6]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, y - 8);
  ctx.lineTo(W - PAD, y - 8);
  ctx.stroke();
  ctx.restore();
  y += 20;

  // Totals
  ctx.font = `600 20px ${fontFamily}`;
  ctx.textAlign = "left";
  ctx.fillText(copy.billValue, PAD, y);
  ctx.textAlign = "right";
  ctx.font = `700 20px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(fmt2(summary.grossTotal), W - PAD, y);
  y += 30;

  if (summary.discount > 0) {
    ctx.font = `600 19px ${fontFamily}`;
    ctx.textAlign = "left";
    ctx.fillText(copy.discount, PAD, y);
    ctx.textAlign = "right";
    ctx.font = `600 19px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillText(`-${fmt2(summary.discount)}`, W - PAD, y);
    y += 28;
  }

  ctx.font = `900 24px ${fontFamily}`;
  ctx.textAlign = "left";
  ctx.fillText(copy.grandTotal, PAD, y);
  ctx.textAlign = "right";
  ctx.font = `900 24px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(fmt2(summary.netTotal), W - PAD, y);
  y += 34;

  // Payments
  ctx.textAlign = "center";
  ctx.font = `700 17px ${fontFamily}`;
  ctx.fillStyle = "#334155";
  ctx.fillText(copy.payments, W / 2, y);
  ctx.fillStyle = "#0f172a";
  y += 28;

  ctx.textAlign = "left";
  ctx.font = `600 20px ${fontFamily}`;
  ctx.fillText(paymentMethodText(sale.paymentMethod, receiptLang), PAD + 14, y);
  ctx.textAlign = "right";
  ctx.font = `700 20px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(fmt2(paidDisplay), W - PAD - 14, y);
  y += 28;

  ctx.textAlign = "left";
  ctx.font = `600 20px ${fontFamily}`;
  ctx.fillText(copy.change, PAD + 14, y);
  ctx.textAlign = "right";
  ctx.font = `700 20px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(fmt2(computedChange), W - PAD - 14, y);
  y += 24;

  // Rounded pill box for Your Savings ("ඔබ ලැබූ ලාභය")
  ctx.lineWidth = 2.5;
  drawRoundedRect(ctx, PAD, y, INNER, 52, 16);
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.font = `800 22px ${fontFamily}`;
  ctx.fillText(copy.savings, PAD + 20, y + 34);
  ctx.textAlign = "right";
  ctx.font = `900 27px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(fmt2(summary.totalSavings), W - PAD - 20, y + 35);
  y += 76;

  // Item count + Thank you + Powered by LakBiz POS
  ctx.textAlign = "left";
  ctx.font = `600 18px ${fontFamily}`;
  ctx.fillText(`${copy.itemCount}   ${summary.itemLineCount.toFixed(1)}`, PAD, y);
  y += 32;

  ctx.textAlign = "center";
  ctx.font = `800 20px ${fontFamily}`;
  for (const fLine of footerLines) {
    ctx.fillText(fLine, W / 2, y);
    y += 26;
  }

  ctx.font = `500 15px ${fontFamily}`;
  ctx.fillStyle = "#475569";
  ctx.fillText("Powered by LakBiz POS", W / 2, y + 4);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Failed to encode receipt PNG"));
    }, "image/png");
  });
}

function triggerPngDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export type WhatsAppImageShareOutcome =
  | "shared_native"
  | "copied_and_opened"
  | "downloaded_and_opened";

/**
 * Mobile: sends the crisp PNG receipt directly via native Share Sheet (WhatsApp).
 * Desktop PC: copies the PNG straight to clipboard (or downloads as fallback) and opens WhatsApp chat
 * so the cashier just presses Ctrl+V → Enter.
 */
export async function shareReceiptImageToWhatsApp(
  options: ReceiptImageOptions,
): Promise<WhatsAppImageShareOutcome> {
  const blob = await renderThermalReceiptPng(options);
  const billNo = (options.sale.billNo ?? options.sale.id.slice(0, 8)).replace(/[^a-zA-Z0-9_-]/g, "");
  const filename = `receipt-${billNo}.png`;
  const file = new File([blob], filename, { type: "image/png" });

  // 1. Mobile native file share (Android Chrome / iOS Safari)
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        files: [file],
        title: `${options.business.name} - ${billNo}`,
        text: `${options.business.name} · ${billNo}`,
      });
      return "shared_native";
    } catch (err) {
      // If user dismissed the share sheet, don't fall through to opening a popup.
      if (err instanceof DOMException && err.name === "AbortError") {
        return "shared_native";
      }
    }
  }

  // 2. Desktop PC: copy PNG image directly to clipboard + open WhatsApp chat
  let copied = false;
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === "function" &&
    typeof ClipboardItem !== "undefined"
  ) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      copied = true;
    } catch {
      copied = false;
    }
  }

  if (!copied) {
    triggerPngDownload(blob, filename);
  }

  const chatUrl = whatsappShareUrl("", options.customerPhone);
  window.open(chatUrl, "_blank", "noopener,noreferrer");

  return copied ? "copied_and_opened" : "downloaded_and_opened";
}
