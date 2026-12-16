import type { Product } from "@/lib/types";

/** Current catalogue valuation in the stored selling unit. No pack conversions are inferred. */
export function inventoryValuation(products: readonly Product[], canSeeFinancials: boolean) {
  const active = products.filter((p) => p.active);
  let readyCount = 0;
  let missingSellingPriceCount = 0;
  let missingCostCount = 0;
  let missingCostWithStockCount = 0;
  let negativeStockCount = 0;
  let inactiveWithStockCount = 0;
  let retailValue = 0;
  let costValue = 0;
  for (const product of products) {
    if (!product.active) {
      if (product.stockQty > 0) inactiveWithStockCount++;
      continue;
    }
    const qty = Number.isFinite(product.stockQty) ? product.stockQty : 0;
    const hasSellPrice = Number.isFinite(product.sellPrice) && product.sellPrice > 0;
    const hasCost = canSeeFinancials && Number.isFinite(product.buyPrice) && product.buyPrice > 0;
    if (!hasSellPrice) missingSellingPriceCount++;
    if (canSeeFinancials && !hasCost) missingCostCount++;
    if (qty < 0) negativeStockCount++;
    if (qty <= 0) continue;
    if (hasSellPrice) {
      readyCount++;
      retailValue += qty * product.sellPrice;
    }
    if (canSeeFinancials) {
      if (hasCost) costValue += qty * product.buyPrice;
      else missingCostWithStockCount++;
    }
  }
  return {
    activeCount: active.length, readyCount, missingSellingPriceCount, negativeStockCount, inactiveWithStockCount,
    retailValue, costValue: canSeeFinancials ? costValue : null,
    missingCostCount: canSeeFinancials ? missingCostCount : null,
    missingCostWithStockCount: canSeeFinancials ? missingCostWithStockCount : null,
  };
}
