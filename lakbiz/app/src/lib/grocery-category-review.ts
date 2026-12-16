import { categoriesForSector } from "@/lib/sectors";
import type { Product } from "@/lib/types";

export type CategorySuggestion = {
  productId: string;
  name: string;
  currentCategory: string;
  suggestedCategory: string;
  reason: { en: string; si: string; ta: string };
};

type Rule = {
  match: RegExp;
  exclude?: RegExp;
  category: string;
  aliases?: string[];
  reason: CategorySuggestion["reason"];
};

const rules: readonly Rule[] = [
  {
    match: /\b(?:soya|soy)\s+meat\b/i,
    category: "Soya & Dry Foods",
    reason: { en: "The name identifies a soya product, even when a meat flavour is listed.", si: "රසය මස් ලෙස සඳහන් වුවත් නම සෝයා නිෂ්පාදනයක් බව දක්වයි.", ta: "இறைச்சிச் சுவை குறிப்பிடப்பட்டாலும் பெயர் சோயா பொருளைக் குறிக்கிறது." },
  },
  {
    match: /\b(?:tomato\s+sauce|dark\s+sauce|chilli\s+sauce|soy\s+sauce)\b/i,
    exclude: /\b(?:flavou?red|flavou?r|chips|crisps|biscuits|cookies|noodles|powder)\b/i,
    category: "Sauces & Condiments",
    aliases: ["Sauces", "Condiments"],
    reason: { en: "The name identifies a sauce or condiment.", si: "නම සෝස් හෝ රසකාරකයක් බව දක්වයි.", ta: "பெயர் சாஸ் அல்லது சுவையூட்டியைக் குறிக்கிறது." },
  },
  {
    match: /\b(?:fanta|sprite|pepsi|coca[ -]?cola)\b/i,
    exclude: /\b(?:flavou?red|flavou?r|syrup|biscuits|cookies|chips|powder|ice\s*cream)\b/i,
    category: "Water & Soft Drinks",
    aliases: ["Beverages", "Soft Drinks"],
    reason: { en: "The name matches a soft drink brand.", si: "නම සිසිල් බීම සන්නාමයකට ගැළපේ.", ta: "பெயர் குளிர்பான வர்த்தகப் பெயருடன் பொருந்துகிறது." },
  },
  {
    match: /\bkotmale\s+milky\s+pop\b/i,
    category: "Milk & Dairy",
    aliases: ["Dairy", "Dairy & Eggs", "Frozen Desserts"],
    reason: { en: "The name suggests a dairy product. Check whether it is stored as a frozen dessert.", si: "නම කිරි නිෂ්පාදනයක් ලෙස පෙනේ. ශීත කළ අතුරුපසක්දැයි පරීක්ෂා කරන්න.", ta: "பெயர் பால் பொருளைக் குறிக்கிறது. உறைந்த இனிப்பாகச் சேமிக்கப்படுகிறதா எனச் சரிபார்க்கவும்." },
  },
  {
    match: /\b(?:biscuits?|cookies?|crackers?)\b/i,
    exclude: /\b(?:flavou?red|flavou?r|ice\s*cream|chocolate\s+spread)\b/i,
    category: "Biscuits & Crackers",
    aliases: ["Biscuits", "Cookies", "Biscuits & Snacks"],
    reason: { en: "The name identifies a biscuit, cookie or cracker.", si: "නම බිස්කට්, කුකී හෝ ක්‍රැකර් වර්ගයක් දක්වයි.", ta: "பெயர் பிஸ்கட், குக்கி அல்லது கிராக்கரைக் குறிக்கிறது." },
  },
  {
    match: /\b(?:day\s*light|daylight)\s*\d+\s*w\b/i,
    category: "Household Electrical",
    aliases: ["Electrical", "Electricals"],
    reason: { en: "The wattage and daylight description suggest a household light.", si: "වොට් අගය සහ ඩේලයිට් විස්තරය ගෘහ විදුලි ආලෝකයක් දක්වයි.", ta: "வாட் அளவும் பகல் ஒளி விளக்கமும் வீட்டு மின்விளக்கைக் குறிக்கின்றன." },
  },
  {
    match: /\b(?:pencil\s+sharpener|sharpener\s+metal)\b/i,
    exclude: /\b(?:knife|blade|scissors)\b/i,
    category: "Stationery",
    reason: { en: "The name suggests a stationery sharpener. Confirm its intended use.", si: "නම ලිපිද්‍රව්‍ය තියුණු කරන උපකරණයක් ලෙස පෙනේ. භාවිතය තහවුරු කරන්න.", ta: "பெயர் எழுதுபொருள் சீவியைக் குறிக்கலாம். பயன்பாட்டை உறுதிசெய்யவும்." },
  },
];

export const REVIEW_CATEGORIES = [
  "Soya & Dry Foods", "Sauces & Condiments", "Water & Soft Drinks",
  "Milk & Dairy", "Biscuits & Crackers", "Household Electrical", "Stationery",
] as const;

export function suggestGroceryCategory(product: Pick<Product, "id" | "name" | "category" | "active" | "sectorId">): CategorySuggestion | null {
  if (!product.active || product.sectorId !== "grocery") return null;
  const name = product.name.trim().replace(/\s+/g, " ");
  if (/\b(?:fanta|sprite|pepsi|coca[ -]?cola)\b/i.test(name) &&
      /\b(?:biscuits?|cookies?|crackers?|chips|powder|syrup)\b/i.test(name)) return null;
  const matches = rules.filter((rule) => rule.match.test(name) && !rule.exclude?.test(name));
  if (matches.length !== 1) return null;
  const rule = matches[0];
  const current = product.category.trim().toLowerCase();
  if ([rule.category, ...(rule.aliases ?? [])].some((value) => value.toLowerCase() === current)) return null;
  if (!categoriesForSector("grocery").includes(rule.category)) return null;
  return { productId: product.id, name: product.name, currentCategory: product.category, suggestedCategory: rule.category, reason: rule.reason };
}
