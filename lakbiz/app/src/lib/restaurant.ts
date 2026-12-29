import { fromMinorUnits, toMinorUnits } from "@/lib/format";

export type RestaurantOrderChannel = "dine_in" | "takeaway" | "delivery";
export type KotStatus = "queued" | "preparing" | "ready" | "served" | "cancelled";

export type MenuModifier = {
  name: string;
  priceDeltaLkr: number;
};

export type RecipeIngredientLine = {
  ingredientName: string;
  qty: number;
  unit: string;
  unitCostLkr: number;
};

export type RestaurantMenuItem = {
  id: string;
  name: string;
  category: string;
  sellPriceLkr: number;
  station: "Main Kitchen" | "Grill" | "Beverage Bar" | "Bakery";
  modifiers: MenuModifier[];
  recipe: RecipeIngredientLine[];
  active: boolean;
};

export type RestaurantTable = {
  id: string;
  label: string;
  seats: number;
  zone: string;
  activeOrderId?: string;
};

export type RestaurantOrderLine = {
  id: string;
  menuItemId: string;
  name: string;
  qty: number;
  basePriceLkr: number;
  selectedModifiers: MenuModifier[];
  kitchenNote?: string;
  kotStatus: KotStatus;
  station: RestaurantMenuItem["station"];
};

export type RestaurantOrder = {
  id: string;
  orderNo: string;
  channel: RestaurantOrderChannel;
  tableId?: string;
  tableLabel?: string;
  guestCount: number;
  lines: RestaurantOrderLine[];
  serviceChargePercent: number;
  status: "open" | "billed" | "cancelled";
  openedAt: string;
  closedAt?: string;
};

export type FoodWastageEntry = {
  id: string;
  itemName: string;
  qty: number;
  unit: string;
  unitCostLkr: number;
  totalLossLkr: number;
  reason: "spoiled" | "overcooked" | "returned" | "expired" | "prep_trim";
  recordedAt: string;
};

export function calculateRecipeCostLkr(recipe: RecipeIngredientLine[]): number {
  let totalMinor = 0;
  for (const ing of recipe) {
    totalMinor += Math.round(Math.max(0, ing.qty) * toMinorUnits(Math.max(0, ing.unitCostLkr)));
  }
  return fromMinorUnits(totalMinor);
}

export function calculateMenuItemMargin(item: RestaurantMenuItem): {
  recipeCostLkr: number;
  grossProfitLkr: number;
  foodCostPercent: number;
} {
  const recipeCostLkr = calculateRecipeCostLkr(item.recipe);
  const sellMinor = toMinorUnits(Math.max(0, item.sellPriceLkr));
  const costMinor = toMinorUnits(recipeCostLkr);
  const grossProfitLkr = fromMinorUnits(sellMinor - costMinor);
  const foodCostPercent = sellMinor > 0 ? Math.round((costMinor / sellMinor) * 1000) / 10 : 0;
  return { recipeCostLkr, grossProfitLkr, foodCostPercent };
}

export function calculateOrderLineTotalLkr(line: RestaurantOrderLine): number {
  const modMinor = line.selectedModifiers.reduce(
    (acc, m) => acc + toMinorUnits(m.priceDeltaLkr),
    0,
  );
  const unitMinor = toMinorUnits(line.basePriceLkr) + modMinor;
  return fromMinorUnits(Math.round(Math.max(0, line.qty) * unitMinor));
}

export function calculateRestaurantOrderTotals(order: RestaurantOrder): {
  subtotalLkr: number;
  serviceChargeLkr: number;
  grandTotalLkr: number;
} {
  const subtotalMinor = order.lines
    .filter((l) => l.kotStatus !== "cancelled")
    .reduce((acc, l) => acc + toMinorUnits(calculateOrderLineTotalLkr(l)), 0);
  const scRate = order.channel === "dine_in" ? Math.max(0, order.serviceChargePercent) : 0;
  const serviceChargeMinor = Math.round((subtotalMinor * scRate) / 100);
  return {
    subtotalLkr: fromMinorUnits(subtotalMinor),
    serviceChargeLkr: fromMinorUnits(serviceChargeMinor),
    grandTotalLkr: fromMinorUnits(subtotalMinor + serviceChargeMinor),
  };
}

/**
 * Splits a restaurant bill across N guests using integer minor-unit division,
 * ensuring the sum of all split shares equals grandTotalLkr to the exact cent.
 */
export function splitRestaurantBillEqual(grandTotalLkr: number, parts: number): number[] {
  const count = Math.max(1, Math.floor(parts));
  const totalMinor = toMinorUnits(Math.max(0, grandTotalLkr));
  const baseMinor = Math.floor(totalMinor / count);
  const remainder = totalMinor - baseMinor * count;
  const shares: number[] = [];
  for (let i = 0; i < count; i++) {
    shares.push(fromMinorUnits(baseMinor + (i < remainder ? 1 : 0)));
  }
  return shares;
}

export function mergeRestaurantOrders(
  target: RestaurantOrder,
  source: RestaurantOrder,
): RestaurantOrder {
  return {
    ...target,
    guestCount: target.guestCount + source.guestCount,
    lines: [...target.lines, ...source.lines],
  };
}

export function calculateWastageLossLkr(qty: number, unitCostLkr: number): number {
  return fromMinorUnits(Math.round(Math.max(0, qty) * toMinorUnits(Math.max(0, unitCostLkr))));
}
