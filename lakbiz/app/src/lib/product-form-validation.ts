import {validMaterial} from "@/lib/hvac";
import { categoriesForSector, defaultCategoryForSector } from "@/lib/sectors";
import type { ProductInput } from "@/lib/store/types";
import type { Product } from "@/lib/types";

export type ProductField = "name" | "category" | "unit" | "sku" | "barcode" | "buyPrice" | "sellPrice" | "stockQty" | "reorderLevel";
export type ProductError = "quantity" | "required" | "invalidCategory" | "nonNegative" | "sellingPrice" | "duplicateSku" | "duplicateBarcode";
export type ProductErrors = Partial<Record<ProductField, ProductError>>;

export const normalizeSku = (value: unknown) => String(value ?? "").trim().toLowerCase();
export const normalizeBarcode = (value: unknown) => String(value ?? "").trim();
export const normalizeProductName = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

export function validateProductDraft(
  input: ProductInput,
  products: readonly Product[],
  editingId?: string,
  originalCategory?: string,
): ProductErrors {
  const errors: ProductErrors = {};
  if (!input.name.trim()) errors.name = "required";
  if (!input.unit.trim()) errors.unit = "required";
  if (!input.category.trim()) errors.category = "required";
  else if (input.category !== originalCategory &&
    (!categoriesForSector(input.sectorId).includes(input.category) ||
      (input.sectorId === "grocery" && input.category === defaultCategoryForSector("grocery"))))
    errors.category = "invalidCategory";
  for (const field of ["buyPrice", "sellPrice", "stockQty", "reorderLevel"] as const) {
    const value = input[field];
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) errors[field] = "nonNegative";
  }
  if(input.sectorId==="ac_hvac" && input.stockQty>0 && !validMaterial(input.stockQty,input.unit))errors.stockQty="quantity";
  if (!errors.sellPrice && input.sectorId === "grocery" && input.active !== false && input.sellPrice <= 0)
    errors.sellPrice = "sellingPrice";
  const sku = normalizeSku(input.sku);
  const barcode = normalizeBarcode(input.customFields?.barcode);
  for (const product of products) {
    if (product.id === editingId) continue;
    if (sku && normalizeSku(product.sku) === sku) errors.sku = "duplicateSku";
    if (barcode && normalizeBarcode(product.customFields?.barcode) === barcode) errors.barcode = "duplicateBarcode";
  }
  return errors;
}

export function possibleProductNameMatches(name: string, products: readonly Product[], editingId?: string): Product[] {
  const normalized = normalizeProductName(name);
  return normalized.length < 3 ? [] : products.filter((p) => p.id !== editingId && normalizeProductName(p.name) === normalized);
}

export function productMargin(buyPrice: number, sellPrice: number): { profit: number; margin: number } | null {
  if (!Number.isFinite(buyPrice) || !Number.isFinite(sellPrice) || buyPrice <= 0 || sellPrice <= 0) return null;
  const profit = sellPrice - buyPrice;
  return { profit, margin: profit / sellPrice * 100 };
}
