import { normalizeBarcode, normalizeProductName, normalizeSku } from "@/lib/product-form-validation";
import { productPackageDescription, productSellingUnit } from "@/lib/product-units";
import type { Product } from "@/lib/types";

export type IntegrityKind = "barcode" | "sku" | "name" | "missing" | "package" | "variant";
export type IntegrityIssue = {
  key: string;
  kind: IntegrityKind;
  severity: "confirmed" | "possible" | "information";
  value: string;
  products: Product[];
};

const variantFields = ["unit", "brand", "strength", "dosageForm", "model", "size", "color"] as const;

function variantConflict(products: Product[]): boolean {
  const conflictingField = variantFields.some((field) => {
    const values = products.map((product) => normalizeSku(product.customFields[field])).filter(Boolean);
    return new Set(values).size > 1;
  });
  const packages = products.map(productPackageDescription).filter(Boolean).map((value) => measure(value) ?? normalizeSku(value));
  return conflictingField || new Set(packages).size > 1;
}

function measure(value: string): string | null {
  const match = value.trim().match(/^(\d+(?:\.\d+)?)\s*(g|kg|ml|l)$/i);
  if (!match) return null;
  const unit = match[2].toLowerCase();
  const amount = Number(match[1]) * (unit === "kg" || unit === "l" ? 1000 : 1);
  return `${unit === "kg" || unit === "g" ? "g" : "ml"}:${Math.round(amount * 1000)}`;
}

function packageMismatch(product: Product): boolean {
  const declared = measure(productPackageDescription(product));
  if (!declared) return false;
  const nameMeasures = [...product.name.matchAll(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(kg|g|ml|l)\b/gi)]
    .map((match) => measure(`${match[1]} ${match[2]}`)).filter(Boolean);
  return nameMeasures.length > 0 && !nameMeasures.includes(declared);
}

/** Reviews the supplied tenant catalogue without changing any product. */
export function reviewCatalogueIntegrity(products: readonly Product[]): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  for (const kind of ["barcode", "sku", "name"] as const) {
    const groups = new Map<string, Product[]>();
    for (const product of products) {
      const value = kind === "barcode" ? normalizeBarcode(product.customFields.barcode)
        : kind === "sku" ? normalizeSku(product.sku) : normalizeProductName(product.name);
      if (!value || (kind === "name" && value.length < 3)) continue;
      const group = groups.get(value) ?? [];
      group.push(product);
      groups.set(value, group);
    }
    for (const [value, group] of groups) {
      if (group.length < 2) continue;
      issues.push({ key: `${kind}:${value}`, kind, value, products: group, severity: kind === "name" ? "possible" : "confirmed" });
      if (kind !== "name" && variantConflict(group)) {
        issues.push({ key: `variant:${kind}:${value}`, kind: "variant", value, products: group, severity: "possible" });
      }
    }
  }
  for (const product of products) {
    const missing = [!normalizeSku(product.sku) && "SKU", !normalizeBarcode(product.customFields.barcode) && "barcode"].filter(Boolean);
    if (missing.length) issues.push({ key: `missing:${product.id}`, kind: "missing", severity: "information", value: missing.join(" / "), products: [product] });
    if (packageMismatch(product)) {
      issues.push({ key: `package:${product.id}`, kind: "package", severity: "possible",
        value: `${productPackageDescription(product)} · ${productSellingUnit(product)}`, products: [product] });
    }
  }
  const order = { confirmed: 0, possible: 1, information: 2 };
  return issues.sort((a, b) => order[a.severity] - order[b.severity] || a.kind.localeCompare(b.kind) || a.value.localeCompare(b.value));
}
