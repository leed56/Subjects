import { normalizeBarcode, normalizeSku } from "@/lib/product-form-validation";
import type { Product } from "@/lib/types";

export type PosBarcodeMatch =
  | { status: "none" }
  | { status: "ambiguous"; products: Product[] }
  | { status: "matched"; product: Product; match: "exact" | "suffix" };

/** Prefer exact identifiers. Only a unique numeric suffix of at least eight digits may match. */
export function matchPosBarcode(code: string, products: readonly Product[]): PosBarcodeMatch {
  const raw = normalizeBarcode(code);
  if (!raw) return { status: "none" };
  const exact = products.filter((p) => normalizeBarcode(p.customFields.barcode) === raw ||
    (normalizeSku(p.sku) !== "" && normalizeSku(p.sku) === normalizeSku(raw)));
  if (exact.length > 1) return { status: "ambiguous", products: exact };
  if (exact.length === 1) return { status: "matched", product: exact[0], match: "exact" };
  if (!/^\d{8,}$/.test(raw)) return { status: "none" };
  const suffix = products.filter((p) => {
    const barcode = normalizeBarcode(p.customFields.barcode);
    return /^\d+$/.test(barcode) && barcode.length > raw.length && barcode.endsWith(raw);
  });
  if (suffix.length > 1) return { status: "ambiguous", products: suffix };
  return suffix.length === 1 ? { status: "matched", product: suffix[0], match: "suffix" } : { status: "none" };
}
