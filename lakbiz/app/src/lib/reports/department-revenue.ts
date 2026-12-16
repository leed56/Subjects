import type { Sale } from "@/lib/store/types";
import type { Product } from "@/lib/types";

export type RevenueDepartmentId =
  | "chicken"
  | "grinding"
  | "spices"
  | "maliban"
  | "munchee"
  | "edinburgh"
  | "rice_dry"
  | "dairy_eggs"
  | "beverages"
  | "vegetables"
  | "household"
  | "other";

export interface RevenueDepartmentMeta {
  id: RevenueDepartmentId;
  en: string;
  si: string;
  ta: string;
  icon: string;
}

export const REVENUE_DEPARTMENTS: readonly RevenueDepartmentMeta[] = [
  { id: "chicken", en: "Chicken & Poultry", si: "කුකුල් මස් / කුකුළු නිෂ්පාදන", ta: "கோழி & பண்ணை இறைச்சி", icon: "🍗" },
  { id: "grinding", en: "Grinding Services", si: "ඇඹරුම් සේවා", ta: "அரைவை சேவைகள்", icon: "⚙️" },
  { id: "spices", en: "Spices & Mill Packs", si: "කුළුබඩු සහ ඇඹරුම් පැකට්", ta: "மசாலா & தூள் வகைகள்", icon: "🌶️" },
  { id: "maliban", en: "Maliban Products", si: "මැලිබන් නිෂ්පාදන", ta: "மாலிபன் பொருட்கள்", icon: "🍪" },
  { id: "munchee", en: "Munchee Products", si: "මන්චි නිෂ්පාදන", ta: "மஞ்சி பொருட்கள்", icon: "🥨" },
  { id: "edinburgh", en: "Edinburgh (ED) Products", si: "එඩින්බරෝ (ED) නිෂ්පාදන", ta: "எடின்பரோ (ED) பொருட்கள்", icon: "🥫" },
  { id: "rice_dry", en: "Rice, Flour & Dry Goods", si: "හාල්, පිටි සහ වියළි ආහාර", ta: "அரிசி, மாவு & உலர் பொருட்கள்", icon: "🌾" },
  { id: "dairy_eggs", en: "Dairy & Eggs", si: "කිරි සහ බිත්තර", ta: "பால் & முட்டை", icon: "🥛" },
  { id: "beverages", en: "Beverages & Tea", si: "පාන වර්ග සහ තේ", ta: "பானங்கள் & தேநீர்", icon: "🥤" },
  { id: "vegetables", en: "Vegetables & Produce", si: "එළවළු සහ පලතුරු", ta: "காய்கறிகள் & பழங்கள்", icon: "🥬" },
  { id: "household", en: "Household & Care", si: "ගෘහ භාණ්ඩ සහ පිරිසිදුකාරක", ta: "வீட்டுப் பொருட்கள்", icon: "🧼" },
  { id: "other", en: "Other Grocery", si: "වෙනත් සිල්ලර භාණ්ඩ", ta: "பிற மளிகைப் பொருட்கள்", icon: "🛒" },
] as const;

export interface ItemRevenueRow {
  productId: string;
  productName: string;
  category: string;
  department: RevenueDepartmentId;
  qty: number;
  revenue: number;
  profit: number;
  lineCount: number;
}

export type CategoryChange = {
  id: string;
  productId: string;
  previousCategory: string | null;
  recordedAt: string;
};

/** Changes are ordered by time so the first change after a sale supplies its prior category. */
export function categoryAtSale(
  productId: string,
  saleDate: string,
  currentCategory: string,
  changes: readonly CategoryChange[],
): string {
  const saleTime = Date.parse(saleDate);
  if (!Number.isFinite(saleTime)) return currentCategory;
  let earliest: CategoryChange | undefined;
  let earliestTime = Infinity;
  for (const change of changes) {
    const time = Date.parse(change.recordedAt);
    if (change.productId === productId && time >= saleTime && time < earliestTime) {
      earliest = change;
      earliestTime = time;
    }
  }
  return earliest ? earliest.previousCategory ?? "General" : currentCategory;
}

export interface DepartmentRevenueSummary {
  meta: RevenueDepartmentMeta;
  revenue: number;
  profit: number;
  qty: number;
  lineCount: number;
  sharePct: number;
  items: ItemRevenueRow[];
}

const CHICKEN_RE =
  /\b(chicken|broiler|drumstick|drumsticks|breast|wings?|thighs?|gizzard|liver|parent\s*bird|parent\s*broiler|layer\s*bird|farm\s*chicken|skinless|curry\s*cut|kukul|poultry|bairaha)\b|කුකුල්|කුකුළු|බ්‍රොයිලර්|கோழி/i;

/**
 * Exclude chicken-flavoured instant noodles, soya meat, soup cubes, curry
 * powders, sauces, and dried/canned fish so ONLY real chicken & poultry
 * products appear under Chicken & Poultry.
 */
