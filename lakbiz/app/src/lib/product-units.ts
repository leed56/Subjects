type ProductUnits = {
  customFields?: Record<string, unknown>;
};

function textField(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** The quantity and unit price on a transaction are expressed in this unit. */
export function productSellingUnit(product: ProductUnits): string {
  return textField(product.customFields?.unit) || "pcs";
}

/** A package description is informational and never changes stock quantities. */
export function productPackageDescription(product: ProductUnits): string {
  return textField(product.customFields?.unitVariant) || textField(product.customFields?.packSize);
}

/** Avoid repeating a measure such as "kg × 1 kg" for loose goods. */
export function distinctPackageDescription(product: ProductUnits): string {
  const description = productPackageDescription(product);
  const unit = productSellingUnit(product).toLowerCase();
  const normalized = description.toLowerCase().replace(/\s+/g, " ");
  if (!description || normalized === unit || normalized === `1 ${unit}`) return "";
  if (unit === "pcs" && normalized === "each") return "";
  return description;
}

/** Measured quantities are already expressed in the measure, not in packages. */
export function isMeasuredSellingUnit(product: ProductUnits): boolean {
  return ["kg", "g", "l", "ml", "m", "metre", "meter", "yard", "yards", "metres", "meters"].includes(
    productSellingUnit(product).toLowerCase(),
  );
}

/** Only products sold by weight (kg / g) should offer weight-entry controls. */
export function isWeightBasedProduct(product: ProductUnits): boolean {
  const unit = productSellingUnit(product).toLowerCase();
  return unit === "kg" || unit === "g";
}

/** Fractional quantities are permitted only for measured selling units. */
export function allowsFractionalQuantity(product: ProductUnits): boolean {
  return isMeasuredSellingUnit(product);
}

/**
 * Clamp and round a POS line quantity according to the product's selling unit.
 * Packaged items (pcs, pack, bottle, box, etc.) enforce whole numbers;
 * measured items (kg, g, l, ml, m) allow up to 3 decimal places.
 */
export function normalizeQuantityForProduct(
  product: ProductUnits,
  rawQty: number,
  maxQty: number,
): number {
  if (!Number.isFinite(rawQty) || rawQty <= 0) return 0;
  const safeMax = Number.isFinite(maxQty) ? Math.max(0, maxQty) : Number.MAX_SAFE_INTEGER;
  const clamped = Math.min(safeMax, rawQty);
  if (allowsFractionalQuantity(product)) {
    return Math.round(clamped * 1000) / 1000;
  }
  return Math.floor(clamped);
}
