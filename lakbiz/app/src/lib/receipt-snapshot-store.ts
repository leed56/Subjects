const MAX_RETAIL_SNAPSHOTS = 500;
const RECEIPT_WIDTH_KEY = "lakbiz-pos-receipt-width";
const RECEIPT_FORMAT_KEY = "lakbiz-receipt-format";

function retailPricesKey(orgId: string): string {
  return `lakbiz:sale-retail-prices:${orgId}`;
}

type StoredRetailSnapshots = Record<string, Record<string, number>>;

/**
 * Saves the exact sale-time retail prices (MRP / catalogue sellPrice at the moment
 * of checkout) so future reprints compute `ඔබ ලැබූ ලාභය` using original sale-time
 * prices rather than today's edited catalogue prices.
 */
export function recordSaleRetailPrices(
  orgId: string,
  saleId: string,
  retailPriceByProductId: Record<string, number>,
): void {
  if (typeof window === "undefined" || !orgId || !saleId) return;
  try {
    const raw = window.localStorage.getItem(retailPricesKey(orgId));
    const parsed: StoredRetailSnapshots = raw ? (JSON.parse(raw) as StoredRetailSnapshots) : {};
    parsed[saleId] = { ...retailPriceByProductId };
    const keys = Object.keys(parsed);
    if (keys.length > MAX_RETAIL_SNAPSHOTS) {
      const excess = keys.length - MAX_RETAIL_SNAPSHOTS;
      for (let i = 0; i < excess; i += 1) {
        delete parsed[keys[i]];
      }
    }
    window.localStorage.setItem(retailPricesKey(orgId), JSON.stringify(parsed));
  } catch {
    // Ignore storage quota errors
  }
}

export function readSaleRetailPrices(
  orgId: string | null | undefined,
  saleId: string,
): Record<string, number> | undefined {
  if (typeof window === "undefined" || !orgId || !saleId) return undefined;
  try {
    const raw = window.localStorage.getItem(retailPricesKey(orgId));
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as StoredRetailSnapshots;
    const found = parsed[saleId];
    return found && typeof found === "object" ? found : undefined;
  } catch {
    return undefined;
  }
}

export function readPreferredThermalWidth(): "80mm" | "58mm" {
  if (typeof window === "undefined") return "80mm";
  try {
    const w = window.localStorage.getItem(RECEIPT_WIDTH_KEY);
    if (w === "58mm" || w === "80mm") return w;
    const fmt = window.localStorage.getItem(RECEIPT_FORMAT_KEY);
    if (fmt === "thermal-58") return "58mm";
  } catch {
    // ignore
  }
  return "80mm";
}

export function writePreferredThermalWidth(width: "80mm" | "58mm"): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RECEIPT_WIDTH_KEY, width);
    window.localStorage.setItem(
      RECEIPT_FORMAT_KEY,
      width === "58mm" ? "thermal-58" : "thermal-80",
    );
  } catch {
    // ignore
  }
}