const NON_POULTRY_EXCLUDE_RE =
  /\b(noodle|noodles|kottu\s*mee|raman|ramen|maggi|prima\s*stella|soya|lanka\s*soy|lankasoy|soup|cube|cubes|knorr|know\s+chicken|masala|curry\s*powder|seasoning|sauce|sause|paste|flavour|flavor|chips|cracker|biscuit|karawala|mackerel|fish|tuna|sardine|sprats|cuttlefish)\b/i;

export function isGenuinePoultryProduct(productName: string, product?: Product): boolean {
  const explicit = String(product?.customFields?.revenueGroup ?? "").trim().toLowerCase();
  if (explicit === "chicken") return true;
  if (explicit && explicit !== "chicken") return false;
  if (NON_POULTRY_EXCLUDE_RE.test(productName)) return false;
  return CHICKEN_RE.test(productName);
}

const GRINDING_RE =
  /\b(grinding|milling|mill\s*charge|grind\s*service)\b|ඇඹරුම්|ඇඹරීම|அரைவை/i;

const MALIBAN_RE = /\bmaliban\b|මැලිබන්|மாலிபன்/i;
const MUNCHEE_RE = /\bmunchee\b|මන්චි|மஞ்சி/i;
const EDINBURGH_RE = /\b(edinburgh|edinborough|ed)\b|එඩින්බරෝ/i;

const SPICES_RE =
  /\b(spice|chilli|chili|turmeric|curry\s*powder|pepper|coriander|cumin|masala|cinnamon|cardamom|clove|goraka|fennel|fenugreek|mustard|seasoning|miris|kaha|thunapaha|gammiris)\b|මිරිස්|කහ|තුනපහ|ගම්මිරිස්|කුළුබඩු|மசாலா/i;

const RICE_DRY_RE =
  /\b(rice|samba|nadu|kekulu|basmati|flour|atta|kurakkan|dhal|parippu|sugar|salt|noodle|pasta|soya|gram|lentil|coconut\s*oil|oil)\b|හාල්|සහල්|පිටි|පරිප්පු|සීනි|ලුණු/i;

const DAIRY_EGGS_RE =
  /\b(milk|curd|yoghurt|yogurt|butter|cheese|egg|eggs|anchor|ratthi|pelwatte|highland|kotmale|ambewela)\b|කිරි|බිත්තර|මුදවපු/i;

const BEVERAGES_RE =
  /\b(tea|coffee|nescafe|dilmah|watawala|zesta|laojee|soda|water|juice|drink|beverage|beverages|cordial|sunquick|kist|ribena|faluda|milo|nestomalt|coca\s*cola|cola|pepsi|sprite|fanta|7up|mountain\s*dew|red\s*bull|elephant\s*house|necto|ginger\s*beer|egb)\b|තේ|කෝපි|පාන|தேநீர்|பானம்/i;

const VEGETABLES_RE =
  /\b(vegetable|vegetables|produce|potato|potatoes|onion|onions|garlic|ginger|tomato|tomatoes|carrot|carrots|leeks?|cabbage|beans?|brinjal|eggplant|pumpkin|okra|bandakka|dambala|beetroot|radish|cucumber|capsicum|green\s*chilli|lime|lemon|banana|plantain|papaya|mango|pineapple|gotukola|mukunuwenna|kankun|spinach|curry\s*leaves|karapincha|rampe|pandan|pol|coconut)\b|එළවළු|අර්තාපල්|ලූනු|සුදු\s*ලූනු|තක්කාලි|කැරට්|බෝංචි|ගෝවා|වට්ටක්කා|බණ්ඩක්කා|වම්බටු|දෙහි|පොල්|காய்கறி|உருளை|வெங்காயம்|தக்காளி|கரட்/i;

const NON_PRODUCE_EXCLUDE_RE =
  /\b(sauce|sause|paste|chips|crisp|powder|biscuit|cracker|jam|cordial|juice|oil|milk|soap)\b/i;

const HOUSEHOLD_RE =
  /\b(soap|detergent|shampoo|toothpaste|sunlight|lifebuoy|signal|clogr|vim|harpic|dettol|tissue|diaper|pampers|clean|wash|dishwash|coil|mosquito)\b|සබන්|දත්\s*බෙහෙත්/i;

