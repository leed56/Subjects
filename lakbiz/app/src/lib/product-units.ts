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
