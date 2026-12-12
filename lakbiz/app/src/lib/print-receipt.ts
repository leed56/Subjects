"use client";

/**
 * Prints a single receipt DOM element inside a clean, self-contained hidden
 * iframe so the surrounding POS page (product grid, sidebar, etc.) can NEVER
 * generate extra blank pages or repeat a `position: fixed` receipt across pages.
 */
export function printThermalElement(
  element: HTMLElement | null,
  width: "80mm" | "58mm" = "80mm",
): boolean {
  if (typeof window === "undefined" || !element) return false;

  // Remove any stale print frame from a previous print call.
  const existing = document.getElementById("lakbiz-thermal-print-frame");
  if (existing) existing.remove();

  const iframe = document.createElement("iframe");
  iframe.id = "lakbiz-thermal-print-frame";
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    return false;
  }

  // Copy active stylesheets so Tailwind utilities & Sinhala/Tamil web fonts render crisply.
  const styleNodes = Array.from(
    document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>(
      'link[rel="stylesheet"], style',
    ),
  )
    .map((node) => node.outerHTML)
    .join("\n");

  const pageWidthMm = width === "58mm" ? "58mm" : "80mm";
  const contentWidthMm = width === "58mm" ? "52mm" : "76mm";
  const padRule = width === "58mm" ? "1.5mm 0.5mm" : "2mm 1mm";

  doc.open();
  doc.write(`<!DOCTYPE html>
<html lang="si">
<head>
  <meta charset="utf-8" />
  <title>LakBiz Receipt</title>
  ${styleNodes}
  <style>
    @page {
      size: ${pageWidthMm} auto;
      margin: 0;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: ${pageWidthMm} !important;
      height: auto !important;
      min-height: 0 !important;
      background: #ffffff !important;
      color: #000000 !important;
      overflow: visible !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .lakbiz-single-receipt-root {
      position: static !important;
      width: ${contentWidthMm} !important;
      max-width: ${contentWidthMm} !important;
      margin: 0 auto !important;
      padding: ${padRule} !important;
      box-sizing: border-box !important;
      box-shadow: none !important;
      border: none !important;
      border-radius: 0 !important;
      background: #ffffff !important;
      color: #000000 !important;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    .lakbiz-single-receipt-root * {
      color: #000000 !important;
      border-color: #000000 !important;
    }
  </style>
</head>
<body>
  <div class="lakbiz-single-receipt-root">${element.innerHTML}</div>
</body>
</html>`);
  doc.close();

  const cleanup = () => {
    window.setTimeout(() => {
      iframe.remove();
    }, 300);
  };

  win.addEventListener("afterprint", cleanup, { once: true });

  // Wait one frame for styles/fonts inside the iframe to settle, then print ONCE.
  window.setTimeout(() => {
    try {
      win.focus();
      win.print();
    } catch {
      iframe.remove();
    }
  }, 150);

  return true;
}