export function classifyRevenueDepartment(
  productName: string,
  product?: Product,
): RevenueDepartmentId {
  const explicit = String(product?.customFields?.revenueGroup ?? "").trim().toLowerCase();
  if (
    explicit === "chicken" ||
    explicit === "grinding" ||
    explicit === "spices" ||
    explicit === "maliban" ||
    explicit === "munchee" ||
    explicit === "edinburgh" ||
    explicit === "rice_dry" ||
    explicit === "dairy_eggs" ||
    explicit === "beverages" ||
    explicit === "vegetables" ||
    explicit === "household"
  ) {
    return explicit;
  }

  const sku = (product?.sku ?? "").toUpperCase();
  const category = product?.category ?? "";
  const combined = `${productName} ${category}`;

  // 1. Grinding Services (highest priority so "Coffee Seeds Grinding" counts under Grinding, not Beverages!)
  if (
    product?.customFields?.serviceType === "grinding" ||
    sku.startsWith("GRC-SVC-GRIND") ||
    category.toLowerCase().includes("grinding") ||
    GRINDING_RE.test(productName)
  ) {
    return "grinding";
  }

  // 2. Chicken & Poultry (real poultry/broiler/parts only — excludes chicken-flavoured noodles, soya, soup cubes)
  if (isGenuinePoultryProduct(productName, product)) {
    return "chicken";
  }

  // 3. Key Sri Lankan FMCG Brands (Maliban, Munchee, Edinburgh / ED)
  if (MALIBAN_RE.test(productName)) return "maliban";
  if (MUNCHEE_RE.test(productName)) return "munchee";
  if (EDINBURGH_RE.test(productName)) return "edinburgh";

  // 4. Spices & Mill Packs
  if (SPICES_RE.test(combined)) return "spices";

  // 5. Dairy & Eggs
  if (DAIRY_EGGS_RE.test(combined)) return "dairy_eggs";

  // 6. Beverages
  if (BEVERAGES_RE.test(combined)) return "beverages";

  // 7. Vegetables & Produce (exclude processed sauces, oils, chips, powders)
  if (!NON_PRODUCE_EXCLUDE_RE.test(productName) && VEGETABLES_RE.test(combined)) {
    return "vegetables";
  }

  // 8. Rice, Flour & Dry Goods
  if (RICE_DRY_RE.test(combined)) return "rice_dry";

  // 8. Household & Personal Care
  if (HOUSEHOLD_RE.test(combined)) return "household";

  return "other";
}

export function buildDepartmentRevenueReport(
  sales: Sale[],
  products: Product[],
  categoryChanges: readonly CategoryChange[] = [],
): {
  totalRevenue: number;
  totalProfit: number;
  departments: DepartmentRevenueSummary[];
  items: ItemRevenueRow[];
} {
  const productById = new Map(products.map((p) => [p.id, p]));
  const changesByProduct = new Map<string, CategoryChange[]>();
  for (const change of categoryChanges) {
    const list = changesByProduct.get(change.productId) ?? [];
    list.push(change);
    changesByProduct.set(change.productId, list);
  }
  const itemMap = new Map<string, ItemRevenueRow>();

  for (const sale of sales) {
    const grossLinesTotal = sale.lines.reduce((s, l) => s + l.unitPrice * l.qty, 0);
    const discountRatio =
      grossLinesTotal > 0 && sale.discount && sale.discount > 0
        ? Math.max(0, 1 - sale.discount / grossLinesTotal)
        : 1;

    for (const line of sale.lines) {
      const currentProduct = productById.get(line.productId);
      const category = categoryAtSale(line.productId, sale.date, currentProduct?.category ?? "General", changesByProduct.get(line.productId) ?? []);
      const product = currentProduct ? { ...currentProduct, category } : undefined;
      const lineRevenue = line.unitPrice * line.qty * discountRatio;
      const lineCost = (line.buyPrice || 0) * line.qty;
      const lineProfit = lineRevenue - lineCost;
      const department = classifyRevenueDepartment(line.productName, product);
      const key = JSON.stringify([line.productId || line.productName.toLowerCase(), category, department]);
      const existing = itemMap.get(key);
      if (existing) {
        existing.qty += line.qty;
        existing.revenue += lineRevenue;
        existing.profit += lineProfit;
        existing.lineCount += 1;
      } else {
        itemMap.set(key, {
          productId: line.productId,
          productName: line.productName,
          category,
          department,
          qty: line.qty,
          revenue: lineRevenue,
          profit: lineProfit,
          lineCount: 1,
        });
      }
    }
  }

  const items = Array.from(itemMap.values()).sort((a, b) => b.revenue - a.revenue);
  const totalRevenue = items.reduce((s, i) => s + i.revenue, 0);
  const totalProfit = items.reduce((s, i) => s + i.profit, 0);

  const grouped = new Map<RevenueDepartmentId, ItemRevenueRow[]>();
  for (const item of items) {
    const list = grouped.get(item.department) ?? [];
    list.push(item);
    grouped.set(item.department, list);
  }

  const departments: DepartmentRevenueSummary[] = REVENUE_DEPARTMENTS.map((meta) => {
    const deptItems = grouped.get(meta.id) ?? [];
    const revenue = deptItems.reduce((s, i) => s + i.revenue, 0);
    const profit = deptItems.reduce((s, i) => s + i.profit, 0);
    const qty = deptItems.reduce((s, i) => s + i.qty, 0);
    const lineCount = deptItems.reduce((s, i) => s + i.lineCount, 0);
    return {
      meta,
      revenue,
      profit,
      qty,
      lineCount,
      sharePct: totalRevenue > 0 ? (revenue / totalRevenue) * 100 : 0,
      items: deptItems,
    };
  }).sort((a, b) => b.revenue - a.revenue);

  return { totalRevenue, totalProfit, departments, items };
}
