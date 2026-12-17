"use client";

import Link from "next/link";
import { useAuth } from "@/components/auth-provider";
import { notifyLocalPosChanged, POS_CHANGED } from "@/lib/offline/local-pos";
import { enqueueSale, listSales, readSnapshot, type PosSale } from "../../../public/pos-offline-db.js";
import { canUseLocalGroceryPos } from "@/lib/offline/local-pos-access";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { setBottomBarOccupied } from "@/components/shell/bottom-bar-overlay";
import { ProductConditionBadge } from "@/components/product-condition-badge";
import { BarcodeCameraScanner } from "@/components/product/barcode-camera-scanner";
import {
  isDesktopHardwareScannerPreferred,
  useHardwareBarcodeScanner,
} from "@/hooks/use-hardware-barcode-scanner";
import { HeldSaleDraftsDialog } from "@/components/sales/held-sale-drafts-dialog";
import {
  CashShiftDrawer,
  readOpenCashShift,
  recordMixedSaleCashPortion,
  type CashShiftRecord,
} from "@/components/sales/cash-shift-drawer";
import { GrindingServiceDrawer, type GrindingAddPayload } from "@/components/sales/grinding-service-drawer";
import { WeightEntryDialog } from "@/components/sales/weight-entry-dialog";
import {
  PosReceiptModal,
  type CompletedPosReceiptSnapshot,
} from "@/components/receipts/pos-receipt-modal";
import { AdvancedSaleSelector, type AdvancedSaleLineState } from "@/components/sales/advanced-sale-selector";
import { GroceryCategoryArt } from "@/components/sales/grocery-product-art";
import { matchPosBarcode } from "@/lib/pos-barcode-match";
import { updatePosCatalogueDetails } from "@/lib/supabase/pos-catalogue-details";
import {
  ProBadge,
  ProButton,
  ProCard,
  ProEmptyState,
  ProLoadingState,
  ProMain,
  ProPageHeader,
  ProStatCard,
} from "@/components/ui/pro-shell";
import { BillsIcon, CostingIcon, SalesIcon } from "@/components/ui/icons";
import { WriteDisabledHint } from "@/components/write-disabled-hint";
import { LK_BANKS } from "@/lib/banks";
import { customerPrimaryLabel } from "@/lib/contact-type";
import { effectiveUnitPrice } from "@/lib/company-pricing";
import { formatLkr } from "@/lib/format";
import { buildRetailDashboardIntelligence } from "@/lib/dashboard/retail-intelligence";
import { buildQuoteTextFromLines, whatsappShareUrl } from "@/lib/invoice";
import { sendApiWhatsApp } from "@/lib/messaging";
import { useWhatsAppApiConfigured } from "@/lib/messaging/use-sms-api-configured";
import { sectorAllowsApiWhatsApp } from "@/lib/messaging/wasender-sectors";
import { isValidSlMobile } from "@/lib/messaging/phone";
import { useLocale } from "@/lib/i18n/locale-provider";
import {
  groceryCategoryLabel,
  groceryProductLabel,
  groceryProductSearchText,
  groceryProductQuantityLabel,
  groceryProductUnitDescription,
  groceryUi,
  type GroceryUiKey,
} from "@/lib/grocery-localization";
import { productSellingUnit } from "@/lib/product-units";
import { PAYMENT_OPTIONS, paymentLabel } from "@/lib/i18n/payment";
import { buildSaleInventoryAllocationLine } from "@/lib/inventory-sale-allocation";
import {
  clearGroceryTestBills as clearCloudGroceryTestBills,
  deleteGroceryTestBill as deleteCloudGroceryTestBill,
  fetchGroceryTestBills,
  saveGroceryTestBill,
  type GroceryTestBill,
} from "@/lib/grocery-test-bills";
import {
  summarizeSaleTenders,
  validateSaleTenders,
} from "@/lib/sale-tender";
import {
  buildCheckoutTenders,
  type CheckoutTenderKind,
} from "@/lib/retail-tender-checkout";
import { computeCustomerCreditCheckout } from "@/lib/customer-credit-checkout";
import { isGenuinePoultryProduct } from "@/lib/reports/department-revenue";
import { useAppStore } from "@/lib/store/use-app-store";
import {
  deleteSaleDraft,
  saleDraftErrorMessage,
  saveSaleDraft,
  type SaleDraft,
  type SaleDraftPayload,
} from "@/lib/supabase/sale-drafts";
import { loadAppData, saveAppData } from "@/lib/store/storage";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import { pullBusinessData } from "@/lib/supabase/business-sync-v2";
import {
  drainPendingPostSaleTasks,
  enqueuePostSaleTask,
  readPendingPostSaleTasks,
  writePendingPostSaleTasks,
} from "@/lib/offline/post-sale-tasks";
import {
  readSaleRetailPrices,
  recordSaleRetailPrices,
} from "@/lib/receipt-snapshot-store";
import {
  finalizeSaleWithTenders,
  type AtomicSaleLine,
} from "@/lib/supabase/sale-tender-client";
import {
  flushOfflineAtomicSales,
  isLikelyOfflineOrNetworkError,
  readOfflineAtomicSales,
  resolveOfflineSettlementReview,
  type OfflineAtomicSaleEntry,
} from "@/lib/offline/atomic-sale-queue";
import { useOnlineStatus } from "@/lib/offline/connectivity";
import { useWriteAccess } from "@/lib/subscription/use-can-write";
import type { Product, ProductCondition } from "@/lib/types";
import { splitInclusiveTotal } from "@/lib/vat";

type CheckoutPayment = CheckoutTenderKind;
type ConditionFilter = "all" | ProductCondition;

interface ParkedBill {
  id: string;
  slotNo: number;
  label: string;
  parkedAt: string;
  itemCount: number;
  total: number;
  cart: Record<string, number>;
  cartOrder: string[];
  priceOverrides: Record<string, number>;
  nameOverrides: Record<string, string>;
  discount: number;
  cashReceived: number | "";
  payment: CheckoutPayment;
  splitPayment: boolean;
  secondaryPayment: CheckoutPayment;
  secondaryAmount: number | "";
  customerId: string;
  walkInName: string;
  walkInPhone: string;
  chequeNo: string;
  chequeBank: string;
  chequeDate: string;
  postDated: boolean;
}

function parkedBillsKey(orgId: string | null) {
  return `lakbiz-parked-bills:${orgId || "default"}`;
}

function readParkedBills(orgId: string | null): ParkedBill[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(parkedBillsKey(orgId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ParkedBill[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeParkedBills(orgId: string | null, bills: ParkedBill[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(parkedBillsKey(orgId), JSON.stringify(bills.slice(0, 12)));
  } catch {
    // ignore storage quota errors
  }
}

const ADVANCED_RETAIL_SECTORS = new Set(["pharmacy", "mobile_shop", "electronics", "footwear"]);
const FAST_RETAIL_SECTORS = new Set(["pharmacy", "grocery"]);
const SUCCESS_STORAGE_KEY = "lakbiz-atomic-sale-success";

const GROCERY_CATEGORY_CHIPS = [
  { name: "Meat & Poultry", matches: ["meat", "poultry", "chicken", "broiler", "seafood", "frozen"] },
  { name: "Spices & Seasoning", matches: ["spice", "seasoning", "grinding"] },
  { name: "Rice, Flour & Dry Goods", matches: ["rice", "flour", "grain", "sugar", "salt", "dry"] },
  { name: "Fruits", matches: ["fruit"] },
  { name: "Vegetables", matches: ["vegetable"] },
  { name: "Dairy", matches: ["dairy", "milk", "egg"] },
  { name: "Bakery", matches: ["bread", "bakery"] },
  { name: "Coconut Products", matches: ["coconut"] },
  { name: "Beverages", matches: ["beverage", "drink", "juice", "water"] },
  { name: "Household", matches: ["household", "clean", "home"] },
] as const;

function isPoultryOrMeatProduct(product: Product): boolean {
  return isGenuinePoultryProduct(product.name, product);
}

function matchesGroceryCategory(product: Product, chip: string): boolean {
  if (chip === "Meat & Poultry" && isPoultryOrMeatProduct(product)) return true;
  const category = (product.category ?? "").toLowerCase();
  const definition = GROCERY_CATEGORY_CHIPS.find((candidate) => candidate.name === chip);
  return definition ? definition.matches.some((word) => category.includes(word)) : false;
}

function clientId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function productSearchText(product: Product, includeGroceryAliases = false): string {
  const source = [
    product.name,
    product.sku,
    product.category,
    product.customFields.barcode,
    product.customFields.genericName,
    product.customFields.brand,
    product.customFields.model,
    product.customFields.strength,
    product.customFields.packSize,
    product.customFields.partNo,
    product.customFields.oemNo,
    product.customFields.fitment,
    product.customFields.supplierPartNo,
    product.customFields.compatibleModels,
    product.customFields.binLocation,
    product.customFields.jobTag,
  ]
    .filter(Boolean)
    .map(String)
    .join(" ")
    .toLowerCase();
  return includeGroceryAliases ? `${source} ${groceryProductSearchText(product)}` : source;
}

function productSearchRank(product: Product, query: string): number {
  const sku = (product.sku ?? "").trim().toLowerCase();
  const barcode = String(product.customFields.barcode ?? "").trim().toLowerCase();
  if ((sku && sku === query) || (barcode && barcode === query)) return 0;
  if ((sku && sku.endsWith(query)) || (barcode && barcode.endsWith(query))) return 1;
  if (
    (sku && sku.startsWith(query)) ||
    (barcode && barcode.startsWith(query)) ||
    product.name.toLowerCase().startsWith(query)
  ) {
    return 2;
  }
  return 3;
}

function boolField(value: unknown): boolean {
  return value === true || (typeof value === "string" && value.trim().toLowerCase() === "true");
}

function groceryTestCopy(locale: string) {
  if (locale === "si") {
    return {
      toggleOn: "පරීක්ෂණ මාදිලිය",
      toggleOff: "පරීක්ෂණ මාදිලියෙන් ඉවත් වන්න",
      banner: "පරීක්ෂණ මාදිලිය · සැබෑ විකිණීමක් නොවේ",
      description: "පරීක්ෂණ බිල්පත් ඔබේ වෙළඳසැලේ පුරනය වී ඇති සියලුම උපාංගවලින් දැකිය හැක. සැබෑ විකුණුම්, තොගය, ගෙවීම් හෝ බදු වාර්තා වෙනස් නොවේ.",
      history: "පරීක්ෂණ බිල්",
      save: "පරීක්ෂණ බිල් සුරකින්න",
      update: "පරීක්ෂණ බිල් යාවත්කාලීන කරන්න",
      edit: "සංස්කරණය",
      remove: "මකන්න",
      clear: "සියල්ල මකන්න",
      empty: "තවම පරීක්ෂණ බිල් නැත.",
      sharedInfo: "වෙළඳසැලේ කණ්ඩායම සමඟ සමමුහුර්ත වේ · සැබෑ ගනුදෙනුවලට ඇතුළත් නොවේ",
      noPayment: "මෙය පරීක්ෂණ බිල්පතක් පමණි. ගනුදෙනුකරු, ගෙවීම, තොගය හෝ සැබෑ ඉන්වොයිසියක් සුරැකෙන්නේ නැත.",
      saved: "පරීක්ෂණ බිල් සුරකින ලදී. සජීවී දත්ත වෙනස් කර නැත.",
      startWithEmpty: "පරීක්ෂණ මාදිලිය ආරම්භ කිරීමට පෙර වත්මන් බිල්පත හිස් කරන්න.",
      finishOrClear: "පරීක්ෂණ මාදිලියෙන් ඉවත් වීමට පෙර පරීක්ෂණ බිල්පත සුරකින්න හෝ හිස් කරන්න.",
      missingProduct: "මෙම පරීක්ෂණ බිල්පතේ භාණ්ඩයක් දැන් ලබාගත නොහැක.",
    };
  }
  if (locale === "ta") {
    return {
      toggleOn: "சோதனை முறை",
      toggleOff: "சோதனை முறையிலிருந்து வெளியேறு",
      banner: "சோதனை முறை · உண்மையான விற்பனை அல்ல",
      description: "சோதனை பில்கள் உங்கள் கடைக் குழுவின் உள்நுழைந்த சாதனங்களில் தெரியும். நேரடி விற்பனை, சரக்கு, பணம் அல்லது VAT மாறாது.",
      history: "சோதனை பில்கள்",
      save: "சோதனை பில் சேமி",
      update: "சோதனை பில்லைப் புதுப்பி",
      edit: "திருத்து",
      remove: "நீக்கு",
      clear: "அனைத்தையும் நீக்கு",
      empty: "இன்னும் சோதனை பில்கள் இல்லை.",
      sharedInfo: "குழுவுடன் ஒத்திசைக்கப்படும் · நேரடி பரிவர்த்தனைகளில் சேராது",
      noPayment: "இது சோதனை பில் மட்டுமே. வாடிக்கையாளர், கட்டணம், சரக்கு அல்லது உண்மையான விலைப்பட்டியல் எதுவும் சேமிக்கப்படாது.",
      saved: "சோதனை பில் சேமிக்கப்பட்டது. நேரடி தரவு மாற்றப்படவில்லை.",
      startWithEmpty: "சோதனை முறையைத் தொடங்கும் முன் தற்போதைய பில்லை காலி செய்யவும்.",
      finishOrClear: "சோதனை முறையிலிருந்து வெளியேறும் முன் சோதனை பில்லை சேமிக்கவும் அல்லது காலி செய்யவும்.",
      missingProduct: "இந்த சோதனை பில்லில் உள்ள ஒரு பொருள் இப்போது கிடைக்கவில்லை.",
    };
  }
  return {
    toggleOn: "Test mode",
    toggleOff: "Exit test mode",
    banner: "TEST MODE · NOT A REAL SALE",
    description: "Test bills sync across your shop’s signed-in devices. They never post to live sales, stock, cash, payments, VAT or reports.",
    history: "Test bills",
    save: "Save test bill",
    update: "Update test bill",
    edit: "Edit",
    remove: "Delete",
    clear: "Clear all",
    empty: "No test bills yet.",
    sharedInfo: "Shared with the shop team · excluded from live transactions",
    noPayment: "This saves a test copy only. No customer, payment, stock movement or real invoice is recorded.",
    saved: "Test bill saved. Live records were not changed.",
    startWithEmpty: "Clear the current bill before entering test mode.",
    finishOrClear: "Save or clear the test cart before exiting test mode.",
    missingProduct: "A product on this test bill is no longer available.",
  };
}


export function AtomicRetailSalesPageV2() {
  const { data: storeData, ready, saveProductToCloud, recordCustomerPaymentToCloud, applyAuthoritativeCloudData, syncConflict } = useAppStore();
  const { user } = useAuth();
  const { t, locale } = useLocale();
  const { org, orgRole, canSeeFinancials, can, subscription } = useSubscription();
  const { canWrite: standardCanWrite, disabledHint } = useWriteAccess();
  const si = locale === "si";
  const fastRetail = FAST_RETAIL_SECTORS.has(org.sector);
  const groceryPos = org.sector === "grocery";
  const advancedRetail = ADVANCED_RETAIL_SECTORS.has(org.sector);
  const conditionRelevant = !fastRetail;
  const grocery = (key: GroceryUiKey) => groceryUi(locale, key);
  const testCopy = groceryTestCopy(locale);

  // The quote share button here was a plain wa.me deep link only — always
  // opens WhatsApp with the text pre-filled, but never actually sends.
  // canApiWhatsApp mirrors message-composer.tsx's exact gate (same sector
  // allowlist + bulk_messaging plan check) so this button only offers real
  // API sending where it's actually wired up server-side. In practice this
  // page only renders for pharmacy/grocery/advanced-retail sectors, so
  // today that's just pharmacy — see wasender-sectors.ts.
  const whatsappApiConfigured = useWhatsAppApiConfigured();
  const canApiWhatsApp = whatsappApiConfigured === true && can("bulk_messaging") && sectorAllowsApiWhatsApp(org.sector);
  const [sendingQuoteApi, setSendingQuoteApi] = useState(false);
  // Reported: a failed send (e.g. a rejected/invalid provider API key)
  // rendered as raw unstyled text -- "invalid API key" straight from
  // WasenderAPI's own response, no icon/border/action, reading like a
  // debug string that leaked into production. The button above only
  // ever shows once canApiWhatsApp is already true (config+plan+sector
  // all pre-checked client-side), so any error that reaches this state
  // is realistically always a provider/config-level failure, not a
  // validation one -- worth a real actionable warning box every time,
  // not just a generic error string.
  const [quoteApiFeedback, setQuoteApiFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOrder, setCartOrder] = useState<string[]>([]);
  const [selectedCartProductId, setSelectedCartProductId] = useState<string | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [testMode, setTestMode] = useState(false);
  const [testModeReady, setTestModeReady] = useState(false);
  const [testBills, setTestBills] = useState<GroceryTestBill[]>([]);
  const [editingTestBillId, setEditingTestBillId] = useState<string | null>(null);
  const [showTestBills, setShowTestBills] = useState(false);
  const [priceOverrides, setPriceOverrides] = useState<Record<string, number>>({});
  const [nameOverrides, setNameOverrides] = useState<Record<string, string>>({});
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [syncingCatalogueId, setSyncingCatalogueId] = useState<string | null>(null);
  const [inventoryStates, setInventoryStates] = useState<Record<string, AdvancedSaleLineState>>({});
  const [search, setSearch] = useState("");
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [searchFocusIndex, setSearchFocusIndex] = useState(0);
  const [barcodeScannerOpen, setBarcodeScannerOpen] = useState(false);
  const [conditionFilter, setConditionFilter] = useState<ConditionFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [groceryBrowseRequested, setGroceryBrowseRequested] = useState(false);
  const categoryScrollerRef = useRef<HTMLDivElement>(null);
  const [categoryScrollState, setCategoryScrollState] = useState({ canScrollLeft: false, canScrollRight: false });
  const [resultLimit, setResultLimit] = useState(30);
  const [discount, setDiscount] = useState(0);
  const [cashReceived, setCashReceived] = useState<number | "">("");
  const [payment, setPayment] = useState<CheckoutPayment>("cash");
  const [splitPayment, setSplitPayment] = useState(false);
  const [secondaryPayment, setSecondaryPayment] = useState<CheckoutPayment>("card");
  const [secondaryAmount, setSecondaryAmount] = useState<number | "">("");
  const [customerId, setCustomerId] = useState("");
  const [partialCreditMode, setPartialCreditMode] = useState(false);
  const [partialPayInput, setPartialPayInput] = useState("");
  const [applyExtraToOldCredit, setApplyExtraToOldCredit] = useState(true);
  const [walkInName, setWalkInName] = useState("");
  const [walkInPhone, setWalkInPhone] = useState("");
  const [walkInDetailsOpen, setWalkInDetailsOpen] = useState(false);
  const [chequeNo, setChequeNo] = useState("");
  const [chequeBank, setChequeBank] = useState(LK_BANKS[0]);
  const [chequeDate, setChequeDate] = useState(new Date().toISOString().slice(0, 10));
  const [postDated, setPostDated] = useState(false);
  const [saving, setSaving] = useState(false);
  const checkoutLockRef = useRef(false);
  const [message, setMessage] = useState("");
  const [lastBillId, setLastBillId] = useState<string | null>(null);
  const [completedReceipt, setCompletedReceipt] = useState<CompletedPosReceiptSnapshot | null>(null);
  const [pendingSaleId, setPendingSaleId] = useState<string | null>(null);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [draftDialogOpen, setDraftDialogOpen] = useState(false);
  const [draftSaving, setDraftSaving] = useState(false);
  const [cashShiftOpen, setCashShiftOpen] = useState(false);
  const [grindingOpen, setGrindingOpen] = useState(false);
  const [weightDialogProduct, setWeightDialogProduct] = useState<Product | null>(null);
  const [addingGrinding, setAddingGrinding] = useState(false);
  const [activeShift, setActiveShift] = useState<CashShiftRecord | null>(null);
  const [isDesktopPc, setIsDesktopPc] = useState(false);
  const [pcScannerBannerOpen, setPcScannerBannerOpen] = useState(false);
  const [lastHardwareScan, setLastHardwareScan] = useState<string | null>(null);
  const [parkedBills, setParkedBills] = useState<ParkedBill[]>([]);
  const isOnline = useOnlineStatus();
  const [localAccess, setLocalAccess] = useState(false);
  const localPlan = canUseLocalGroceryPos(subscription, org.sector);
  useEffect(() => {
    let active = true;
    const check = () => void readSnapshot().then(snapshot => {
      if (active) setLocalAccess(!!snapshot && snapshot.orgId === org.id &&
        snapshot.userId === user?.id && snapshot.expiresAt > Date.now());
    }).catch(() => { if (active) setLocalAccess(false); });
    check();
    const timer = window.setInterval(check, 30000);
    window.addEventListener(POS_CHANGED, check);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener(POS_CHANGED, check); };
  }, [org.id, user?.id]);
  const canWrite = standardCanWrite || (!isOnline && localPlan && localAccess && can("write") && !syncConflict);
  const [localPending, setLocalPending] = useState<PosSale[]>([]);
  useEffect(() => {
    if (!org.id || !user?.id) { setLocalPending([]); return; }
    let live = true;
    const update = () => { void listSales(org.id!, user.id).then(rows => { if (live) setLocalPending(rows); }).catch(() => {}); };
    const storage = (event: StorageEvent) => { if (event.key === POS_CHANGED) update(); };
    update();
    window.addEventListener(POS_CHANGED, update);
    window.addEventListener("storage", storage);
    return () => { live = false; window.removeEventListener(POS_CHANGED, update); window.removeEventListener("storage", storage); };
  }, [org.id, user?.id]);
  const data = useMemo(() => {
    if (!storeData || !localPending.length) return storeData;
    const reserved = new Map<string, number>();
    for (const entry of localPending) for (const line of entry.payload.lines) {
      reserved.set(line.productId, (reserved.get(line.productId) ?? 0) + line.qty);
    }
    return { ...storeData, products: storeData.products.map(product => ({
      ...product, stockQty: Math.max(0, product.stockQty - (reserved.get(product.id) ?? 0)),
    })) };
  }, [storeData, localPending]);
  const [offlineQueue, setOfflineQueue] = useState<OfflineAtomicSaleEntry[]>([]);
  const postSaleDrainLockRef = useRef(false);

  // Recover any pending post-sale Naya settlements or held-draft deletions
  // left behind if the user closed the browser tab or lost internet right after checkout.
  useEffect(() => {
    if (!ready || !data || !org.id || !isOnline) return;
    const pending = readPendingPostSaleTasks(org.id);
    if (pending.length === 0 || postSaleDrainLockRef.current) return;
    postSaleDrainLockRef.current = true;
    const currentOrgId = org.id;
    const currentPayments = data.customerPayments;
    void drainPendingPostSaleTasks({
      orgId: currentOrgId,
      tasks: pending,
      existingPayments: currentPayments,
      recordPayment: recordCustomerPaymentToCloud,
      deleteDraft: deleteSaleDraft,
    })
      .then(({ remaining }) => {
        writePendingPostSaleTasks(currentOrgId, remaining);
      })
      .finally(() => {
        postSaleDrainLockRef.current = false;
      });
  }, [ready, data, org.id, isOnline, recordCustomerPaymentToCloud]);
  const [syncingOfflineQueue, setSyncingOfflineQueue] = useState(false);
  const closeHeldBills = useCallback(() => setDraftDialogOpen(false), []);

  useEffect(() => {
    setActiveShift(readOpenCashShift(org.id ?? ""));
    setParkedBills(readParkedBills(org.id));
    setOfflineQueue(org.id ? readOfflineAtomicSales(org.id) : []);
  }, [org.id]);

  const syncOfflineQueueNow = useCallback(async () => {
    if (!org.id || syncingOfflineQueue) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    const queued = readOfflineAtomicSales(org.id);
    if (queued.length === 0) return;
    setSyncingOfflineQueue(true);
    let res;
    try {
      res = await flushOfflineAtomicSales(org.id, finalizeSaleWithTenders);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Offline bills could not be checked.");
      return;
    } finally {
      setSyncingOfflineQueue(false);
      setOfflineQueue(readOfflineAtomicSales(org.id));
    }
    if (res.syncedCount > 0 && data) {
      const fresh = await pullBusinessData(org.id, data.business).catch(() => null);
      if (fresh) saveAppData(fresh, org.id);
      setMessage(
        locale === "si"
          ? `Offline සුරැකූ බිල්පත් ${res.syncedCount}ක් cloud වෙත සාර්ථකව සමමුහුර්ත විය.`
          : locale === "ta"
            ? `Offline-இல் சேமித்த ${res.syncedCount} பில்கள் cloud-இல் ஒத்திசைக்கப்பட்டன.`
            : `Synced ${res.syncedCount} offline bill${res.syncedCount === 1 ? "" : "s"} to cloud.`,
      );
    } else if (res.firstError) {
      setMessage(res.firstError);
    }
  }, [data, locale, org.id, syncingOfflineQueue]);

  useEffect(() => {
    if (isOnline && org.id && offlineQueue.some(entry => !entry.saleSynced && !entry.lastError) && !syncingOfflineQueue) {
      void syncOfflineQueueNow();
    }
  }, [isOnline, org.id, offlineQueue, syncingOfflineQueue, syncOfflineQueueNow]);

  useEffect(() => {
    const update = () => setIsDesktopPc(isDesktopHardwareScannerPreferred());
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  useEffect(() => {
    if (!mobileCartOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileCartOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileCartOpen]);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(SUCCESS_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        saleId?: string;
        billNo?: string;
        paymentMethod?: string;
        draftCleanupFailed?: boolean;
        nayaSettlementError?: string;
        receiptSnapshot?: CompletedPosReceiptSnapshot;
      };
      sessionStorage.removeItem(SUCCESS_STORAGE_KEY);
      if (saved.saleId) setLastBillId(saved.saleId);
      if (saved.receiptSnapshot) setCompletedReceipt(saved.receiptSnapshot);
      const paymentNote = saved.paymentMethod === "mixed"
        ? groceryPos ? ` · ${groceryUi(locale, "splitPayment")}` : (si ? " · බෙදා ගෙවීම" : " · Split payment")
        : "";
      const billSuffix = saved.billNo ? " · " + saved.billNo : "";
      const completionMessage = groceryPos
        ? groceryUi(locale, "completedBill") + billSuffix + paymentNote + ". " +
          (locale === "si" ? "තොගය සහ ගෙවීම එකම ගනුදෙනුවක සුරකින ලදී." : locale === "ta" ? "கட்டணமும் சரக்கும் ஒரே பரிவர்த்தனையில் பதிவு செய்யப்பட்டன." : "Payment and inventory were committed in one transaction.")
        : si
          ? "විකිණීම සම්පූර්ණයි" + billSuffix + paymentNote + ". තොගය සහ ගෙවීම එකම transaction එකක සුරකින ලදී."
          : "Sale completed" + billSuffix + paymentNote + ". Payment and inventory were committed in one transaction.";
      const cleanupMessage = saved.draftCleanupFailed
        ? locale === "si"
          ? " ගෙවීමට පෙර සුරැකූ පිටපත තවමත් පවතී; නැවත විකිණීමට පෙර එය රඳවාගත් බිල්පත් වලින් මකන්න."
          : locale === "ta"
            ? " சேமித்த வரைவு இன்னும் உள்ளது; மீண்டும் விற்பனை செய்வதற்கு முன் அதை சேமித்த பில்களில் இருந்து நீக்கவும்."
            : " The saved draft is still present; remove it from Held bills before selling it again."
        : "";
      const nayaWarn = saved.nayaSettlementError
        ? locale === "si"
          ? ` ⚠️ පෙර ණය (Naya) අඩු කිරීම අසාර්ථක විය (${saved.nayaSettlementError}). කරුණාකර Customers තුළින් එම ගෙවීම සටහන් කරන්න.`
          : locale === "ta"
            ? ` ⚠️ முந்தைய கடன் கழிப்பு தோல்வியடைந்தது (${saved.nayaSettlementError}). Customers பக்கத்தில் பதிவிடவும்.`
            : ` ⚠️ Previous credit (Naya) deduction did not save (${saved.nayaSettlementError}). Please record that extra payment under Customers.`
        : "";
      setMessage([completionMessage, cleanupMessage, nayaWarn].filter(Boolean).join(" "));
    } catch {
      sessionStorage.removeItem(SUCCESS_STORAGE_KEY);
    }
  }, [groceryPos, locale, si]);

  useEffect(() => {
    let current = true;
    setTestModeReady(false);
    setTestMode(false);
    setEditingTestBillId(null);
    setShowTestBills(false);
    setTestBills([]);
    if (!groceryPos || !org.id) {
      setTestModeReady(true);
      return () => { current = false; };
    }
    void fetchGroceryTestBills(org.id).then(({ data: bills, error }) => {
      if (!current) return;
      if (error) {
        setMessage(`Test history could not load from the shop cloud: ${error}`);
        return;
      }
      setTestBills(bills);
      setTestModeReady(true);
    }).catch((error: unknown) => {
      if (!current) return;
      setMessage(error instanceof Error ? error.message : "Test history could not load from the shop cloud.");
    });
    return () => { current = false; };
  }, [groceryPos, org.id]);

  const groceryLiveMetrics = useMemo(() => {
    if (!groceryPos || !data) return null;
    const referenceDate = new Date();
    const intelligence = buildRetailDashboardIntelligence(data, "grocery", canSeeFinancials, [], referenceDate, "7d");
    const todayKey = referenceDate.toISOString().slice(0, 10);
    const itemsSold = data.sales
      .filter((sale) => sale.date.startsWith(todayKey))
      .reduce((total, sale) => total + sale.lines.reduce((lineTotal, line) => lineTotal + line.qty, 0), 0);
    return { intelligence, itemsSold };
  }, [canSeeFinancials, data, groceryPos]);
  const lines = useMemo(() => {
    if (!data) return [];
    const order = new Map(cartOrder.map((productId, index) => [productId, index] as const));
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .flatMap(([productId, qty]) => {
        const product = data.products.find((row) => row.id === productId);
        if (!product) return [];
        const selectedPrice = effectiveUnitPrice(
          product,
          customerId,
          data,
          groceryPos && orgRole !== "owner" && orgRole !== "manager" ? undefined : priceOverrides[productId],
        );
        const unitPrice = groceryPos && selectedPrice <= 0 ? product.sellPrice : selectedPrice;
        return [{ product, qty, unitPrice }];
      })
      .sort((left, right) => (order.get(left.product.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(right.product.id) ?? Number.MAX_SAFE_INTEGER));
  }, [cart, cartOrder, priceOverrides, data, customerId, groceryPos, orgRole]);

  // Tell the shared mobile bottom nav to step aside only while our own
  // fixed settlement bar is actually showing (lines non-empty) — see
  // bottom-bar-overlay.ts.
  useEffect(() => {
    setBottomBarOccupied(lines.length > 0);
    return () => setBottomBarOccupied(false);
  }, [lines.length]);

  const gross = lines.reduce((sum, line) => sum + line.unitPrice * line.qty, 0);
  const discountClamped = Math.min(Math.max(0, discount), gross);
  const netTotal = gross - discountClamped;
  const billVat = data?.business.vatRegistered ? splitInclusiveTotal(netTotal) : null;
  const cartCount = lines.reduce((sum, line) => sum + line.qty, 0);
  const secondaryAmountValue = secondaryAmount === "" ? 0 : Math.max(0, Number(secondaryAmount));
  const primaryTenderPreview = splitPayment
    ? Math.max(0, netTotal - secondaryAmountValue)
    : netTotal;
  const cashTenderPreview =
    (payment === "cash" ? primaryTenderPreview : 0) +
    (splitPayment && secondaryPayment === "cash" ? secondaryAmountValue : 0);
  const changeDue = cashReceived === "" ? 0 : Math.max(0, Number(cashReceived) - cashTenderPreview);
  const paymentSummaryLabel = splitPayment
    ? (groceryPos ? grocery("splitPayment") : si ? "බෙදා ගෙවීම" : "Split payment")
    : paymentLabel(t, payment);
  const identityBlocked = advancedRetail && lines.some((line) => {
    const state = inventoryStates[line.product.id];
    return !state || state.loading || !state.ready || state.degraded;
  });

  const hardwareScanHandlerRef = useRef<(barcode: string) => void>(() => {});
  const hotkeyActionsRef = useRef<{
    hold: () => void;
    complete: () => void;
    removeSelected: () => void;
    selectCartStep: (delta: -1 | 1) => void;
    adjustSelectedQty: (delta: -1 | 1) => void;
    openWeightForSelected: () => void;
  }>({
    hold: () => {},
    complete: () => {},
    removeSelected: () => {},
    selectCartStep: () => {},
    adjustSelectedQty: () => {},
    openWeightForSelected: () => {},
  });

  useHardwareBarcodeScanner({
    enabled: Boolean(ready && data && canWrite && !barcodeScannerOpen && !draftDialogOpen && !cashShiftOpen && !grindingOpen && !weightDialogProduct && !completedReceipt),
    allowInsideInputIds: ["grocery-pos-search"],
    onScan: (code) => {
      setSearch("");
      setLastHardwareScan(code);
      window.setTimeout(() => {
        setLastHardwareScan((current) => (current === code ? null : current));
      }, 2400);
      hardwareScanHandlerRef.current(code);
    },
  });

  const updateCategoryScrollState = useCallback(() => {
    const element = categoryScrollerRef.current;
    if (!element) return;
    const canScrollLeft = element.scrollLeft > 2;
    const canScrollRight = element.scrollWidth - element.clientWidth - element.scrollLeft > 2;
    setCategoryScrollState((current) =>
      current.canScrollLeft === canScrollLeft && current.canScrollRight === canScrollRight
        ? current
        : { canScrollLeft, canScrollRight },
    );
  }, []);

  const productCountForCategoryScroll = data?.products.length ?? 0;
  useEffect(() => {
    if (!ready || !data) return;
    updateCategoryScrollState();
    window.addEventListener("resize", updateCategoryScrollState);
    return () => window.removeEventListener("resize", updateCategoryScrollState);
  }, [ready, data, productCountForCategoryScroll, groceryPos, updateCategoryScrollState]);

  // PC counter hotkeys: F2 Search · F3 Weight · F4 Hold · Del/Ctrl+Backspace Remove · ↑↓ Select · +/- Qty · F8 Cash · F9 Complete
  useEffect(() => {
    if (!ready || !data || !groceryPos) return;
    if (!isDesktopHardwareScannerPreferred()) return;
    if (barcodeScannerOpen || draftDialogOpen || cashShiftOpen || grindingOpen || weightDialogProduct || completedReceipt) return;
    const timer = window.setTimeout(() => {
      const active = document.activeElement;
      const tag = active?.tagName?.toLowerCase() ?? "";
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      document.getElementById("grocery-pos-search")?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [ready, data, groceryPos, locale, barcodeScannerOpen, draftDialogOpen, cashShiftOpen, grindingOpen, weightDialogProduct, completedReceipt]);

  useEffect(() => {
    if (!ready || !data) return;
    const onCounterKeyDown = (event: KeyboardEvent) => {
      if (barcodeScannerOpen || draftDialogOpen || cashShiftOpen || grindingOpen || weightDialogProduct || completedReceipt) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase() ?? "";
      const isTextField = tag === "input" || tag === "textarea" || tag === "select" || Boolean(target?.isContentEditable);
      const isEmptySearchBox =
        target?.id === "grocery-pos-search" &&
        ((target as HTMLInputElement).value ?? "").trim() === "";

      if (event.key === "F2") {
        event.preventDefault();
        const searchEl = document.getElementById("grocery-pos-search") as HTMLInputElement | null;
        searchEl?.focus();
        searchEl?.select();
        return;
      }
      if (event.key === "F3") {
        event.preventDefault();
        hotkeyActionsRef.current.openWeightForSelected();
        return;
      }
      if (event.key === "F4") {
        event.preventDefault();
        hotkeyActionsRef.current.hold();
        return;
      }
      if (event.key === "F8") {
        event.preventDefault();
        const cashEl = document.getElementById("pos-cash-received") as HTMLInputElement | null;
        cashEl?.scrollIntoView({ behavior: "smooth", block: "center" });
        cashEl?.focus();
        cashEl?.select();
        return;
      }
      if (event.key === "F9") {
        event.preventDefault();
        hotkeyActionsRef.current.complete();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === "Backspace") {
        event.preventDefault();
        hotkeyActionsRef.current.removeSelected();
        return;
      }
      if (event.key === "Delete" && (!isTextField || isEmptySearchBox)) {
        event.preventDefault();
        hotkeyActionsRef.current.removeSelected();
        return;
      }
      if (!isTextField || isEmptySearchBox) {
        if (event.key === "ArrowUp") {
          event.preventDefault();
          hotkeyActionsRef.current.selectCartStep(-1);
          return;
        }
        if (event.key === "ArrowDown") {
          event.preventDefault();
          hotkeyActionsRef.current.selectCartStep(1);
          return;
        }
      }
      if (!isTextField) {
        if (event.key === "+" || event.key === "=") {
          event.preventDefault();
          hotkeyActionsRef.current.adjustSelectedQty(1);
          return;
        }
        if (event.key === "-" || event.key === "_") {
          event.preventDefault();
          hotkeyActionsRef.current.adjustSelectedQty(-1);
        }
      }
    };
    window.addEventListener("keydown", onCounterKeyDown);
    return () => window.removeEventListener("keydown", onCounterKeyDown);
  }, [ready, data, barcodeScannerOpen, draftDialogOpen, cashShiftOpen, grindingOpen, weightDialogProduct, completedReceipt]);

  // Cache catalogue normalization and category work across cart and modal updates.
  const searchIndex = useMemo(() => new Map((storeData?.products ?? []).map(product =>
    [product.id, productSearchText(product, groceryPos)])), [storeData?.products, groceryPos]);
  const inStock = useMemo(() => (data?.products ?? []).filter(product =>
    product.active && (testMode || product.stockQty > 0) && (!groceryPos || product.sellPrice > 0)
  ), [data?.products, testMode, groceryPos]);
  const query = search.trim().toLowerCase();
  const filtered = useMemo(() => {
    const searched = query ? inStock.filter(product => searchIndex.get(product.id)?.includes(query)) : inStock;
    const categoryFiltered = fastRetail && categoryFilter !== "all"
      ? searched.filter(product => groceryPos ? matchesGroceryCategory(product, categoryFilter) : product.category === categoryFilter)
      : searched;
    const rows = !conditionRelevant || conditionFilter === "all" ? categoryFiltered
      : categoryFiltered.filter(product => product.condition === conditionFilter);
    if (groceryPos && !query) return [...rows].sort((a, b) => {
      const priority = Number(!isPoultryOrMeatProduct(a)) - Number(!isPoultryOrMeatProduct(b));
      return priority || a.name.localeCompare(b.name);
    });
    return query ? [...rows].sort((a, b) => productSearchRank(a, query) - productSearchRank(b, query)) : rows;
  }, [inStock, searchIndex, query, fastRetail, categoryFilter, groceryPos, conditionRelevant, conditionFilter]);
  const categories = useMemo(() => {
    if (groceryPos) return GROCERY_CATEGORY_CHIPS.map(chip => ({
      name: chip.name, count: inStock.filter(product => matchesGroceryCategory(product, chip.name)).length,
    }));
    const counts = new Map<string, number>();
    if (fastRetail) for (const product of inStock) {
      const category = product.category || "General";
      counts.set(category, (counts.get(category) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 12);
  }, [groceryPos, fastRetail, inStock]);

  if (!ready || !data) {
    return (
      <AppShell>
        <ProMain><ProLoadingState label={t("common.loading")} /></ProMain>
      </AppShell>
    );
  }

  const selectedCustomer = customerId
    ? data.customers.find((customer) => customer.id === customerId)
    : undefined;
  const creditCheckout =
    selectedCustomer && partialCreditMode
      ? computeCustomerCreditCheckout({
          previousCredit: selectedCustomer.creditBalance,
          currentBill: netTotal,
          amountPaidNow: partialPayInput === "" ? 0 : Math.max(0, Number(partialPayInput) || 0),
          applyOverpaymentToOldCredit: applyExtraToOldCredit,
        })
      : null;
  const buyerName = selectedCustomer?.name ?? walkInName.trim();
  // WhatsApp recipient for the quote: a saved customer's phone, or (since
  // most sales here are walk-ins with no account) whatever the cashier
  // typed into the walk-in phone field below — same number either way,
  // so the deep link and the API auto-send both target the actual buyer
  // instead of only ever working when a saved customer is picked.
  const recipientPhone = selectedCustomer?.phone ?? (walkInPhone.trim() || undefined);
  const quoteText = buildQuoteTextFromLines(
    lines.map((line) => ({
      productName: line.product.name,
      qty: line.qty,
      unitPrice: line.unitPrice,
    })),
    netTotal,
    data.business,
    { customerName: buyerName || undefined, discount: discountClamped, t },
  );
  const quoteWaUrl = whatsappShareUrl(quoteText, recipientPhone);

  const handleSendQuoteApi = async () => {
    if (sendingQuoteApi || !isValidSlMobile(recipientPhone)) return;
    setSendingQuoteApi(true);
    setQuoteApiFeedback(null);
    const result = await sendApiWhatsApp({
      phone: recipientPhone!,
      message: quoteText,
      templateId: "sales_quote",
      contextType: "custom",
      recipientName: buyerName || undefined,
    });
    setSendingQuoteApi(false);
    setQuoteApiFeedback({
      ok: result.ok,
      message: result.ok ? t("msg.api_sent_ok") : (result.error ?? t("msg.sent_fail")),
    });
  };

  const saveCurrentDraft = async (): Promise<boolean> => {
    if (draftSaving || lines.length === 0) return false;
    if (!org.id) {
      setMessage(locale === "si" ? "Shop එක සූදානම් වූ පසු බිල්පත රඳවාගන්න." : locale === "ta" ? "கடை தயாரான பிறகு பில்லை சேமிக்கவும்." : "The shop is not ready to save this bill yet.");
      return false;
    }
    setDraftSaving(true);
    setMessage("");
    const title = (buyerName || lines[0]?.product.name || (locale === "si" ? "නව බිල්පත" : locale === "ta" ? "புதிய பில்" : "New bill")).trim().slice(0, 100);
    const payload: SaleDraftPayload = {
      cart,
      priceOverrides,
      inventoryStates,
      discount: discountClamped,
      cashReceived,
      payment,
      splitPayment,
      secondaryPayment,
      secondaryAmount,
      customerId,
      walkInName,
      walkInPhone,
      chequeNo,
      chequeBank,
      chequeDate,
      postDated,
      pendingSaleId,
      snapshotTotal: netTotal,
    };
    let result: Awaited<ReturnType<typeof saveSaleDraft>>;
    try {
      result = await saveSaleDraft(org.id, activeDraftId, title, payload);
    } catch {
      setDraftSaving(false);
      setMessage(saleDraftErrorMessage(locale, "failed"));
      return false;
    }
    setDraftSaving(false);
    if (!result.ok) {
      setMessage(saleDraftErrorMessage(locale, result.code));
      return false;
    }
    setActiveDraftId(result.data.id);
    setMessage(locale === "si"
      ? "ගෙවීමට පෙර බිල්පත සුරැකුණා. මෙම shop එකේ වෙනත් උපාංගයකින් එය නැවත විවෘත කළ හැක."
      : locale === "ta"
        ? "பணம் செலுத்துவதற்கு முன் பில் சேமிக்கப்பட்டது. இந்தக் கடையின் மற்றொரு சாதனத்தில் மீண்டும் திறக்கலாம்."
        : "Bill held. It can be reopened on another device for this shop.");
    return true;
  };

  const resetBill = () => {
    setGroceryBrowseRequested(false);
    setMobileCartOpen(false);
    setCart({});
    setCartOrder([]);
    setPriceOverrides({});
    setNameOverrides({});
    setQtyDrafts({});
    setPriceDrafts({});
    setInventoryStates({});
    setDiscount(0);
    setCashReceived("");
    setPayment("cash");
    setSplitPayment(false);
    setSecondaryPayment("card");
    setSecondaryAmount("");
    setCustomerId("");
    setPartialCreditMode(false);
    setPartialPayInput("");
    setApplyExtraToOldCredit(true);
    setWalkInName("");
    setWalkInPhone("");
    setChequeNo("");
    setChequeBank(LK_BANKS[0]);
    setChequeDate(new Date().toISOString().slice(0, 10));
    setPostDated(false);
    setPendingSaleId(null);
    setActiveDraftId(null);
    setMessage("");
  };

  const persistParked = (next: ParkedBill[]) => {
    setParkedBills(next);
    writeParkedBills(org.id, next);
  };

  const parkCurrentBillLocally = (): ParkedBill | null => {
    if (lines.length === 0) return null;
    const nextSlot =
      parkedBills.reduce((max, bill) => Math.max(max, bill.slotNo), 0) + 1;
    const label =
      buyerName ||
      (locale === "si"
        ? `පාරිභෝගික #${nextSlot}`
        : locale === "ta"
          ? `வாடிக்கையாளர் #${nextSlot}`
          : `Customer #${nextSlot}`);
    const entry: ParkedBill = {
      id: clientId("parked"),
      slotNo: nextSlot,
      label: label.slice(0, 40),
      parkedAt: new Date().toISOString(),
      itemCount: cartCount,
      total: netTotal,
      cart: { ...cart },
      cartOrder: [...cartOrder],
      priceOverrides: { ...priceOverrides },
      nameOverrides: { ...nameOverrides },
      discount: discountClamped,
      cashReceived,
      payment,
      splitPayment,
      secondaryPayment,
      secondaryAmount,
      customerId,
      walkInName,
      walkInPhone,
      chequeNo,
      chequeBank,
      chequeDate,
      postDated,
    };
    persistParked([entry, ...parkedBills]);
    return entry;
  };

  const holdAndServeNextCustomer = () => {
    if (lines.length === 0) return;
    const parked = parkCurrentBillLocally();
    if (!parked) return;
    // Mirror to cloud held drafts in the background so another device can also pick it up
    if (org.id) {
      const payload: SaleDraftPayload = {
        cart: parked.cart,
        priceOverrides: parked.priceOverrides,
        inventoryStates,
        discount: parked.discount,
        cashReceived: parked.cashReceived,
        payment: parked.payment,
        splitPayment: parked.splitPayment,
        secondaryPayment: parked.secondaryPayment,
        secondaryAmount: parked.secondaryAmount,
        customerId: parked.customerId,
        walkInName: parked.walkInName,
        walkInPhone: parked.walkInPhone,
        chequeNo: parked.chequeNo,
        chequeBank: parked.chequeBank,
        chequeDate: parked.chequeDate,
        postDated: parked.postDated,
        pendingSaleId,
        snapshotTotal: parked.total,
      };
      void saveSaleDraft(org.id, activeDraftId, parked.label, payload).catch(() => {});
    }
    resetBill();
    setMessage(
      locale === "si"
        ? `${parked.label} (${formatLkr(parked.total)}) රඳවා තැබුවා — දැන් ඊළඟ පාරිභෝගිකයා ස්කෑන් කරන්න.`
        : locale === "ta"
          ? `${parked.label} (${formatLkr(parked.total)}) நிறுத்தி வைக்கப்பட்டது — அடுத்த வாடிக்கையாளரை ஸ்கேன் செய்யவும்.`
          : `Held ${parked.label} (${formatLkr(parked.total)}) — register is clear for the next customer.`,
    );
    window.setTimeout(() => document.getElementById("grocery-pos-search")?.focus(), 40);
  };

  const resumeParkedBill = (target: ParkedBill) => {
    const remaining = parkedBills.filter((b) => b.id !== target.id);
    if (lines.length > 0) {
      const nextSlot =
        parkedBills.reduce((max, bill) => Math.max(max, bill.slotNo), 0) + 1;
      const currentParked: ParkedBill = {
        id: clientId("parked"),
        slotNo: nextSlot,
        label: (
          buyerName ||
          (locale === "si"
            ? `පාරිභෝගික #${nextSlot}`
            : locale === "ta"
              ? `வாடிக்கையாளர் #${nextSlot}`
              : `Customer #${nextSlot}`)
        ).slice(0, 40),
        parkedAt: new Date().toISOString(),
        itemCount: cartCount,
        total: netTotal,
        cart: { ...cart },
        cartOrder: [...cartOrder],
        priceOverrides: { ...priceOverrides },
        nameOverrides: { ...nameOverrides },
        discount: discountClamped,
        cashReceived,
        payment,
        splitPayment,
        secondaryPayment,
        secondaryAmount,
        customerId,
        walkInName,
        walkInPhone,
        chequeNo,
        chequeBank,
        chequeDate,
        postDated,
      };
      persistParked([currentParked, ...remaining]);
    } else {
      persistParked(remaining);
    }

    const restoredCart: Record<string, number> = {};
    for (const [productId, qty] of Object.entries(target.cart)) {
      if (data.products.some((p) => p.id === productId)) {
        restoredCart[productId] = qty;
      }
    }
    setCart(restoredCart);
    setCartOrder(target.cartOrder.filter((id) => id in restoredCart));
    setPriceOverrides(target.priceOverrides);
    setNameOverrides(target.nameOverrides);
    setDiscount(target.discount);
    setCashReceived(target.cashReceived);
    setPayment(target.payment);
    setSplitPayment(target.splitPayment);
    setSecondaryPayment(target.secondaryPayment);
    setSecondaryAmount(target.secondaryAmount);
    setCustomerId(data.customers.some((c) => c.id === target.customerId) ? target.customerId : "");
    setWalkInName(target.walkInName);
    setWalkInPhone(target.walkInPhone);
    setChequeNo(target.chequeNo);
    setChequeBank(target.chequeBank || LK_BANKS[0]);
    setChequeDate(target.chequeDate || new Date().toISOString().slice(0, 10));
    setPostDated(target.postDated);
    setPendingSaleId(null);
    setActiveDraftId(null);
    setMessage(
      locale === "si"
        ? `${target.label} නැවත විවෘත කළා.`
        : locale === "ta"
          ? `${target.label} மீண்டும் திறக்கப்பட்டது.`
          : `Resumed ${target.label}.`,
    );
  };

  const discardParkedBill = (id: string) => {
    persistParked(parkedBills.filter((b) => b.id !== id));
  };

  const handleAddGrindingToBill = async (payload: GrindingAddPayload) => {
    if (addingGrinding) return;
    setAddingGrinding(true);
    setMessage("");
    const serviceSku = `GRC-SVC-GRIND-${payload.itemKey.toUpperCase().replace(/[^A-Z0-9_]/g, "").slice(0, 20)}`;
    let product = data.products.find(
      (p) =>
        (p.sku ?? "").toUpperCase() === serviceSku ||
        (p.customFields.serviceType === "grinding" &&
          p.name.trim().toLowerCase() === payload.itemName.trim().toLowerCase()),
    );

    if (!product) {
      const saved = await saveProductToCloud({
        name: payload.itemName,
        sku: serviceSku,
        category: "Grinding Services",
        sectorId: "grocery",
        condition: "new",
        buyPrice: 0,
        sellPrice: payload.ratePerKg,
        stockQty: 999999,
        reorderLevel: 0,
        unit: "kg",
        active: true,
        notes: "Grinding mill service charge (no physical stock deducted).",
        customFields: {
          serviceType: "grinding",
          revenueGroup: "grinding",
          unit: "kg",
        },
      });
      if (!saved.ok) {
        setAddingGrinding(false);
        setMessage(saved.error ?? t("common.save_failed"));
        return;
      }
      const latestStored = loadAppData(org.id ?? undefined);
      product = latestStored?.products.find(
        (p) => (p.sku ?? "").toUpperCase() === serviceSku,
      );
      if (!product) {
        setAddingGrinding(false);
        setMessage(t("common.save_failed"));
        return;
      }
    }

    const productId = product.id;
    setCart((current) => ({
      ...current,
      [productId]: Math.round(((current[productId] ?? 0) + payload.weightKg) * 1000) / 1000,
    }));
    setCartOrder((current) => [productId, ...current.filter((id) => id !== productId)]);
    setPriceOverrides((current) => ({ ...current, [productId]: payload.ratePerKg }));
    setNameOverrides((current) => ({ ...current, [productId]: payload.itemName }));
    setAddingGrinding(false);
    setGrindingOpen(false);
    setMessage(
      locale === "si"
        ? `${payload.itemName} (${formatLkr(payload.totalCharge)}) බිල්පතට එක් කළා.`
        : locale === "ta"
          ? `${payload.itemName} (${formatLkr(payload.totalCharge)}) பில்லில் சேர்க்கப்பட்டது.`
          : `Added ${payload.itemName} (${formatLkr(payload.totalCharge)}) to bill.`,
    );
  };

  const startNewBill = async () => {
    const hadCurrentBill = lines.length > 0;
    if (hadCurrentBill && !(await saveCurrentDraft())) return;
    resetBill();
    if (hadCurrentBill) {
      setMessage(locale === "si" ? "වත්මන් බිල්පත රඳවාගත් බිල්පත් තුළ සුරැකුණා." : locale === "ta" ? "தற்போதைய பில் சேமிக்கப்பட்ட பில்களில் பாதுகாக்கப்பட்டது." : "Current bill saved to Held bills.");
    }
  };

  const startNewGroceryBill = async () => {
    if (!testMode) {
      await startNewBill();
      return;
    }
    if (lines.length > 0 && !window.confirm("Discard this unsaved test cart and start a new test bill?")) return;
    resetBill();
    setEditingTestBillId(null);
    setShowTestBills(false);
  };

  const openHeldBills = async () => {
    if (lines.length > 0 && !(await saveCurrentDraft())) return;
    setDraftDialogOpen(true);
  };

  const resumeHeldBill = (draft: SaleDraft) => {
    const restoredCart: Record<string, number> = {};
    let missingProduct = false;
    let overCurrentStock = false;
    for (const [productId, qty] of Object.entries(draft.payload.cart)) {
      const product = data.products.find((row) => row.id === productId);
      if (!product) {
        missingProduct = true;
        continue;
      }
      restoredCart[productId] = qty;
      if (qty > product.stockQty) overCurrentStock = true;
    }
    const validIds = new Set(Object.keys(restoredCart));
    const overrides = Object.fromEntries(
      Object.entries(draft.payload.priceOverrides).filter(([id]) => validIds.has(id)),
    );
    const inventory = Object.fromEntries(
      Object.entries(draft.payload.inventoryStates).filter(([id]) => validIds.has(id)),
    ) as Record<string, AdvancedSaleLineState>;
    setCart(restoredCart);
    setCartOrder(Object.keys(restoredCart));
    setPriceOverrides(overrides);
    setInventoryStates(inventory);
    setDiscount(draft.payload.discount);
    setCashReceived(draft.payload.cashReceived);
    setPayment(draft.payload.payment as CheckoutPayment);
    setSplitPayment(draft.payload.splitPayment);
    setSecondaryPayment(draft.payload.secondaryPayment as CheckoutPayment);
    setSecondaryAmount(draft.payload.secondaryAmount);
    setCustomerId(data.customers.some((row) => row.id === draft.payload.customerId) ? draft.payload.customerId : "");
    setWalkInName(draft.payload.walkInName);
    setWalkInPhone(draft.payload.walkInPhone);
    setChequeNo(draft.payload.chequeNo);
    setChequeBank(draft.payload.chequeBank || LK_BANKS[0]);
    setChequeDate(draft.payload.chequeDate || new Date().toISOString().slice(0, 10));
    setPostDated(draft.payload.postDated);
    setPendingSaleId(draft.payload.pendingSaleId);
    setActiveDraftId(draft.id);
    setDraftDialogOpen(false);
    setSearch("");
    setCategoryFilter("all");
    setResultLimit(30);
    setMessage(missingProduct
      ? locale === "si" ? "සමහර භාණ්ඩ දැන් නැති නිසා ඉවත් කර ඇත. ගෙවීමට පෙර බිල්පත පරීක්ෂා කරන්න." : locale === "ta" ? "சில பொருட்கள் இனி இல்லை; கட்டணம் செலுத்துவதற்கு முன் பில்லை சரிபார்க்கவும்." : "Some products are no longer available. Review the bill before checkout."
      : overCurrentStock
        ? locale === "si" ? "භාණ්ඩයක තොගය රඳවාගත් විට තිබූ ප්‍රමාණයට වඩා අඩුයි. ගෙවීමට පෙර ප්‍රමාණය පරීක්ෂා කරන්න." : locale === "ta" ? "சில பொருட்களின் இருப்பு குறைந்துள்ளது. பணம் செலுத்தும் முன் அளவைச் சரிபார்க்கவும்." : "Current stock is lower than when this bill was held. Review quantities before checkout."
        : locale === "si" ? "රඳවාගත් බිල්පත නැවත විවෘත කළා. අවශ්‍ය වෙනස්කම් කර පසුව ගෙවීම සම්පූර්ණ කරන්න." : locale === "ta" ? "சேமித்த பில் மீண்டும் திறக்கப்பட்டது. திருத்திய பின் கட்டணத்தை முடிக்கவும்." : "Held bill reopened. Edit it, then complete checkout when ready.");
  };

  const visibleProducts = fastRetail ? filtered.slice(0, resultLimit) : filtered;
  // Grocery search uses the instant results list. Browsing requires an explicit category.
  const groceryBrowseActive = !groceryPos || (!query && groceryBrowseRequested);
  const exactMatch = query
    ? filtered.find((product) =>
        (product.sku ?? "").trim().toLowerCase() === query ||
        String(product.customFields.barcode ?? "").trim().toLowerCase() === query,
      )
    : undefined;
  const quickAddCandidate = query ? exactMatch ?? filtered[0] : undefined;

  const customerOptionText = (customer: (typeof data.customers)[number]) =>
    `${customerPrimaryLabel(customer)}${customer.creditBalance > 0 ? ` (${t("sales.owes")} ${formatLkr(customer.creditBalance)})` : ""}`;

  const setQty = (productId: string, qty: number, max: number) => {
    const clamped = Math.max(0, Math.min(max, Number.isFinite(qty) ? qty : 0));
    setCart((current) => ({ ...current, [productId]: clamped }));
    setCartOrder((current) => clamped <= 0
      ? current.filter((id) => id !== productId)
      : current.includes(productId) ? current : [...current, productId]);
    if (clamped > 0) {
      setSelectedCartProductId(productId);
    }
    setPendingSaleId(null);
    if (clamped <= 0) {
      setInventoryStates((current) => {
        if (!current[productId]) return current;
        const next = { ...current };
        delete next[productId];
        return next;
      });
    }
  };

  const addOne = (product: Product) => {
    const unitRaw = productSellingUnit(product).toLowerCase();
    const isLooseWeight = unitRaw === "kg" || unitRaw === "g";
    if (groceryPos && isLooseWeight && !(cart[product.id] > 0)) {
      setWeightDialogProduct(product);
      setSearch("");
      return;
    }
    setQty(product.id, (cart[product.id] ?? 0) + 1, testMode ? Number.MAX_SAFE_INTEGER : product.stockQty);
    setCartOrder((current) => [product.id, ...current.filter((id) => id !== product.id)]);
    if (fastRetail) {
      setSearch("");
      setCategoryFilter("all");
      setResultLimit(30);
    }
  };

  const toggleGroceryTestMode = () => {
    if (!org.id || !groceryPos || !testModeReady || !canWrite) return;
    if (!testMode && activeDraftId) {
      setMessage(locale === "si"
        ? "පරීක්ෂණ ප්‍රකාරයට පිවිසීමට පෙර රඳවා ඇති බිල්පත සම්පූර්ණ කරන්න හෝ වසන්න."
        : locale === "ta"
          ? "சோதனை முறைக்குச் செல்வதற்கு முன் நிறுத்தி வைத்துள்ள பில்லை முடிக்கவும் அல்லது மூடவும்."
          : "Finish or close the active held bill before entering test mode.");
      return;
    }
    if (lines.length > 0) {
      setMessage(testMode ? testCopy.finishOrClear : testCopy.startWithEmpty);
      return;
    }
    const exitConfirm = locale === "si"
      ? "පරීක්ෂණ ප්‍රකාරයෙන් ඉවත් වන්නද? මීළඟ ගෙවීම සැබෑ බිල්පතක් සාදා සජීවී තොග සහ ගෙවීම් යාවත්කාලීන කරයි."
      : locale === "ta"
        ? "சோதனை முறையிலிருந்து வெளியேறவா? அடுத்த கட்டணம் உண்மையான பில்லை உருவாக்கி நேரடி சரக்கு மற்றும் கட்டணங்களைப் புதுப்பிக்கும்."
        : "Exit test mode? The next checkout will create a real invoice and update live stock and payments.";
    if (testMode && !window.confirm(exitConfirm)) return;
    setTestMode((current) => !current);
    setEditingTestBillId(null);
    setLastBillId(null);
    setDraftDialogOpen(false);
    setMessage("");
  };

  const editGroceryTestBill = (bill: GroceryTestBill) => {
    if (!data || bill.lines.some((line) => !data.products.some((product) => product.id === line.productId))) {
      setMessage(testCopy.missingProduct);
      return;
    }
    const discardConfirm = locale === "si"
      ? "දැනට සුරැකී නැති පරීක්ෂණ කරත්තය ඉවත් කර මෙම සුරැකි පරීක්ෂණ බිල්පත සංස්කරණය කරන්නද?"
      : locale === "ta"
        ? "சேமிக்கப்படாத தற்போதைய சோதனைக் கூடையை நீக்கி இந்த சேமித்த சோதனை பில்லைத் திருத்தவா?"
        : "Discard the current unsaved test cart and edit this saved test bill?";
    if (lines.length > 0 && !window.confirm(discardConfirm)) return;
    resetBill();
    setTestMode(true);
    setCart(Object.fromEntries(bill.lines.map((line) => [line.productId, line.qty])));
    setCartOrder(bill.lines.map((line) => line.productId));
    setPriceOverrides(Object.fromEntries(bill.lines.map((line) => [line.productId, line.unitPrice])));
    setDiscount(bill.discount);
    setEditingTestBillId(bill.id);
    setShowTestBills(false);
    setLastBillId(null);
    setMessage(`${testCopy.edit} · ${bill.billNo}`);
    document.getElementById("grocery-pos-search")?.focus();
  };

  const deleteTestBill = async (bill: GroceryTestBill) => {
    const deleteConfirm = locale === "si"
      ? `පරීක්ෂණ බිල්පත ${bill.billNo} මකන්නද? මෙය වෙළඳසැලේ පරීක්ෂණ පිටපත පමණක් ඉවත් කරයි.`
      : locale === "ta"
        ? `சோதனை பில் ${bill.billNo}-ஐ நீக்கவா? இது கடையின் சோதனை நகலை மட்டுமே அகற்றும்.`
        : `Delete test bill ${bill.billNo}? This only removes the shop's test copy.`;
    if (!org.id || !window.confirm(deleteConfirm)) return;
    setSaving(true);
    const result = await deleteCloudGroceryTestBill(org.id, bill.id).catch((error: unknown) => ({
      error: error instanceof Error ? error.message : "The test bill could not be deleted.",
    }));
    setSaving(false);
    if (result.error) {
      setMessage(result.error);
      return;
    }
    setTestBills((current) => current.filter((row) => row.id !== bill.id));
    if (editingTestBillId === bill.id) {
      resetBill();
      setEditingTestBillId(null);
    }
    setMessage(`${testCopy.remove} · ${bill.billNo}`);
  };

  const clearAllTestBills = async () => {
    const clearConfirm = locale === "si"
      ? "මෙම වෙළඳසැලේ සියලුම පරීක්ෂණ බිල්පත් මකන්නද? සජීවී විකුණුම් සහ තොග වෙනස් නොවේ."
      : locale === "ta"
        ? "இந்தக் கடையில் பகிரப்பட்ட அனைத்து சோதனை பில்களையும் அழிக்கவா? நேரடி விற்பனை மற்றும் சரக்கு பாதிக்கப்படாது."
        : "Clear all test bills shared by this shop? Live sales and stock are not affected.";
    if (!org.id || !window.confirm(clearConfirm)) return;
    setSaving(true);
    const result = await clearCloudGroceryTestBills(org.id).catch((error: unknown) => ({
      error: error instanceof Error ? error.message : "Test bills could not be cleared.",
    }));
    setSaving(false);
    if (result.error) {
      setMessage(result.error);
      return;
    }
    setTestBills([]);
    if (editingTestBillId) {
      resetBill();
      setEditingTestBillId(null);
    }
    setMessage("");
  };

  const handlePosBarcodeDetected = (barcode: string, options?: { keepOpen?: boolean }) => {
    const match = matchPosBarcode(barcode, data.products);
    if (!options?.keepOpen) {
      setBarcodeScannerOpen(false);
    }
    if (match.status === "ambiguous") {
      setCategoryFilter("all");
      setSearch("");
      setMessage(locale === "si" ? "මෙම කේතයට භාණ්ඩ කිහිපයක් ගැළපේ. නම හෝ SKU මඟින් නිවැරදි භාණ්ඩය සොයන්න."
        : locale === "ta" ? "இந்தக் குறியீட்டுக்குப் பல பொருட்கள் பொருந்துகின்றன. பெயர் அல்லது SKU மூலம் சரியான பொருளைத் தேடவும்."
          : "Multiple products match this code. Search by name or SKU to select the correct item.");
      return;
    }
    const catalogMatch = match.status === "matched" ? match.product : undefined;
    if (catalogMatch && inStock.some((p) => p.id === catalogMatch.id)) {
      setMessage("");
      addOne(catalogMatch);
      if (!options?.keepOpen && window.matchMedia("(max-width: 1279px)").matches) setMobileCartOpen(true);
      return;
    }

    setCategoryFilter("all");
    setSearch(barcode);
    setResultLimit(30);
    if (catalogMatch) {
      const label = groceryPos ? groceryProductLabel(catalogMatch, locale) : catalogMatch.name;
      if (!catalogMatch.active) {
        setMessage(locale === "si"
          ? `${label} (${barcode}) දැනට අක්‍රියයි. විකිණීමට පෙර Stock හි එය සක්‍රිය කරන්න.`
          : locale === "ta"
            ? `${label} (${barcode}) தற்போது செயலற்றது. விற்பனைக்கு முன் Stock-இல் அதை செயல்படுத்தவும்.`
            : `${label} (${barcode}) is inactive. Activate it in Stock before selling.`);
        return;
      }
      if (groceryPos && catalogMatch.sellPrice <= 0) {
        setMessage(locale === "si"
          ? `${label} (${barcode}) සඳහා විකුණුම් මිල සකසා නැහැ. Stock හි විකුණුම් මිල ඇතුළත් කරන්න.`
          : locale === "ta"
            ? `${label} (${barcode}) பொருளுக்கு விற்பனை விலை அமைக்கப்படவில்லை. Stock-இல் விற்பனை விலையை உள்ளிடவும்.`
            : `${label} (${barcode}) has no selling price set. Add a selling price in Stock.`);
        return;
      }
      if (!testMode && catalogMatch.stockQty <= 0) {
        setMessage(locale === "si"
          ? `${label} (${barcode}) තොග අවසන් (0). විකිණීමට පෙර Stock හි තොගය එක් කරන්න.`
          : locale === "ta"
            ? `${label} (${barcode}) சரக்கு இல்லை (0). விற்பனைக்கு முன் Stock-இல் சரக்கைச் சேர்க்கவும்.`
            : `${label} (${barcode}) is out of stock (0 available). Add stock in Stock before selling.`);
        return;
      }
    }

    setMessage(locale === "si"
      ? `තීරු කේතය ${barcode} කියවුණා. එයට ගැළපෙන සක්‍රිය භාණ්ඩයක් නැහැ. Stock හි එම භාණ්ඩයට මෙම කේතය එක් කරන්න.`
      : locale === "ta"
        ? `பார்கோடு ${barcode} வாசிக்கப்பட்டது. இதற்குப் பொருந்தும் செயலில் உள்ள பொருள் இல்லை. Stock-இல் அந்தப் பொருளுக்கு இந்தக் குறியீட்டைச் சேர்க்கவும்.`
        : `Scanned ${barcode}, but no active product matches it. Add this code to the product in Stock.`);
  };

  const activeCartLine =
    lines.find((line) => line.product.id === selectedCartProductId) ??
    lines[0] ??
    null;

  hardwareScanHandlerRef.current = handlePosBarcodeDetected;
  hotkeyActionsRef.current = {
    hold: () => {
      if (lines.length > 0 && !testMode && canWrite) {
        holdAndServeNextCustomer();
      }
    },
    complete: () => {
      if (lines.length > 0 && !saving && !identityBlocked && canWrite) {
        void handleSale();
      }
    },
    removeSelected: () => {
      if (!activeCartLine) return;
      const idx = lines.findIndex((line) => line.product.id === activeCartLine.product.id);
      const nextLine = lines[idx - 1] ?? lines[idx + 1] ?? null;
      setQty(activeCartLine.product.id, 0, activeCartLine.product.stockQty);
      setSelectedCartProductId(nextLine?.product.id ?? null);
      setMessage(
        locale === "si"
          ? `${activeCartLine.product.name} බිල්පතෙන් ඉවත් කළා.`
          : locale === "ta"
            ? `${activeCartLine.product.name} பில்லிலிருந்து நீக்கப்பட்டது.`
            : `Removed ${activeCartLine.product.name} from bill.`,
      );
    },
    selectCartStep: (delta) => {
      if (lines.length === 0) return;
      const currentIdx = activeCartLine
        ? lines.findIndex((line) => line.product.id === activeCartLine.product.id)
        : lines.length - 1;
      const nextIdx = Math.max(0, Math.min(lines.length - 1, currentIdx + delta));
      setSelectedCartProductId(lines[nextIdx]?.product.id ?? null);
    },
    adjustSelectedQty: (delta) => {
      if (!activeCartLine) return;
      const nextQty = Math.max(0, Math.round((activeCartLine.qty + delta) * 1000) / 1000);
      setQty(
        activeCartLine.product.id,
        nextQty,
        testMode ? Number.MAX_SAFE_INTEGER : activeCartLine.product.stockQty,
      );
    },
    openWeightForSelected: () => {
      if (!activeCartLine || !groceryPos) return;
      setWeightDialogProduct(activeCartLine.product);
    },
  };

  const canOverridePosPrice = !groceryPos || orgRole === "owner" || orgRole === "manager";

  const saveLineEditsToStock = async (product: Product, nextName: string, nextPrice: number) => {
    if (!canOverridePosPrice || !canWrite || syncingCatalogueId) return;
    const cleanName = nextName.trim() || product.name;
    const cleanPrice = Math.max(groceryPos ? 0.01 : 0, Number.isFinite(nextPrice) ? nextPrice : product.sellPrice);
    setSyncingCatalogueId(product.id);
    const localProduct = data.products.find((p) => p.id === product.id) ?? product;
    const result = org.isAuthenticated
      ? { error: await updatePosCatalogueDetails(org.id!, product, cleanName, cleanPrice) }
      : await saveProductToCloud(
      {
        name: cleanName,
        sku: product.sku,
        category: product.category,
        sectorId: product.sectorId,
        condition: product.condition ?? "new",
        buyPrice: product.buyPrice,
        sellPrice: cleanPrice,
        stockQty: localProduct.stockQty,
        reorderLevel: product.reorderLevel,
        unit: String(product.customFields.unit ?? "pcs"),
        active: product.active,
        notes: product.notes,
        customFields: product.customFields,
      },
      product.id,
      );
    setSyncingCatalogueId(null);
    if (result.error || ("ok" in result && !result.ok)) {
      setMessage(result.error ?? t("common.save_failed"));
      return;
    }
    if (org.isAuthenticated && org.id) {
      const fresh = await pullBusinessData(org.id, data.business).catch(() => null);
      if (fresh) applyAuthoritativeCloudData(fresh);
    }
    setNameOverrides((current) => {
      const next = { ...current };
      delete next[product.id];
      return next;
    });
    setPriceOverrides((current) => {
      const next = { ...current };
      delete next[product.id];
      return next;
    });
    setMessage(
      locale === "si"
        ? `${cleanName} (${formatLkr(cleanPrice)}) තොග නාමාවලියට සුරැකුණා.`
        : locale === "ta"
          ? `${cleanName} (${formatLkr(cleanPrice)}) சரக்குப் பட்டியலில் சேமிக்கப்பட்டது.`
          : `Saved ${cleanName} (${formatLkr(cleanPrice)}) to Stock catalogue.`,
    );
  };

  const resetPricingForCustomer = (id: string) => {
    setCustomerId(id);
    setPriceOverrides({});
    setPendingSaleId(null);
    const customer = data.customers.find((row) => row.id === id);
    setWalkInName(customer?.name ?? "");
    setWalkInPhone(customer?.phone ?? "");
    setPartialCreditMode(Boolean(customer && customer.creditBalance > 0));
    setPartialPayInput("");
    setApplyExtraToOldCredit(true);
  };

  const buildAtomicLines = (): AtomicSaleLine[] => lines.map((line, index) => {
    const base: AtomicSaleLine = {
      productId: line.product.id,
      qty: line.qty,
      unitPrice: line.unitPrice,
      lineOrder: index,
    };
    if (!advancedRetail) return base;
    const state = inventoryStates[line.product.id];
    if (!state || state.mode === "simple") return base;
    const allocation = buildSaleInventoryAllocationLine(
      line.product.id,
      line.qty,
      state.mode,
      state.selection,
    );
    if (!allocation) return base;
    return {
      ...base,
      ...(allocation.variantId ? { variantId: allocation.variantId } : {}),
      ...(allocation.unitIds?.length ? { unitIds: allocation.unitIds } : {}),
    };
  });

  const handleSale = async () => {
    if (!canWrite || checkoutLockRef.current || saving || lines.length === 0) return;
    checkoutLockRef.current = true;
    try {
    if (!org.id) {
      setMessage("Organization is not ready for checkout.");
      return;
    }
    if (netTotal <= 0) {
      setMessage(si ? "විකිණීමේ මුළු වටිනාකම ශූන්‍යයට වඩා වැඩි විය යුතුයි." : "Sale total must be greater than zero.");
      return;
    }
    if (identityBlocked) {
      setMessage(
        si
          ? "Checkout කිරීමට පෙර prescription / batch / variant / IMEI තේරීම් සම්පූර්ණ කරන්න."
          : "Complete prescription, batch, variant or IMEI requirements before checkout.",
      );
      return;
    }
    if (lines.some((line) => nameOverrides[line.product.id]?.trim() && nameOverrides[line.product.id].trim() !== line.product.name)) {
      setMessage(locale === "si" ? "නම වෙනස් කළ භාණ්ඩය පළමුව තොගයට සුරකින්න." : locale === "ta" ? "பெயர் மாற்றத்தை முதலில் சரக்கில் சேமிக்கவும்." : "Save changed product names to Stock before completing the bill.");
      return;
    }

    if (groceryPos && testMode) {
      if (!testModeReady) {
        setMessage("Test history is still loading. Please wait and try again.");
        return;
      }
      const previous = testBills.find((bill) => bill.id === editingTestBillId);
      if (!previous && testBills.length >= 100) {
        setMessage("This shop already has 100 test bills in recent history. Clear test history before creating more.");
        return;
      }
      const timestamp = new Date().toISOString();
      const billNo = previous?.billNo ?? `TEST-${timestamp.replace(/\D/g, "").slice(0, 14)}-${clientId("T").slice(-3).toUpperCase()}`;
      setSaving(true);
      const saved = await saveGroceryTestBill(org.id, {
        ...(previous ? { id: previous.id } : {}),
        billNo,
        lines: lines.map((line) => ({
          productId: line.product.id,
          productName: line.product.name,
          qty: line.qty,
          unitPrice: line.unitPrice,
        })),
        discount: discountClamped,
        total: netTotal,
      }).catch((error: unknown) => ({
        data: null,
        error: error instanceof Error ? error.message : "Test bill could not be saved to the shop cloud.",
      }));
      setSaving(false);
      if (saved.error || !saved.data) {
        setMessage(saved.error ?? "Test bill could not be saved to the shop cloud.");
        return;
      }
      setTestBills((current) => previous
        ? current.map((bill) => bill.id === previous.id ? saved.data! : bill)
        : [saved.data!, ...current].slice(0, 100));
      resetBill();
      setEditingTestBillId(null);
      setShowTestBills(true);
      setMessage(`${testCopy.saved} · ${billNo}`);
      return;
    }

    const saleId = pendingSaleId ?? clientId("sale");
    const nonCreditMethod: CheckoutPayment = payment === "credit" ? "cash" : payment;
    const effectivePrimary: CheckoutPayment = creditCheckout
      ? creditCheckout.paidTowardCurrentBill <= 0
        ? "credit"
        : nonCreditMethod
      : payment;
    const effectiveSplit = creditCheckout
      ? creditCheckout.paidTowardCurrentBill > 0 && creditCheckout.addedToCreditFromCurrentBill > 0
      : splitPayment;
    const effectiveSecondary: CheckoutPayment = creditCheckout ? "credit" : secondaryPayment;
    const effectiveSecondaryAmount = creditCheckout
      ? creditCheckout.addedToCreditFromCurrentBill
      : secondaryAmountValue;

    const tenderPlan = buildCheckoutTenders({
      saleTotal: netTotal,
      primaryKind: effectivePrimary,
      primaryId: `${saleId}-tender-1`,
      split: effectiveSplit,
      secondaryKind: effectiveSecondary,
      secondaryAmount: effectiveSecondaryAmount,
      secondaryId: `${saleId}-tender-2`,
      cheque: {
        chequeNo,
        chequeBank,
        chequeDate,
        postDated,
      },
    });
    if (tenderPlan.error) {
      setMessage(tenderPlan.error);
      return;
    }

    if (
      !creditCheckout &&
      tenderPlan.cashTenderAmount > 0 &&
      cashReceived !== "" &&
      Number(cashReceived) < tenderPlan.cashTenderAmount
    ) {
      setMessage(si ? "ලැබුණු මුදල cash කොටසට වඩා අඩුයි." : "Cash received is below the cash portion of the sale.");
      return;
    }
    if (tenderPlan.creditTenderAmount > 0 && !customerId) {
      setMessage(t("sales.credit_need_customer"));
      return;
    }
    if (tenderPlan.creditTenderAmount > 0 && selectedCustomer?.creditLimit != null) {
      const nextBalance = selectedCustomer.creditBalance + tenderPlan.creditTenderAmount;
      if (nextBalance > selectedCustomer.creditLimit) {
        setMessage(
          t("sales.credit_limit_exceeded")
            .replace("{{limit}}", formatLkr(selectedCustomer.creditLimit))
            .replace("{{balance}}", formatLkr(nextBalance)),
        );
        return;
      }
    }

    let atomicLines: AtomicSaleLine[];
    try {
      atomicLines = buildAtomicLines();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Inventory selection is incomplete.");
      return;
    }

    const validation = validateSaleTenders(tenderPlan.tenders, {
      saleTotal: netTotal,
      hasCustomerAccount: Boolean(customerId),
    });
    if (validation.length) {
      setMessage(validation[0]);
      return;
    }

    const tenderSummary = summarizeSaleTenders(netTotal, tenderPlan.tenders);
    if (!tenderSummary.settled || tenderSummary.changeDue > 0) {
      setMessage("Payment allocation does not settle the invoice exactly.");
      return;
    }

    if (!pendingSaleId) setPendingSaleId(saleId);
    setSaving(true);
    setMessage("");

    const finalizeInput = {
      saleId,
      customerId: customerId || undefined,
      customerName: buyerName || undefined,
      discount: discountClamped,
      lines: atomicLines,
      tenders: tenderPlan.tenders,
    };

    // Cash-only walk-in sales can be durably saved without waiting for the network.
    // Other tenders and linked accounts continue through the online transaction.
    const localEligible = groceryPos && !!user?.id && localPlan && !customerId &&
      !buyerName && !activeDraftId && tenderPlan.tenders.length === 1 &&
      tenderPlan.tenders[0].kind === "cash" && lines.every(line => line.unitPrice === line.product.sellPrice);
    if (localEligible) {
      const createdAt = new Date().toISOString();
      const payload = { saleId, discount: discountClamped, lines: atomicLines, tenders: tenderPlan.tenders };
      let savedLocally = false;
      try {
        await enqueueSale({ id: saleId, orgId: org.id, userId: user!.id, createdAt, payload });
        savedLocally = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Local storage is unavailable.";
        const storageFailure = error instanceof ReferenceError || (error instanceof DOMException &&
          ["SecurityError", "InvalidStateError", "QuotaExceededError", "UnknownError", "AbortError", "NotFoundError", "VersionError", "NotAllowedError"].includes(error.name)) ||
          message.includes("Local storage is busy");
        const onlineFallback = navigator.onLine && (storageFailure ||
          message.includes("Offline access has expired") || message.includes("requires online checkout"));
        if (!onlineFallback) {
          setMessage(message + " The bill remains open.");
          return;
        }
        // Continue through the online transaction when local storage or the catalogue is unavailable.
      }
      if (savedLocally) {
      const billNo = "LOCAL-" + saleId;
      const retailPriceByProductId: Record<string, number> = {};
      const sinhalaNameByProductId: Record<string, string> = {};
      for (const line of lines) {
        const mrp = Number(line.product.customFields.mrp);
        retailPriceByProductId[line.product.id] = Number.isFinite(mrp) && mrp > 0 ? mrp : line.product.sellPrice;
        sinhalaNameByProductId[line.product.id] = groceryProductLabel(line.product, "si");
      }
      setCompletedReceipt({
        sale: {
          id: saleId, billNo, date: createdAt,
          lines: lines.map(line => ({ productId: line.product.id, productName: line.product.name,
            qty: line.qty, unitPrice: line.unitPrice, buyPrice: line.product.buyPrice })),
          discount: discountClamped, total: netTotal,
          profit: lines.reduce((sum, line) => sum + (line.unitPrice - line.product.buyPrice) * line.qty, 0) - discountClamped,
          paymentMethod: "cash", creditAmount: 0, tenders: [{ kind: "cash", amount: netTotal }],
        },
        cashReceived: cashReceived === "" ? null : Number(cashReceived),
        changeDue: cashReceived === "" ? null : changeDue,
        retailPriceByProductId, sinhalaNameByProductId,
      });
      resetBill();
      setMessage("Saved on this device. Pending cloud sync · " + billNo);
      notifyLocalPosChanged();
      return;
      }
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setMessage("This payment requires an online connection. The bill remains open.");
      return;
    }
    let result: Awaited<ReturnType<typeof finalizeSaleWithTenders>>;
    try {
      result = await finalizeSaleWithTenders(org.id, finalizeInput);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "Network error";
      if (isLikelyOfflineOrNetworkError(errMsg)) {
        setMessage("Connection lost. Keep this bill open and retry with the same payment when online.");
        return;
      }
      setSaving(false);
      setMessage(errMsg);
      return;
    }

    if (!result.ok || !result.saleId) {
      if (isLikelyOfflineOrNetworkError(result.error)) {
        setMessage("Connection lost. Keep this bill open and retry with the same payment when online.");
        return;
      }
      setSaving(false);
      setMessage(result.error ?? t("sales.failed"));
      return;
    }

    // Record exact cash portion on mixed/partial-credit sales so Cash Shift Z-Report
    // computes Expected Drawer Cash with 100% accuracy.
    if (
      (result.paymentMethod === "mixed" || tenderPlan.paymentMethod === "mixed") &&
      tenderPlan.cashTenderAmount > 0
    ) {
      recordMixedSaleCashPortion(org.id, result.saleId, tenderPlan.cashTenderAmount);
    }

    // Build immediate authoritative local snapshot so checkout completes in < 1s
    // with ZERO blocking 24-table cloud pull and ZERO full-page browser reload.
    const committedSaleId = result.saleId;
    const committedBillNo = result.billNo ?? committedSaleId.slice(0, 8).toUpperCase();
    const committedPaymentMethod: CheckoutPayment | "mixed" =
      (result.paymentMethod ?? tenderPlan.paymentMethod) as CheckoutPayment | "mixed";
    const retailPriceByProductId: Record<string, number> = {};
    const sinhalaNameByProductId: Record<string, string> = {};
    for (const line of lines) {
      const mrp = Number(line.product.customFields.mrp);
      retailPriceByProductId[line.product.id] =
        Number.isFinite(mrp) && mrp > 0 ? mrp : line.product.sellPrice;
      sinhalaNameByProductId[line.product.id] = groceryProductLabel(line.product, "si");
    }
    const receiptSaleSnapshot = {
      id: committedSaleId,
      billNo: committedBillNo,
      date: new Date().toISOString(),
      lines: lines.map((line) => ({
        productId: line.product.id,
        productName: nameOverrides[line.product.id]?.trim() || line.product.name,
        qty: line.qty,
        unitPrice: line.unitPrice,
        buyPrice: line.product.buyPrice,
      })),
      discount: discountClamped,
      total: netTotal,
      profit: lines.reduce((sum, l) => sum + (l.unitPrice - l.product.buyPrice) * l.qty, 0) - discountClamped,
      paymentMethod: committedPaymentMethod,
      customerId: customerId || undefined,
      customerName: buyerName || undefined,
      creditAmount: tenderPlan.creditTenderAmount,
      tenders: tenderPlan.tenders.map((td) => ({ kind: td.kind, amount: td.amount })),
    };
    recordSaleRetailPrices(org.id, committedSaleId, retailPriceByProductId);
    const receiptSnapshot: CompletedPosReceiptSnapshot = {
      sale: receiptSaleSnapshot,
      cashReceived: cashReceived === "" ? null : Number(cashReceived),
      changeDue: cashReceived === "" ? null : changeDue,
      retailPriceByProductId,
      sinhalaNameByProductId,
      customerPhone: selectedCustomer?.phone || walkInPhone.trim() || undefined,
    };

    const updatedProducts = data.products.map((p) => {
      const soldLine = lines.find((l) => l.product.id === p.id);
      return soldLine ? { ...p, stockQty: Math.max(0, Math.round((p.stockQty - soldLine.qty) * 1000) / 1000) } : p;
    });
    const updatedCustomers = selectedCustomer
      ? data.customers.map((c) =>
          c.id === selectedCustomer.id
            ? {
                ...c,
                creditBalance: creditCheckout
                  ? creditCheckout.newCreditBalance
                  : Math.max(0, c.creditBalance + tenderPlan.creditTenderAmount),
              }
            : c,
        )
      : data.customers;
    applyAuthoritativeCloudData({
      ...data,
      products: updatedProducts,
      customers: updatedCustomers,
      sales: [receiptSaleSnapshot, ...data.sales],
    });

    const draftIdToDelete = activeDraftId;
    const orgIdSnapshot = org.id;
    const businessSnapshot = data.business;
    const nayaCustomerId = creditCheckout && selectedCustomer && creditCheckout.paidTowardPreviousCredit > 0 ? selectedCustomer.id : null;
    const nayaAmount = creditCheckout?.paidTowardPreviousCredit ?? 0;
    const nayaNeedsBank = nonCreditMethod === "card" || nonCreditMethod === "bank_transfer";
    const nayaBankId = data.bankAccounts[0]?.id;
    const nayaMethod =
      nonCreditMethod === "cheque" || (nayaNeedsBank && !nayaBankId)
        ? "cash"
        : nonCreditMethod;

    const paymentNote =
      committedPaymentMethod === "mixed"
        ? groceryPos
          ? ` · ${groceryUi(locale, "splitPayment")}`
          : si
            ? " · බෙදා ගෙවීම"
            : " · Split payment"
        : "";
    const billSuffix = committedBillNo ? ` · ${committedBillNo}` : "";
    const completionMessage = groceryPos
      ? groceryUi(locale, "completedBill") +
        billSuffix +
        paymentNote +
        ". " +
        (locale === "si"
          ? "තොගය සහ ගෙවීම සුරකින ලදී."
          : locale === "ta"
            ? "கட்டணமும் சரக்கும் பதிவு செய்யப்பட்டன."
            : "Payment and inventory saved.")
      : si
        ? `විකිණීම සම්පූර්ණයි${billSuffix}${paymentNote}.`
        : `Sale completed${billSuffix}${paymentNote}.`;

    // Persist post-sale Naya repayment + held-draft deletion BEFORE running them
    // in the background so closing the tab or dropping internet never loses them
    // and never records a duplicate Naya repayment on recovery.
    const needsRecoveryTask = Boolean((nayaCustomerId && nayaAmount > 0) || draftIdToDelete);
    if (needsRecoveryTask) {
      enqueuePostSaleTask(orgIdSnapshot, {
        saleId: committedSaleId,
        billNo: committedBillNo,
        createdAt: new Date().toISOString(),
        ...(nayaCustomerId && nayaAmount > 0
          ? {
              nayaSettlement: {
                customerId: nayaCustomerId,
                amount: nayaAmount,
                method: nayaMethod,
                note: `Settled at POS with Bill ${committedBillNo} [sale:${committedSaleId}]`,
                bankAccountId: nayaNeedsBank ? nayaBankId : undefined,
                done: false,
              },
            }
          : {}),
        draftIdToDelete: draftIdToDelete ?? null,
        draftDone: !draftIdToDelete,
      });
    }

    setSaving(false);
    resetBill();
    setLastBillId(committedSaleId);
    setMessage(completionMessage);
    setCompletedReceipt(receiptSnapshot);

    // Run recoverable non-blocking background settlement, draft cleanup, and cloud sync
    const paymentsSnapshot = data.customerPayments;
    void (async () => {
      if (needsRecoveryTask && !postSaleDrainLockRef.current) {
        postSaleDrainLockRef.current = true;
        try {
          const pending = readPendingPostSaleTasks(orgIdSnapshot);
          const { remaining, errors } = await drainPendingPostSaleTasks({
            orgId: orgIdSnapshot,
            tasks: pending,
            existingPayments: paymentsSnapshot,
            recordPayment: recordCustomerPaymentToCloud,
            deleteDraft: deleteSaleDraft,
          });
          writePendingPostSaleTasks(orgIdSnapshot, remaining);
          if (errors.length > 0) {
            setMessage((prev) => `${prev} ⚠️ Pending sync will retry automatically (${errors[0]}).`);
          }
        } finally {
          postSaleDrainLockRef.current = false;
        }
      }
      const fresh = await pullBusinessData(orgIdSnapshot, businessSnapshot).catch(() => null);
      if (fresh) {
        const committedSale = fresh.sales.find((sale) => sale.id === committedSaleId);
        if (committedSale && committedPaymentMethod === "mixed") {
          committedSale.paymentMethod = "mixed";
        }
        applyAuthoritativeCloudData(fresh);
      }
    })();
    } finally {
      checkoutLockRef.current = false;
      setSaving(false);
    }
  };

  return (
    <AppShell>
      <ProMain className={groceryPos ? "max-w-none py-2.5 sm:py-3 lg:py-3 lg:pl-4 lg:pr-[416px]" : ""}>
        {groceryPos ? (
          <section className="relative z-20 overflow-visible rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-3.5">
            <div className="flex flex-col gap-3 2xl:flex-row 2xl:items-center">
              <div className="flex min-w-0 flex-1 gap-2">
              <div className="relative min-w-0 flex-1">
                <label className="relative block min-w-0 flex-1">
                  <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-lg text-slate-500">⌕</span>
                  <input
                    id="grocery-pos-search"
                    type="search"
                    value={search}
                    autoFocus
                    autoComplete="off"
                    onFocus={() => setSearchDropdownOpen(true)}
                    onBlur={() => window.setTimeout(() => setSearchDropdownOpen(false), 160)}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setGroceryBrowseRequested(false);
                      if (event.target.value) setCategoryFilter("all");
                      setSearchFocusIndex(0);
                      setSearchDropdownOpen(true);
                      setResultLimit(30);
                    }}
                    onKeyDown={(event) => {
                      const matches = query ? filtered.slice(0, 8) : [];
                      if (event.key === "ArrowDown" && matches.length > 0) {
                        event.preventDefault();
                        setSearchDropdownOpen(true);
                        setSearchFocusIndex((prev) => (prev + 1) % matches.length);
                        return;
                      }
                      if (event.key === "ArrowUp" && matches.length > 0) {
                        event.preventDefault();
                        setSearchDropdownOpen(true);
                        setSearchFocusIndex((prev) => (prev - 1 + matches.length) % matches.length);
                        return;
                      }
                      if (event.key === "Enter") {
                        const barcodeMatch = /^\d{8,}$/.test(query) ? matchPosBarcode(query, data.products) : null;
                        if (barcodeMatch && (barcodeMatch.status !== "matched" || !inStock.some((p) => p.id === barcodeMatch.product.id))) {
                          event.preventDefault();
                          handlePosBarcodeDetected(query);
                          setSearchDropdownOpen(false);
                          return;
                        }
                        const target =
                          (barcodeMatch?.status === "matched" ? inStock.find((p) => p.id === barcodeMatch.product.id) : undefined) ??
                          matches[Math.min(searchFocusIndex, Math.max(0, matches.length - 1))] ??
                          quickAddCandidate;
                        if (target) {
                          event.preventDefault();
                          addOne(target);
                          setSearch("");
                          setSearchFocusIndex(0);
                          setSearchDropdownOpen(false);
                        }
                        return;
                      }
                      if (event.key === "Escape") {
                        setSearch("");
                        setSearchFocusIndex(0);
                        setSearchDropdownOpen(false);
                      }
                    }}
                    placeholder={grocery("searchPlaceholder")}
                    className="h-12 w-full rounded-xl border border-slate-300 bg-white pl-11 pr-4 text-sm font-semibold text-slate-900 outline-none transition placeholder:text-slate-500 focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                  />
                </label>

                {query.length > 0 && searchDropdownOpen && (() => {
                  const matches = filtered.slice(0, 8);
                  const activeIdx = Math.min(searchFocusIndex, Math.max(0, matches.length - 1));
                  return (
                    <div
                      role="listbox"
                      aria-label="Instant search results"
                      className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
                    >
                      {matches.length === 0 ? (
                        <p className="px-3 py-2.5 text-xs font-semibold text-slate-500">
                          {grocery("noMatchingProducts")}
                        </p>
                      ) : (
                        <>
                          {matches.map((product, idx) => {
                            const highlighted = idx === activeIdx;
                            const unit = productSellingUnit(product);
                            return (
                              <button
                                key={product.id}
                                type="button"
                                role="option"
                                aria-selected={highlighted}
                                onMouseEnter={() => setSearchFocusIndex(idx)}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  addOne(product);
                                  setSearch("");
                                  setSearchFocusIndex(0);
                                  setSearchDropdownOpen(false);
                                }}
                                className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                                  highlighted
                                    ? "bg-teal-50 text-teal-950 ring-1 ring-teal-200"
                                    : "text-slate-800 hover:bg-slate-50"
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-bold">
                                    {groceryProductLabel(product, locale)}
                                  </p>
                                  <p className="truncate text-[11px] font-medium text-slate-500">
                                    {(product.customFields.barcode || product.sku) ? (
                                      <span className="mr-1.5 font-mono font-bold text-slate-700">
                                        {String(product.customFields.barcode || product.sku)}
                                      </span>
                                    ) : null}
                                    {product.category} · {Math.round(product.stockQty * 100) / 100} {unit} {grocery("inStock")}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <span className="font-mono text-sm font-black text-slate-950">
                                    {formatLkr(product.sellPrice)}
                                  </span>
                                  {highlighted && (
                                    <span className="hidden rounded-md bg-teal-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white sm:inline">
                                      ↵ Enter
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                          <div className="flex items-center justify-between border-t border-slate-100 px-3 pt-1.5 text-[10px] font-semibold text-slate-400">
                            <span>↑↓ {locale === "si" ? "තෝරන්න" : locale === "ta" ? "தேர்வு" : "Select"} · ↵ Enter {locale === "si" ? "බිලට එක් කරන්න" : locale === "ta" ? "பில்லில் சேர்" : "Add to bill"} · Esc {locale === "si" ? "වසන්න" : locale === "ta" ? "மூடு" : "Close"}</span>
                            <span>{filtered.length} {locale === "si" ? "ගැලපේ" : locale === "ta" ? "பொருத்தம்" : "matches"}</span>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })()}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (isDesktopPc) {
                    setPcScannerBannerOpen((prev) => !prev);
                  } else {
                    setBarcodeScannerOpen(true);
                  }
                }}
                className={`inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition focus:outline-none focus:ring-4 focus:ring-emerald-100 ${
                  lastHardwareScan
                    ? "border-emerald-500 bg-emerald-600 text-white shadow-sm"
                    : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-300 hover:bg-emerald-100"
                }`}
                aria-label={
                  isDesktopPc
                    ? locale === "si"
                      ? "USB ආදානය සවන් දෙමින්"
                      : locale === "ta"
                        ? "USB உள்ளீடு காத்திருக்கிறது"
                        : "Listening for USB scanner input"
                    : locale === "si"
                      ? "Barcode ස්කෑන් කරන්න"
                      : locale === "ta"
                        ? "பார்கோடை ஸ்கேன் செய்"
                        : "Scan barcode with camera"
                }
              >
                {isDesktopPc ? (
                  <>
                    <span className={`h-2 w-2 rounded-full ${lastHardwareScan ? "bg-white" : "bg-emerald-500"}`} />
                    {lastHardwareScan
                      ? `✓ ${lastHardwareScan}`
                      : locale === "si"
                        ? "USB ආදානය"
                        : locale === "ta"
                          ? "USB உள்ளீடு"
                          : "USB input"}
                  </>
                ) : (
                  <>
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-4 w-4" stroke="currentColor" strokeWidth="1.8">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 7V5a1 1 0 0 1 1-1h2m10 0h2a1 1 0 0 1 1 1v2M4 17v2a1 1 0 0 0 1 1h2m10 0h2a1 1 0 0 0 1-1v-2M8 8v8m3-8v8m3-8v8m3-8v8" />
                    </svg>
                    {locale === "si" ? "ස්කෑන්" : locale === "ta" ? "ஸ்கேன்" : "Scan"}
                  </>
                )}
              </button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
                <button type="button" onClick={() => void startNewGroceryBill()} disabled={draftSaving || !canWrite} title={!canWrite ? disabledHint ?? undefined : undefined} className="inline-flex min-h-12 min-w-0 items-center justify-center gap-1 rounded-xl bg-teal-700 px-2 py-2 text-center text-xs font-semibold leading-tight text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"><span aria-hidden="true" className="shrink-0 text-base">＋</span><span>{grocery("newBill")}</span></button>
                <button type="button" onClick={toggleGroceryTestMode} disabled={!canWrite || !testModeReady} aria-pressed={testMode} className={`inline-flex min-h-12 min-w-0 items-center justify-center rounded-xl border px-2 py-2 text-center text-xs font-semibold leading-tight transition disabled:cursor-not-allowed disabled:opacity-50 ${testMode ? "border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200" : "border-amber-200 bg-white text-amber-800 hover:bg-amber-50"}`}>{testMode ? testCopy.toggleOff : testCopy.toggleOn}</button>
                {!testMode && (
                  <button
                    type="button"
                    onClick={() => holdAndServeNextCustomer()}
                    disabled={lines.length === 0 || !canWrite}
                    title={lines.length === 0 ? (locale === "si" ? "සුරැකීමට පෙර බිල්පතට භාණ්ඩ එක් කරන්න" : locale === "ta" ? "சேமிப்பதற்கு முன் பொருட்களை சேர்க்கவும்" : "Add products before holding a bill") : "F4"}
                    className="inline-flex min-h-12 min-w-0 items-center justify-center gap-1 rounded-xl border border-amber-200 bg-amber-50/90 px-2 py-2 text-center text-xs font-semibold leading-tight text-amber-900 transition hover:border-amber-300 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span aria-hidden="true" className="shrink-0">⏸</span>
                    <span>{locale === "si" ? "රඳවා ඊළඟට" : locale === "ta" ? "நிறுத்தி அடுத்து" : "Hold & Next"}</span>
                  </button>
                )}
                {!testMode && (
                  <button type="button" onClick={() => void openHeldBills()} disabled={draftSaving || !canWrite} className="inline-flex min-h-12 min-w-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-2 py-2 text-center text-xs font-semibold leading-tight text-slate-700 transition hover:border-blue-200 hover:bg-white disabled:cursor-not-allowed disabled:opacity-50">{grocery("recallBill")}</button>
                )}
                <details className="relative min-w-0">
                  <summary
                    aria-label={locale === "si" ? "තවත් මෙවලම්" : locale === "ta" ? "மேலும் கருவிகள்" : "More tools"}
                    title={locale === "si" ? "තවත් මෙවලම්" : locale === "ta" ? "மேலும் கருவிகள்" : "More tools"}
                    className="flex min-h-12 w-full cursor-pointer list-none items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-2 text-center text-xs font-semibold leading-tight text-slate-700 transition hover:border-teal-200 hover:bg-white [&::-webkit-details-marker]:hidden"
                  >
                    <span aria-hidden="true" className="shrink-0 text-lg leading-none">⋯</span>
                    <span>{locale === "si" ? "තවත්" : locale === "ta" ? "மேலும்" : "More"}</span>
                  </summary>
                  <div className="absolute right-0 top-full z-40 mt-2 flex w-56 flex-col gap-1 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                    {testMode && (
                      <button
                        type="button"
                        onClick={(event) => {
                          setShowTestBills((current) => !current);
                          event.currentTarget.closest("details")?.removeAttribute("open");
                        }}
                        className="inline-flex min-h-11 items-center rounded-xl px-3 text-left text-xs font-bold text-amber-900 transition hover:bg-amber-50"
                      >
                        {testCopy.history} · {testBills.length}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(event) => {
                        setGrindingOpen(true);
                        event.currentTarget.closest("details")?.removeAttribute("open");
                      }}
                      disabled={!canWrite}
                      className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-left text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                    >
                      <span aria-hidden="true">⚙️</span>
                      {locale === "si" ? "ඇඹරුම්" : locale === "ta" ? "அரைவை" : "Grinding"}
                    </button>
                    <button
                      type="button"
                      onClick={(event) => {
                        document.getElementById("grocery-pos-search")?.focus();
                        event.currentTarget.closest("details")?.removeAttribute("open");
                      }}
                      className="inline-flex min-h-11 items-center rounded-xl px-3 text-left text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                    >
                      {grocery("priceCheck")}
                    </button>
                    <Link
                      href="/stock"
                      onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}
                      className="inline-flex min-h-11 items-center rounded-xl px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                    >
                      {grocery("inventory")}
                    </Link>
                  </div>
                </details>
              </div>
            </div>

            {!canWrite && disabledHint && (
              <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">{disabledHint}</p>
            )}
            {isDesktopPc && pcScannerBannerOpen && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/95 px-4 py-2.5 text-xs text-emerald-950">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  <span className="font-bold">
                    {locale === "si"
                      ? "USB ස්කෑනරයේ ආදානය සඳහා බලා සිටී. භාණ්ඩයක් ස්කෑන් කර ප්‍රතිඵලය පරීක්ෂා කරන්න."
                      : locale === "ta"
                        ? "USB ஸ்கேனர் உள்ளீட்டிற்காகக் காத்திருக்கிறது. ஒரு பொருளை ஸ்கேன் செய்து முடிவைச் சரிபார்க்கவும்."
                        : "Listening for keyboard-style USB scanner input. Scan an item to verify it works."}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPcScannerBannerOpen(false)}
                    className="rounded-lg px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}

            {!testMode && parkedBills.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-900">
                  ⏸ {locale === "si" ? "රඳවාගත් බිල්පත්" : locale === "ta" ? "நிறுத்தி வைத்த பில்கள்" : "Held bills"} ({parkedBills.length}):
                </span>
                {parkedBills.map((pb) => (
                  <div
                    key={pb.id}
                    className="inline-flex items-center overflow-hidden rounded-xl border border-amber-300 bg-white shadow-sm"
                  >
                    <button
                      type="button"
                      onClick={() => resumeParkedBill(pb)}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-900 transition hover:bg-amber-100"
                    >
                      <span>{pb.label}</span>
                      <span className="rounded-md bg-amber-100 px-1.5 py-0.5 font-mono text-[11px] font-extrabold text-amber-900">
                        {formatLkr(pb.total)}
                      </span>
                      <span className="text-[10px] text-slate-500">({pb.itemCount})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => discardParkedBill(pb.id)}
                      aria-label={`Remove ${pb.label}`}
                      className="border-l border-amber-200 px-2 py-1.5 text-xs font-bold text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : <ProPageHeader
          eyebrow={org.sector === "pharmacy" ? (si ? "ආරක්ෂිත Pharmacy POS" : "Protected Pharmacy POS") : t("sales.pos_eyebrow")}
          title={t("sales.title")}
          description={org.sector === "pharmacy" ? (si ? "Prescription, FEFO batch සහ ගෙවීම එකම checkout transaction එකක පාලනය කරයි." : "Prescription checks, FEFO batch allocation and payment commit in one checkout transaction.") : (si ? "ගෙවීම සහ තොගය එකම checkout transaction එකක සුරකියි." : "Payment and stock commit together in one checkout transaction.")}
          actions={<><ProBadge tone="emerald">Atomic checkout</ProBadge><button type="button" onClick={() => setCashShiftOpen(true)} className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition ${activeShift ? "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>{activeShift ? (locale === "si" ? "මුරය විවෘතයි" : locale === "ta" ? "ஷிப்ட் திறந்தது" : "Shift Open") : (locale === "si" ? "මුදල් මුරය" : locale === "ta" ? "பண ஷிப்ட்" : "Cash Shift")}</button><ProButton href="/stock" variant="secondary">{t("sales.add_stock_link")}</ProButton>{lastBillId && <ProButton href={`/bills/${lastBillId}`} variant="dark">{t("sales.view_bill")}</ProButton>}</>}
        />}

        {groceryPos && lines.length > 0 && (
          <section
            id="grocery-mobile-cart-preview"
            className="mt-4 scroll-mt-24 lg:hidden"
            aria-label={locale === "si" ? "ස්කෑන් කළ භාණ්ඩ" : locale === "ta" ? "ஸ்கேன் செய்த பொருட்கள்" : "Latest scanned items"}
            aria-live="polite"
          >
            <div className="rounded-2xl border border-emerald-200 bg-[linear-gradient(120deg,#f0fdf9_0%,#ffffff_52%,#f1f5ff_100%)] p-3.5 shadow-[0_12px_28px_rgba(15,118,110,0.10)] sm:p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-black uppercase tracking-[0.16em] text-emerald-700">
                    {locale === "si" ? "ස්කෑන් කළ භාණ්ඩ" : locale === "ta" ? "ஸ்கேன் செய்த பொருட்கள்" : "Latest scanned items"}
                  </p>
                  <p className="mt-1 text-sm font-extrabold text-slate-950">
                    {cartCount} {locale === "si" ? "භාණ්ඩ" : locale === "ta" ? "பொருட்கள்" : cartCount === 1 ? "item" : "items"} · {formatLkr(netTotal)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBarcodeScannerOpen(true)}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-extrabold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98]"
                >
                  <span aria-hidden="true">⌗</span>
                  {locale === "si" ? "තවත් ස්කෑන්" : locale === "ta" ? "அடுத்ததை ஸ்கேன்" : "Scan next"}
                </button>
              </div>
              <div className="mt-3 space-y-2">
                {lines.slice(0, 3).map((line, index) => (
                  <div key={line.product.id} className="flex min-w-0 items-center gap-2.5 rounded-xl border border-white/90 bg-white/85 p-2 shadow-sm">
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <p className="min-w-0 flex-1 truncate text-xs font-extrabold text-slate-900">{groceryProductLabel(line.product, locale)}</p>
                        {index === 0 && <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wide text-emerald-700">{locale === "si" ? "දැන් එක් කළා" : locale === "ta" ? "இப்போது சேர்க்கப்பட்டது" : "Just added"}</span>}
                      </div>
                      <p className="mt-0.5 truncate text-[10px] font-semibold text-slate-500">
                        {groceryProductQuantityLabel(line.qty, line.product, locale)}
                      </p>
                    </div>
                    <p className="shrink-0 font-mono text-xs font-extrabold text-slate-900">{formatLkr(line.unitPrice * line.qty)}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between gap-3">
                {lines.length > 3 && (
                  <p className="text-[11px] font-semibold text-slate-500">
                    {locale === "si" ? `තවත් ${lines.length - 3}ක්` : locale === "ta" ? `மேலும் ${lines.length - 3}` : `+ ${lines.length - 3} more in bill`}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => document.getElementById("grocery-checkout")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  className="ml-auto inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-sm transition hover:border-emerald-300 hover:text-emerald-800"
                >
                  {locale === "si" ? "බිල්පත බලන්න" : locale === "ta" ? "பில்லைப் பார்க்க" : "Review bill"}
                </button>
              </div>
            </div>
          </section>
        )}

        {barcodeScannerOpen && <BarcodeCameraScanner locale={locale} allowContinuous onDetected={handlePosBarcodeDetected} onClose={() => setBarcodeScannerOpen(false)} />}

        <WriteDisabledHint className="mb-5" />

        {testMode && groceryPos && (
          <section className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 shadow-sm" aria-live="polite">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-200 text-amber-900" aria-hidden="true">✓</span>
              <div>
                <h2 className="text-sm font-extrabold tracking-wide text-amber-950">{testCopy.banner}</h2>
                <p className="mt-1 text-xs leading-5 text-amber-900">{testCopy.description}</p>
              </div>
            </div>
          </section>
        )}
        {testMode && groceryPos && showTestBills && (
          <section className="mb-5 rounded-2xl border border-amber-200 bg-white p-4 shadow-sm" aria-label={testCopy.history}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-slate-950">{testCopy.history} <span className="text-amber-700">· {testBills.length}</span></h2>
                <p className="mt-1 text-xs text-slate-500">{testCopy.sharedInfo}</p>
              </div>
              <button type="button" onClick={() => void clearAllTestBills()} disabled={saving || testBills.length === 0} className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50">{testCopy.clear}</button>
            </div>
            {testBills.length === 0 ? (
              <p className="mt-4 rounded-xl bg-slate-50 px-4 py-5 text-center text-sm text-slate-500">{testCopy.empty}</p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
                {testBills.map((bill) => (
                  <article key={bill.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-extrabold text-amber-800">{bill.billNo}</p>
                      <p className="mt-1 text-xs text-slate-500">{new Date(bill.createdAt).toLocaleString(locale === "si" ? "si-LK" : locale === "ta" ? "ta-LK" : "en-LK")}</p>
                      <p className="mt-1 break-words text-xs text-slate-700">{bill.lines.map((line) => `${line.productName} × ${line.qty}`).join(" · ")}</p>
                      <p className="mt-1 font-mono text-sm font-extrabold text-slate-950">{formatLkr(bill.total)}</p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <button type="button" disabled={saving} onClick={() => editGroceryTestBill(bill)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50">{testCopy.edit}</button>
                      <button type="button" disabled={saving} onClick={() => void deleteTestBill(bill)} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 transition hover:bg-rose-100 disabled:cursor-wait disabled:opacity-60">{testCopy.remove}</button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {groceryPos && !!user?.id && org.isAuthenticated && localPlan && (
          <p role="status" className={"mt-2 text-xs font-semibold " + (localAccess ? "text-emerald-700" : "text-amber-800")}>
            {localAccess
              ? (locale === "si" ? "නොබැඳි මුදල් ගෙවීම් සඳහා සූදානම්" : locale === "ta" ? "இணைப்பில்லா பண விற்பனைக்குத் தயார்" : "Offline cash checkout ready")
              : (locale === "si" ? "නොබැඳි ගෙවීම් තවම සූදානම් නැත. අන්තර්ජාලයට සම්බන්ධ වන්න." : locale === "ta" ? "இணைப்பில்லா விற்பனை இன்னும் தயாரில்லை. இணையத்துடன் இணைக்கவும்." : "Offline checkout is not ready yet. Connect to prepare the catalogue.")}
          </p>
        )}

        {(!isOnline || offlineQueue.length > 0) && (
          <div className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-xs font-bold ${
            !isOnline
              ? "border-amber-300 bg-amber-50 text-amber-950"
              : "border-sky-200 bg-sky-50 text-sky-950"
          }`}>
            <span>
              {!isOnline
                ? locale === "si"
                  ? `Offline මාදිලිය · අන්තර්ජාලය නැත — විකුණුම් මෙහි සුරැකී පසුව ස්වයංක්‍රීයව සමමුහුර්ත වේ${offlineQueue.length > 0 ? ` (${offlineQueue.length} පොරොත්තුවෙන්)` : ""}.`
                  : locale === "ta"
                    ? `Offline நிலை · இணையம் இல்லை — பில்கள் இங்கே சேமிக்கப்பட்டு இணையம் வந்ததும் தானாக ஒத்திசைக்கப்படும்${offlineQueue.length > 0 ? ` (${offlineQueue.length} நிலுவை)` : ""}.`
                    : `Offline mode · Only eligible walk-in cash sales can be saved locally. Other payments require a connection.`
                : locale === "si"
                  ? `Offline සුරැකූ බිල්පත් ${offlineQueue.length}ක් සමමුහුර්ත කිරීමට සූදානම්.`
                  : locale === "ta"
                    ? `${offlineQueue.length} offline பில்கள் ஒத்திசைக்கத் தயார்.`
                    : `${offlineQueue.length} offline bill${offlineQueue.length === 1 ? "" : "s"} ready to sync.`}
            </span>
            {isOnline && offlineQueue.some(entry => !entry.saleSynced) && (
              <button
                type="button"
                disabled={syncingOfflineQueue}
                onClick={() => void syncOfflineQueueNow()}
                className="rounded-lg bg-sky-700 px-3 py-1 text-xs font-extrabold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                {syncingOfflineQueue
                  ? (locale === "si" ? "සමමුහුර්ත වෙමින්…" : locale === "ta" ? "ஒத்திசைக்கிறது…" : "Syncing…")
                  : (locale === "si" ? "දැන් සමමුහුර්ත කරන්න" : locale === "ta" ? "இப்போது ஒத்திசை" : "Sync Now")}
              </button>
            )}
          </div>
        )}

        {offlineQueue.some(entry => entry.saleSynced) && (
          <aside className="my-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            <p className="font-bold">{locale === "si" ? "පාරිභෝගික ගෙවීම් පරීක්ෂා කරන්න" : locale === "ta" ? "வாடிக்கையாளர் கட்டணங்களைச் சரிபார்க்கவும்" : "Review customer payments"}</p>
            <p className="mt-1">{locale === "si" ? "බිල්පත සමමුහුර්ත විය. වෙනම ගෙවීම සටහන් වී ඇත්දැයි පරීක්ෂා කරන්න." : locale === "ta" ? "பில் ஒத்திசைக்கப்பட்டது. தனிக் கட்டணம் பதிவானதா எனச் சரிபார்க்கவும்." : "The bill synced. Verify the separate customer payment in the ledger and record it if needed."}</p>
            {offlineQueue.filter(entry => entry.saleSynced).map(entry => (
              <div key={entry.saleId} className="mt-2 flex flex-wrap items-center gap-3">
                <span>{entry.billNo ?? entry.offlineBillNo} · {formatLkr(entry.nayaSettlement?.amount ?? 0)}</span>
                {orgRole === "owner" && <button type="button" className="font-bold underline" onClick={() => {
                  if (!window.confirm(locale === "si" ? "ගෙවීම පරීක්ෂා කර අවසන් ද?" : locale === "ta" ? "கட்டணத்தைச் சரிபார்த்துவிட்டீர்களா?" : "Have you verified or recorded this payment in the customer ledger? This removes only the local reminder.")) return;
                  if (!org.id) return;
                  try { resolveOfflineSettlementReview(org.id, entry.saleId); setOfflineQueue(readOfflineAtomicSales(org.id)); }
                  catch { setMessage("The local reminder could not be updated."); }
                }}>{locale === "si" ? "පරීක්ෂා කළ බව සලකුණු කරන්න" : locale === "ta" ? "சரிபார்த்ததாகக் குறிக்கவும்" : "Mark reviewed"}</button>}
              </div>
            ))}
          </aside>
        )}

        {message && (
          <div className="mb-5 rounded-xl border border-teal-100 bg-teal-50 px-4 py-3 text-sm font-semibold text-teal-900">
            {message}
            {lastBillId && (
              <Link href={`/bills/${lastBillId}`} className="ml-2 font-bold underline">
                {t("sales.view_bill")}
              </Link>
            )}
          </div>
        )}

        {groceryPos && groceryLiveMetrics ? (
          <section className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/90 px-3.5 py-2 text-xs shadow-sm">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-semibold text-slate-500">
                {grocery("todaySales")}:{" "}
                <strong className="font-mono font-extrabold text-teal-800">
                  {formatLkr(groceryLiveMetrics.intelligence.todaySales)}
                </strong>
              </span>
              <span className="font-semibold text-slate-500">
                {grocery("billsGenerated")}:{" "}
                <strong className="font-mono font-extrabold text-slate-900">
                  {groceryLiveMetrics.intelligence.todayTransactions}
                </strong>
              </span>
              <span className="hidden font-semibold text-slate-500 sm:inline">
                {grocery("averageBill")}:{" "}
                <strong className="font-mono font-extrabold text-emerald-700">
                  {formatLkr(groceryLiveMetrics.intelligence.averageBasket)}
                </strong>
              </span>
              <span className="hidden font-semibold text-slate-500 md:inline">
                {grocery("itemsSold")}:{" "}
                <strong className="font-mono font-extrabold text-slate-900">
                  {groceryLiveMetrics.itemsSold}
                </strong>
              </span>
            </div>
            <span className="text-[11px] font-semibold text-slate-400">
              F2 Search · F3 Weight · F4 Hold · Del / Ctrl+Bksp Remove · F8 Cash · F9 Complete
            </span>
          </section>
        ) : (
          <section className="mt-4 grid gap-3 sm:grid-cols-3">
            <ProStatCard
              label={t("sales.cart_items")}
              value={String(cartCount)}
              hint={lines.length ? `${lines.length} ${t("sales.product_lines")}` : t("sales.no_selected")}
              icon={<SalesIcon className="h-5 w-5" />}
              tone="teal"
            />
            <ProStatCard
              label={t("sales.gross")}
              value={formatLkr(gross)}
              hint={discountClamped > 0 ? `${t("sales.discount")} ${formatLkr(discountClamped)}` : t("sales.before_discount")}
              icon={<BillsIcon className="h-5 w-5" />}
              tone="slate"
            />
            <ProStatCard
              label={t("common.total")}
              value={formatLkr(netTotal)}
              hint={paymentSummaryLabel}
              icon={<CostingIcon className="h-5 w-5" />}
              tone="emerald"
            />
          </section>
        )}



        {inStock.length === 0 ? (
          <section className="mt-6">
            {groceryPos ? (
              <div className="flex flex-col gap-4 rounded-2xl border border-blue-100 bg-[radial-gradient(circle_at_top_right,_rgba(129,140,248,0.14),transparent_34%),linear-gradient(105deg,#f8fbff,#ffffff_54%,#eef6ff)] px-5 py-4 shadow-[0_10px_28px_rgba(59,130,246,0.07)] sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <span className="text-[10px] font-black uppercase tracking-[0.16em] text-blue-700">{locale === "si" ? "නාමාවලිය සූදානම්" : locale === "ta" ? "பட்டியல் தயார்" : "Catalogue ready"}</span>
                  <h2 className="mt-1 text-base font-bold tracking-[-0.025em] text-slate-950">{locale === "si" ? "ආරම්භක භාණ්ඩ Stock හි ඇත" : locale === "ta" ? "தொடக்கப் பொருட்கள் கையிருப்பில் உள்ளன" : "Starter products are in Stock"}</h2>
                  <p className="mt-1 text-xs leading-5 text-slate-600">{locale === "si" ? "විකිණීමට පෙර සැබෑ මිල, barcode සහ ලැබුණු තොගය ඇතුළත් කර සක්‍රිය කරන්න." : locale === "ta" ? "விற்பனைக்கு முன் உண்மையான விலை, barcode மற்றும் பெற்ற சரக்கை உள்ளிட்டு செயல்படுத்தவும்." : "Enter real prices, barcodes and received stock in Stock before activating these items for sale."}</p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <ProButton href="/stock" variant="secondary">{t("sales.add_stock_link")}</ProButton>
                </div>
              </div>
            ) : (
              <ProCard>
                <ProEmptyState
                  title={t("sales.no_stock")}
                  description={t("sales.add_stock_first_desc")}
                  action={<ProButton href="/stock">{t("sales.add_stock_link")}</ProButton>}
                />
              </ProCard>
            )}
          </section>
        ) : (
          <section className={`mt-3 grid gap-5 ${groceryPos ? "grid-cols-1" : "xl:grid-cols-[1.45fr_0.85fr]"}`}>
            <div className="min-w-0 space-y-3">
              {groceryPos ? (
                <div className="flex min-w-0 items-center gap-2">
                  {categoryScrollState.canScrollLeft && (
                    <button
                      type="button"
                      aria-label={locale === "si" ? "පෙර කාණ්ඩ" : locale === "ta" ? "முந்தைய வகைகள்" : "Previous categories"}
                      title={locale === "si" ? "පෙර කාණ්ඩ" : locale === "ta" ? "முந்தைய வகைகள்" : "Previous categories"}
                      aria-controls="grocery-pos-category-strip"
                      onClick={() => categoryScrollerRef.current?.scrollBy({ left: -240, behavior: "smooth" })}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-sm font-bold text-teal-700 transition hover:bg-teal-50 focus:outline-none focus:ring-2 focus:ring-teal-200"
                    >
                      <span aria-hidden="true">←</span>
                    </button>
                  )}
                  <div
                    id="grocery-pos-category-strip"
                    ref={categoryScrollerRef}
                    onScroll={updateCategoryScrollState}
                    tabIndex={categoryScrollState.canScrollLeft || categoryScrollState.canScrollRight ? 0 : undefined}
                    className="flex min-w-0 flex-1 gap-2 overflow-x-auto overscroll-x-contain py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  >
                    <button
                      type="button"
                      aria-pressed={categoryFilter === "all"}
                    onClick={() => { setSearch(""); setGroceryBrowseRequested(true); setCategoryFilter("all"); setResultLimit(30); }}
                      className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition ${categoryFilter === "all" ? "border border-teal-700 bg-teal-700 text-white" : "border border-slate-200 bg-white text-slate-600 hover:border-teal-400"}`}
                    >
                      {grocery("allProducts")} <span className="opacity-70">{inStock.length}</span>
                    </button>
                    {categories.map((category) => (
                      <button
                        key={category.name}
                        type="button"
                        aria-pressed={categoryFilter === category.name}
                        onClick={() => { setSearch(""); setGroceryBrowseRequested(true); setCategoryFilter(category.name); setResultLimit(30); }}
                        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition ${categoryFilter === category.name ? "border border-teal-700 bg-teal-700 text-white" : "border border-slate-200 bg-white text-slate-600 hover:border-teal-400"}`}
                      >
                        <GroceryCategoryArt label={category.name} className="h-4 w-4" />
                        {groceryCategoryLabel(category.name, locale)} <span className="opacity-70">{category.count}</span>
                      </button>
                    ))}
                  </div>
                  {categoryScrollState.canScrollRight && (
                    <button
                      type="button"
                      aria-label={locale === "si" ? "තවත් කාණ්ඩ" : locale === "ta" ? "மேலும் வகைகள்" : "More categories"}
                      title={locale === "si" ? "තවත් කාණ්ඩ" : locale === "ta" ? "மேலும் வகைகள்" : "More categories"}
                      aria-controls="grocery-pos-category-strip"
                      onClick={() => categoryScrollerRef.current?.scrollBy({ left: 240, behavior: "smooth" })}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-sm font-bold text-teal-700 transition hover:bg-teal-50 focus:outline-none focus:ring-2 focus:ring-teal-200"
                    >
                      <span aria-hidden="true">→</span>
                    </button>
                  )}
                </div>
              ) : (
              <ProCard
                title={t("sales.products_title")}
                eyebrow={t("sales.fast_checkout_eyebrow")}
                action={<ProBadge tone="emerald">{inStock.length} available</ProBadge>}
              >
                <div className="relative">
                  <input
                    type="search"
                    value={search}
                    autoFocus={fastRetail}
                    autoComplete="off"
                    onChange={(event) => {
                      setSearch(event.target.value);
                      if (fastRetail) setResultLimit(30);
                    }}
                    onKeyDown={(event) => {
                      if (!fastRetail) return;
                      if (event.key === "Enter" && quickAddCandidate) {
                        event.preventDefault();
                        addOne(quickAddCandidate);
                      }
                      if (event.key === "Escape") setSearch("");
                    }}
                    placeholder={
                      org.sector === "pharmacy"
                        ? (si ? "ඖෂධය, generic නම, brand, strength, code හෝ barcode…" : "Search medicine, generic, brand, strength, code or barcode…")
                        : org.sector === "spare_parts"
                          ? (si ? "කොටස් නම, Part/OEM අංකය, වාහන මාදිලිය හෝ බින් ස්ථානය…" : "Search part name, Part/OEM no, vehicle fitment, bin or barcode…")
                          : org.sector === "electricals"
                            ? (si ? "භාණ්ඩය, වෙළඳ නාමය, Part අංකය, ව්‍යාපෘතිය හෝ බින් ස්ථානය…" : "Search cable, fixture, brand, part no, project tag or bin…")
                            : fastRetail
                              ? (si ? "Barcode scan කරන්න හෝ භාණ්ඩය, brand හෝ code සොයන්න…" : "Scan barcode or search product, brand or code…")
                              : t("sales.search_placeholder")
                    }
                    className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-teal-300 focus:bg-white focus:ring-4 focus:ring-teal-100"
                  />
                </div>

                {fastRetail && (
                  <div className="mt-3 flex min-w-0 items-center gap-2">
                    <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto overscroll-x-contain pb-2 [scrollbar-width:thin] [scrollbar-color:#94a3b8_#e2e8f0] [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 [&::-webkit-scrollbar-track]:rounded-full [&::-webkit-scrollbar-track]:bg-slate-200">
                      <button
                        type="button"
                        onClick={() => { setCategoryFilter("all"); setResultLimit(30); }}
                        className={`shrink-0 rounded-xl px-3 py-2 text-xs font-bold ${categoryFilter === "all" ? "bg-teal-600 text-white" : "border border-slate-200 bg-white text-slate-600"}`}
                      >
                        {si ? "සියල්ල" : "All"} <span className="opacity-70">{inStock.length}</span>
                      </button>
                      {categories.map((category) => (
                        <button
                          key={category.name}
                          type="button"
                          onClick={() => { setCategoryFilter(category.name); setResultLimit(30); }}
                          className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${categoryFilter === category.name ? "bg-teal-600 text-white" : "border border-slate-200 bg-white text-slate-600"}`}
                        >
                          {category.name} <span className="opacity-70">{category.count}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {conditionRelevant && (
                  <div className="mt-3 flex gap-2">
                    {(["all", "new", "used"] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setConditionFilter(value)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold ${conditionFilter === value ? "bg-teal-600 text-white" : "bg-slate-100 text-slate-600"}`}
                      >
                        {value === "all" ? t("stock.filter_all") : value === "new" ? t("stock.condition_new") : t("stock.condition_used")}
                      </button>
                    ))}
                  </div>
                )}
              </ProCard>
              )}

                {groceryPos && !groceryBrowseActive ? null : filtered.length === 0 ? (
                  <ProCard><ProEmptyState title={groceryPos ? categoryFilter === "all" ? grocery("noMatchingProducts") : grocery("emptyCategory") : t("sales.no_match")} description={groceryPos ? grocery("emptyCategoryHint") : t("sales.search_no_match_desc")} /></ProCard>
                ) : groceryPos ? (
                  <section aria-label={grocery("allProducts")} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <ul className="divide-y divide-slate-100">
                      {visibleProducts.map((product) => (
                        <li key={product.id}>
                          <button type="button" onClick={() => addOne(product)}
                            className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600">
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-bold text-slate-950">{groceryProductLabel(product, locale)}</span>
                              <span className="mt-0.5 block text-xs text-slate-600">{groceryProductUnitDescription(product, locale)} · {product.stockQty} {grocery("inStock")}{product.sku ? ` · ${product.sku}` : ""}</span>
                            </span>
                            <span className="shrink-0 font-mono text-sm font-bold text-slate-950">{formatLkr(effectiveUnitPrice(product, customerId, data, undefined))}</span>
                            <span aria-hidden="true" className="rounded-lg bg-teal-700 px-2.5 py-1.5 text-white">+</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {filtered.length > visibleProducts.length && (
                      <button type="button" onClick={() => setResultLimit((n) => n + 30)}
                        className="w-full border-t border-slate-200 px-4 py-3 text-sm font-bold text-teal-700">{grocery("showMore")}</button>
                    )}
                  </section>
              ) : (
                <div className={fastRetail ? groceryPos ? "grid gap-3 sm:grid-cols-2 2xl:grid-cols-3" : "grid gap-2 md:grid-cols-2 2xl:grid-cols-3" : "grid gap-3 md:grid-cols-2"}>
                  {visibleProducts.map((product) => {
                    const qty = cart[product.id] ?? 0;
                    const selected = qty > 0;
                    const selectedPrice = effectiveUnitPrice(product, customerId, data,
                      groceryPos && orgRole !== "owner" && orgRole !== "manager" ? undefined : priceOverrides[product.id]);
                    const unitPrice = groceryPos && selectedPrice <= 0 ? product.sellPrice : selectedPrice;
                    const rx = org.sector === "pharmacy" && boolField(product.customFields.requiresPrescription);
                    return (
                      <article
                        key={product.id}
                        className={`flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border bg-white transition ${groceryPos ? "shadow-[0_4px_14px_rgba(15,23,42,0.04)] hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-[0_10px_22px_rgba(15,23,42,0.08)]" : "p-4"} ${selected ? "border-teal-400 ring-2 ring-teal-100" : "border-slate-200/90"}`}
                      >
                        <div>
                        <div className={`${groceryPos ? "p-3" : "flex items-start justify-between gap-3"}`}>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h2 className={`text-sm font-bold text-slate-950 ${groceryPos ? "line-clamp-2 break-normal leading-5 [overflow-wrap:normal]" : "truncate"}`}>{groceryPos ? groceryProductLabel(product, locale) : product.name}</h2>
                              {conditionRelevant && <ProductConditionBadge condition={product.condition} />}
                              {rx && <ProBadge tone="amber">Rx</ProBadge>}
                            </div>
                            <p className={`mt-1 text-xs font-medium text-slate-500 ${groceryPos ? "flex items-center justify-between gap-2" : ""}`}>
                              {groceryPos ? (
                                <>
                                  <span className="truncate">{groceryProductUnitDescription(product, locale)}</span>
                                  <span className={`shrink-0 text-[11px] font-bold ${product.stockQty <= (product.reorderLevel ?? 0) ? "text-amber-700" : "text-emerald-700"}`}>
                                    {product.stockQty} {grocery("inStock")}
                                  </span>
                                </>
                              ) : (
                                <>{product.sku ? `${product.sku} · ` : ""}{product.category || "General"}</>
                              )}
                            </p>
                            {org.sector === "pharmacy" && (
                              <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-slate-500">
                                {[product.customFields.genericName, product.customFields.strength, product.customFields.brand, product.customFields.packSize]
                                  .filter(Boolean).map(String).join(" · ") || (si ? "Batch පාලිත තොග" : "Batch-controlled stock")}
                              </p>
                            )}
                            {org.sector === "spare_parts" && (
                              <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-slate-500">
                                {[
                                  product.customFields.partNo && `Part: ${product.customFields.partNo}`,
                                  product.customFields.oemNo && `OEM: ${product.customFields.oemNo}`,
                                  product.customFields.fitment,
                                  product.customFields.binLocation && `Bin: ${product.customFields.binLocation}`,
                                ]
                                  .filter(Boolean)
                                  .map(String)
                                  .join(" · ")}
                              </p>
                            )}
                            {org.sector === "electricals" && (
                              <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-slate-500">
                                {[
                                  product.customFields.brand,
                                  product.customFields.partNo && `Part: ${product.customFields.partNo}`,
                                  product.customFields.binLocation && `Bin: ${product.customFields.binLocation}`,
                                  product.customFields.jobTag && `Project: ${product.customFields.jobTag}`,
                                ]
                                  .filter(Boolean)
                                  .map(String)
                                  .join(" · ")}
                              </p>
                            )}
                          </div>
                          {!groceryPos && (
                            <div className="shrink-0 text-right">
                              <p className="text-sm font-bold text-slate-950">{formatLkr(unitPrice)}</p>
                              <p className="mt-1 text-[10px] font-semibold text-slate-400">{product.stockQty} in stock</p>
                            </div>
                          )}
                        </div>
                        </div>
                        <div className={`flex items-center justify-between gap-2 ${groceryPos ? "border-t border-slate-100 px-3 py-2" : "mt-4"}`}>
                          {groceryPos ? (
                            <>
                              <span className="font-mono text-sm font-extrabold text-slate-950">{formatLkr(unitPrice)}</span>
                              <button
                                type="button"
                                aria-label={`${grocery("add")} ${groceryProductLabel(product, locale)}`}
                                onClick={() => addOne(product)}
                                className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-violet-600 text-lg font-semibold text-white shadow-[0_6px_14px_rgba(59,130,246,0.24)] transition hover:brightness-110 active:scale-95"
                              >+
                              </button>
                            </>
                          ) : <>
                          <div className="flex items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                            <button
                              type="button"
                              aria-label={`Decrease ${product.name}`}
                              onClick={() => setQty(product.id, qty - 1, product.stockQty)}
                              className="flex h-10 w-10 items-center justify-center text-lg font-bold text-slate-600 hover:bg-white focus:outline-none focus:ring-2 focus:ring-inset focus:ring-teal-400"
                            >−</button>
                            <input
                              aria-label={`${product.name} quantity`}
                              type="number"
                              min={0}
                              max={product.stockQty}
                              step="any"
                              value={qty || ""}
                              onChange={(event) => setQty(product.id, Number(event.target.value), product.stockQty)}
                              className="h-10 w-14 border-x border-slate-200 bg-white text-center text-sm font-bold outline-none focus:ring-2 focus:ring-inset focus:ring-teal-400"
                            />
                            <button
                              type="button"
                              aria-label={`Increase ${product.name}`}
                              onClick={() => setQty(product.id, qty + 1, product.stockQty)}
                              className="flex h-10 w-10 items-center justify-center text-lg font-bold text-teal-700 hover:bg-white focus:outline-none focus:ring-2 focus:ring-inset focus:ring-teal-400"
                            >+</button>
                          </div>
                          <span className="font-mono text-sm font-bold text-teal-700">{formatLkr(unitPrice * qty)}</span>
                          </>}
                        </div>
                      </article>
                    );
                  })}
                  {fastRetail && filtered.length > visibleProducts.length && (
                    <button
                      type="button"
                      onClick={() => setResultLimit((value) => value + 30)}
                      className="min-h-24 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-left hover:border-teal-300 hover:bg-teal-50"
                    >
                      <span className="block text-sm font-bold text-slate-800">{groceryPos ? grocery("showMore") : si ? "තවත් භාණ්ඩ පෙන්වන්න" : "Show more products"}</span>
                      <span className="mt-1 block text-xs text-slate-500">{visibleProducts.length} / {filtered.length}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <aside
              id={groceryPos ? "grocery-checkout" : undefined}
              className={groceryPos ? "scroll-mt-24 lg:fixed lg:bottom-3 lg:right-4 lg:top-10 lg:z-10 lg:w-[392px]" : "scroll-mt-24 lg:sticky lg:top-3 lg:self-start"}
            >
              <div className={`flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm ${groceryPos ? "lg:h-full" : "lg:max-h-[calc(100vh-1.5rem)]"}`}>
                {/* Pinned Checkout Header */}
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 py-2.5">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-[0.18em] text-teal-700">
                      {groceryPos ? grocery("checkout") : t("sales.checkout_eyebrow")}
                    </p>
                    <h2 className="text-sm font-extrabold text-slate-950">
                      {groceryPos ? grocery("cart") : t("sales.cart_title")}
                      {cartCount > 0 && (
                        <span className="ml-2 rounded-full bg-teal-50 px-2 py-0.5 font-mono text-xs font-bold text-teal-800">
                          {cartCount}
                        </span>
                      )}
                    </h2>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t("common.total")}</p>
                    <p className={`${groceryPos ? "text-3xl font-bold tracking-tight tabular-nums" : "font-mono text-lg font-black"} text-slate-950`}>{formatLkr(netTotal)}</p>
                  </div>
                </div>

                {/* Independently Scrollable Checkout Body */}
                <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-2.5">
                {lines.length === 0 ? (
                  <ProEmptyState title={groceryPos ? grocery("noItemsSelected") : t("sales.no_selected")} description={groceryPos ? (locale === "si" ? "බිල්පත ආරම්භ කිරීමට භාණ්ඩයක් සොයන්න හෝ ස්කෑන් කරන්න." : locale === "ta" ? "பில்லிங் தொடங்க பொருளைத் தேடவும் அல்லது ஸ்கேன் செய்யவும்." : "Search or scan a product to start billing.") : t("sales.choose_products_desc")} />
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {lines.map((line) => {
                      const isLineActive = activeCartLine?.product.id === line.product.id;
                      return (
                      <div
                        key={line.product.id}
                        onClick={() => setSelectedCartProductId(line.product.id)}
                        className={`px-2.5 py-1.5 transition ${isLineActive ? "border-l-2 border-l-teal-500 bg-teal-50/40" : "hover:bg-slate-50/70"}`}
                      >
                        {/* Row 1: Editable Item Name + Line Total + Remove */}
                        <div className="flex items-center gap-1.5">
                          <div className="min-w-0 flex-1">
                            {canOverridePosPrice && groceryPos ? (
                              <input
                                type="text"
                                aria-label={locale === "si" ? "භාණ්ඩයේ නම" : locale === "ta" ? "பொருளின் பெயர்" : "Item name"}
                                value={nameOverrides[line.product.id] ?? line.product.name}
                                onChange={(event) => setNameOverrides((current) => ({ ...current, [line.product.id]: event.target.value }))}
                                className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-xs font-bold text-slate-950 outline-none hover:border-slate-200 hover:bg-white focus:border-teal-400 focus:bg-white"
                              />
                            ) : (
                              <p className="truncate text-xs font-bold text-slate-950">{groceryPos ? groceryProductLabel(line.product, locale) : line.product.name}</p>
                            )}
                          </div>
                          <p className="shrink-0 text-sm font-bold tabular-nums text-slate-950">{formatLkr(line.unitPrice * line.qty)}</p>
                          {groceryPos && (
                            <button
                              type="button"
                              title="Remove (Del / Ctrl+Backspace)"
                              aria-label={`${grocery("removeItem")} ${groceryProductLabel(line.product, locale)}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                setQty(line.product.id, 0, line.product.stockQty);
                              }}
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-sm font-bold text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                            >
                              ×
                            </button>
                          )}
                        </div>

                        {/* Row 2: Compact Qty + @ Unit Price + Weight/Rs toggle + Save to Stock */}
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {groceryPos ? (
                            <div className="inline-flex items-center overflow-hidden rounded-md border border-slate-200 bg-white">
                              <button
                                type="button"
                                aria-label={`${grocery("decrease")} ${groceryProductLabel(line.product, locale)}`}
                                onClick={() => {
                                  setQtyDrafts((current) => {
                                    if (!(line.product.id in current)) return current;
                                    const next = { ...current };
                                    delete next[line.product.id];
                                    return next;
                                  });
                                  setQty(line.product.id, Math.max(0, Math.round((line.qty - 1) * 1000) / 1000), testMode ? Number.MAX_SAFE_INTEGER : line.product.stockQty);
                                }}
                                className="flex h-8 w-8 items-center justify-center text-sm font-bold text-slate-600 hover:bg-slate-50"
                              >−</button>
                              <input
                                type="number"
                                min={0}
                                max={testMode ? undefined : line.product.stockQty}
                                step="any"
                                aria-label={`${t("common.qty")} ${line.product.name}`}
                                value={qtyDrafts[line.product.id] ?? String(line.qty)}
                                onFocus={(event) => event.currentTarget.select()}
                                onChange={(event) => {
                                  const raw = event.target.value;
                                  setQtyDrafts((current) => ({ ...current, [line.product.id]: raw }));
                                  const parsed = Number(raw);
                                  if (raw.trim() !== "" && Number.isFinite(parsed) && parsed > 0) {
                                    setQty(line.product.id, parsed, testMode ? Number.MAX_SAFE_INTEGER : line.product.stockQty);
                                  }
                                }}
                                onBlur={() => {
                                  setQtyDrafts((current) => {
                                    if (!(line.product.id in current)) return current;
                                    const next = { ...current };
                                    delete next[line.product.id];
                                    return next;
                                  });
                                }}
                                className="h-8 w-14 border-x border-slate-200 bg-white px-1 text-center font-mono text-xs font-bold text-slate-900 outline-none [appearance:textfield] focus:bg-teal-50/40 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                              />
                              <button
                                type="button"
                                aria-label={`${grocery("increase")} ${groceryProductLabel(line.product, locale)}`}
                                onClick={() => {
                                  setQtyDrafts((current) => {
                                    if (!(line.product.id in current)) return current;
                                    const next = { ...current };
                                    delete next[line.product.id];
                                    return next;
                                  });
                                  setQty(line.product.id, Math.round((line.qty + 1) * 1000) / 1000, testMode ? Number.MAX_SAFE_INTEGER : line.product.stockQty);
                                }}
                                className="flex h-8 w-8 items-center justify-center text-sm font-bold text-teal-700 hover:bg-teal-50"
                              >+</button>
                            </div>
                          ) : (
                            <span className="font-mono text-[11px] font-semibold text-slate-500">× {line.qty}</span>
                          )}

                          {canOverridePosPrice ? (
                            <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                              <span>@</span>
                              <input
                                type="number"
                                aria-label={`${t("sales.unit_price")} ${line.product.name}`}
                                min={groceryPos ? 0.01 : 0}
                                step="any"
                                value={priceDrafts[line.product.id] ?? String(line.unitPrice)}
                                onFocus={(event) => event.currentTarget.select()}
                                onChange={(event) => {
                                  const raw = event.target.value;
                                  setPriceDrafts((current) => ({ ...current, [line.product.id]: raw }));
                                  const parsed = Number(raw);
                                  const minPrice = groceryPos ? 0.01 : 0;
                                  if (raw.trim() !== "" && Number.isFinite(parsed) && parsed >= minPrice) {
                                    setPriceOverrides((current) => ({ ...current, [line.product.id]: parsed }));
                                    setPendingSaleId(null);
                                  }
                                }}
                                onBlur={() => {
                                  setPriceDrafts((current) => {
                                    if (!(line.product.id in current)) return current;
                                    const next = { ...current };
                                    delete next[line.product.id];
                                    return next;
                                  });
                                }}
                                className="h-6 w-20 rounded-md border border-slate-200 bg-white px-1.5 text-right font-mono text-xs font-bold text-slate-800 outline-none [appearance:textfield] focus:border-teal-400 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                              />
                            </label>
                          ) : (
                            <span className="font-mono text-[11px] text-slate-500">@ {formatLkr(line.unitPrice)}</span>
                          )}

                          {groceryPos && (
                            <button
                              type="button"
                              onClick={() => setWeightDialogProduct(line.product)}
                              className="rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-extrabold text-teal-800 hover:bg-teal-100"
                            >
                              {locale === "si" ? "ග්‍රෑම් / රු." : locale === "ta" ? "கிராம் / ரூ." : "g / kg / Rs"}
                            </button>
                          )}

                          {canOverridePosPrice && groceryPos && canWrite && (
                            (nameOverrides[line.product.id] !== undefined && nameOverrides[line.product.id].trim() !== line.product.name) ||
                            (priceOverrides[line.product.id] !== undefined && priceOverrides[line.product.id] !== line.product.sellPrice)
                          ) && (
                            <button
                              type="button"
                              disabled={syncingCatalogueId === line.product.id}
                              onClick={() => void saveLineEditsToStock(line.product, nameOverrides[line.product.id] ?? line.product.name, priceOverrides[line.product.id] ?? line.product.sellPrice)}
                              className="ml-auto rounded-md bg-teal-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                            >
                              {syncingCatalogueId === line.product.id
                                ? t("common.saving")
                                : locale === "si" ? "තොගයට" : locale === "ta" ? "சரக்கில்" : "Save"}
                            </button>
                          )}
                        </div>

                        {groceryPos && (
                          <p className="mt-1 text-[11px] font-semibold text-slate-600">
                            {groceryProductQuantityLabel(line.qty, line.product, locale)}
                          </p>
                        )}

                        {advancedRetail && (
                          <AdvancedSaleSelector
                            productId={line.product.id}
                            qty={line.qty}
                            value={inventoryStates[line.product.id]?.selection}
                            onChange={(next) => setInventoryStates((current) => ({ ...current, [line.product.id]: next }))}
                          />
                        )}
                      </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-2 space-y-1.5 border-t border-slate-200 pt-2 text-xs font-semibold text-slate-600">
                  <div className="flex items-center justify-between gap-2">
                    <span>{t("sales.gross")}: <strong className="font-mono text-slate-950">{formatLkr(gross)}</strong></span>
                    <label className="flex items-center gap-1.5">
                      <span>{t("sales.discount")}</span>
                      <input
                        type="number"
                        min={0}
                        max={gross}
                        placeholder="0"
                        value={discount || ""}
                        onChange={(event) => { setDiscount(Number(event.target.value)); setPendingSaleId(null); }}
                        className="h-7 w-20 rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-xs font-bold text-slate-900 outline-none [appearance:textfield] focus:border-teal-300 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      />
                    </label>
                  </div>
                  {billVat && (
                    <div className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px] ${groceryPos ? "border border-violet-100 bg-violet-50 text-slate-700" : "bg-slate-900 text-slate-200"}`}>
                      <span>{t("vat.taxable")}: <strong className="font-mono">{formatLkr(billVat.subtotal)}</strong></span>
                      <span className={groceryPos ? "text-violet-700" : "text-teal-300"}>{t("vat.output_vat")} (18%): <strong className="font-mono">{formatLkr(billVat.vat)}</strong></span>
                    </div>
                  )}
                </div>

                {!testMode && (
                  <div className="mt-3 space-y-3">
                  <label className="block text-xs font-bold text-slate-700">
                    {t("common.customer")}
                    <select
                      value={customerId}
                      onChange={(event) => resetPricingForCustomer(event.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 outline-none focus:border-teal-300"
                    >
                      <option value="">{t("sales.walk_in_label")}</option>
                      {data.customers.map((customer) => <option key={customer.id} value={customer.id}>{customerOptionText(customer)}</option>)}
                    </select>
                  </label>

                  {selectedCustomer && (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50/75 p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-extrabold text-amber-950">
                            {selectedCustomer.name}
                          </p>
                          <p className="text-[11px] font-semibold text-amber-800">
                            {locale === "si"
                              ? "පෙර ණය (Naya):"
                              : locale === "ta"
                                ? "முந்தைய கடன்:"
                                : "Previous Credit (Naya):"}{" "}
                            <span className="font-mono font-extrabold">
                              {formatLkr(selectedCustomer.creditBalance)}
                            </span>
                            {" · "}
                            {locale === "si"
                              ? "මුළු ණය + බිල:"
                              : locale === "ta"
                                ? "மொத்த நிலுவை:"
                                : "Combined Due:"}{" "}
                            <span className="font-mono font-black text-slate-950">
                              {formatLkr(selectedCustomer.creditBalance + netTotal)}
                            </span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setPartialCreditMode((prev) => !prev);
                            setPendingSaleId(null);
                          }}
                          className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-extrabold transition ${
                            partialCreditMode
                              ? "border-amber-600 bg-amber-600 text-white"
                              : "border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
                          }`}
                        >
                          {partialCreditMode
                            ? locale === "si"
                              ? "✓ කොටස් ගෙවීම / ණය සක්‍රියයි"
                              : locale === "ta"
                                ? "✓ பகுதி கட்டணம் / கடன் செயலில்"
                                : "✓ Partial Pay / Naya Active"
                            : locale === "si"
                              ? "කොටස් ගෙවීම / ණය ගණනය"
                              : locale === "ta"
                                ? "பகுதி கட்டணம் / கடன்"
                                : "Partial Pay / Naya Mode"}
                        </button>
                      </div>

                      {creditCheckout && (
                        <div className="mt-3 space-y-3 border-t border-amber-200/80 pt-3">
                          <div>
                            <label className="mb-1 block text-[11px] font-bold text-slate-700">
                              {locale === "si"
                                ? "පාරිභෝගිකයා දැන් ගෙවන මුදල (රු.)"
                                : locale === "ta"
                                  ? "வாடிக்கையாளர் இப்போது செலுத்தும் தொகை (ரூ.)"
                                  : "Amount Customer Pays Now (LKR)"}
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={partialPayInput}
                              onChange={(event) => {
                                setPartialPayInput(event.target.value);
                                setPendingSaleId(null);
                              }}
                              placeholder="0"
                              className="h-11 w-full rounded-xl border border-amber-300 bg-white px-3 font-mono text-base font-black text-slate-950 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                            />
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPartialPayInput("0")}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:border-amber-400"
                              >
                                {locale === "si" ? "රු. 0 (සම්පූර්ණ ණය)" : locale === "ta" ? "ரூ. 0 (முழு கடன்)" : "Rs. 0 (All Credit)"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setPartialPayInput(String(netTotal))}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:border-amber-400"
                              >
                                {locale === "si" ? "අද බිල" : locale === "ta" ? "இன்றைய பில்" : "Today's Bill"} ({formatLkr(netTotal)})
                              </button>
                              {selectedCustomer.creditBalance > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setPartialPayInput(String(creditCheckout.combinedTotalOwed))}
                                  className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                                >
                                  {locale === "si" ? "මුළු ණයම පියවන්න" : locale === "ta" ? "முழுவதும் தீர்" : "Settle All"} ({formatLkr(creditCheckout.combinedTotalOwed)})
                                </button>
                              )}
                              {[500, 1000, 2000, 5000].map((chip) => (
                                <button
                                  key={chip}
                                  type="button"
                                  onClick={() => setPartialPayInput(String(chip))}
                                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:border-amber-400"
                                >
                                  {formatLkr(chip)}
                                </button>
                              ))}
                            </div>
                          </div>

                          {selectedCustomer.creditBalance > 0 && creditCheckout.amountPaidNow > netTotal && (
                            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-900">
                              <input
                                type="checkbox"
                                checked={applyExtraToOldCredit}
                                onChange={(e) => setApplyExtraToOldCredit(e.target.checked)}
                                className="h-4 w-4 accent-emerald-600"
                              />
                              <span>
                                {locale === "si"
                                  ? `අමතර ${formatLkr(Math.min(selectedCustomer.creditBalance, creditCheckout.amountPaidNow - netTotal))} පෙර ණයෙන් අඩු කරන්න`
                                  : locale === "ta"
                                    ? `கூடுதல் ${formatLkr(Math.min(selectedCustomer.creditBalance, creditCheckout.amountPaidNow - netTotal))}-ஐ முந்தைய கடனில் கழி`
                                    : `Apply extra ${formatLkr(Math.min(selectedCustomer.creditBalance, creditCheckout.amountPaidNow - netTotal))} toward Previous Credit (Naya)`}
                              </span>
                            </label>
                          )}

                          <div className="space-y-1.5 rounded-xl border border-white bg-white/95 p-3 font-mono text-xs">
                            <div className="flex justify-between text-slate-600">
                              <span className="font-sans">{locale === "si" ? "පෙර ණය ශේෂය" : locale === "ta" ? "முந்தைய கடன்" : "Previous Credit"}</span>
                              <span>{formatLkr(creditCheckout.previousCredit)}</span>
                            </div>
                            <div className="flex justify-between text-slate-600">
                              <span className="font-sans">{locale === "si" ? "+ අද බිල්පත" : locale === "ta" ? "+ இன்றைய பில்" : "+ Today's Bill"}</span>
                              <span>{formatLkr(creditCheckout.currentBill)}</span>
                            </div>
                            <div className="flex justify-between font-bold text-emerald-700">
                              <span className="font-sans">{locale === "si" ? "− දැන් ගෙවන මුදල" : locale === "ta" ? "− இப்போது செலுத்துவது" : "− Paid Now"}</span>
                              <span>−{formatLkr(creditCheckout.amountPaidNow)}</span>
                            </div>
                            {creditCheckout.addedToCreditFromCurrentBill > 0 && (
                              <div className="flex justify-between text-amber-800">
                                <span className="font-sans">{locale === "si" ? "අද බිලෙන් ණයට එකතුව" : locale === "ta" ? "இன்றைய பில் கடன்" : "Added to Credit today"}</span>
                                <span>+{formatLkr(creditCheckout.addedToCreditFromCurrentBill)}</span>
                              </div>
                            )}
                            {creditCheckout.paidTowardPreviousCredit > 0 && (
                              <div className="flex justify-between text-teal-800">
                                <span className="font-sans">{locale === "si" ? "පෙර ණයෙන් අඩුවීම" : locale === "ta" ? "முந்தைய கடனில் கழிவு" : "Settled off Previous Credit"}</span>
                                <span>−{formatLkr(creditCheckout.paidTowardPreviousCredit)}</span>
                              </div>
                            )}
                            {creditCheckout.changeDue > 0 && (
                              <div className="flex justify-between font-bold text-blue-700">
                                <span className="font-sans">{locale === "si" ? "ඉතිරි මාරු මුදල" : locale === "ta" ? "மீதி சில்லறை" : "Change to Return"}</span>
                                <span>{formatLkr(creditCheckout.changeDue)}</span>
                              </div>
                            )}
                            <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-black">
                              <span className="font-sans text-slate-900">
                                {locale === "si" ? "නව මුළු ණය ශේෂය" : locale === "ta" ? "புதிய மொத்த கடன்" : "New Total Credit Balance"}
                              </span>
                              <span className={creditCheckout.newCreditBalance === 0 ? "text-emerald-700" : "text-amber-800"}>
                                {creditCheckout.newCreditBalance === 0
                                  ? locale === "si"
                                    ? "රු. 0 (සම්පූර්ණයෙන් පියවුණි ✓)"
                                    : locale === "ta"
                                      ? "ரூ. 0 (முழுதும் தீர்ந்தது ✓)"
                                      : "Rs. 0 (Settled ✓)"
                                  : formatLkr(creditCheckout.newCreditBalance)}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {!customerId && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setWalkInDetailsOpen((prev) => !prev)}
                        className="text-xs font-bold text-teal-700 hover:underline"
                      >
                        {walkInDetailsOpen || walkInName || walkInPhone
                          ? (locale === "si" ? "▾ පාරිභෝගික නම / WhatsApp සඟවන්න" : locale === "ta" ? "▾ பெயர் / WhatsApp மறை" : "▾ Hide walk-in name / WhatsApp")
                          : (locale === "si" ? "+ පාරිභෝගික නම / WhatsApp එක් කරන්න (විකල්ප)" : locale === "ta" ? "+ வாடிக்கையாளர் பெயர் / WhatsApp (விருப்பம்)" : "+ Add walk-in name / WhatsApp (optional)")}
                      </button>
                      {(walkInDetailsOpen || walkInName || walkInPhone) && (
                        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <label className="block text-xs font-bold text-slate-700">
                            {t("sales.walkin_name")}
                            <input
                              value={walkInName}
                              onChange={(event) => { setWalkInName(event.target.value); setPendingSaleId(null); }}
                              className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold outline-none focus:border-teal-300"
                            />
                          </label>
                          <label className="block text-xs font-bold text-slate-700">
                            {t("sales.walkin_phone")}
                            <input
                              type="tel"
                              inputMode="tel"
                              placeholder="07X XXX XXXX"
                              value={walkInPhone}
                              onChange={(event) => { setWalkInPhone(event.target.value); setPendingSaleId(null); }}
                              className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold outline-none focus:border-teal-300"
                            />
                            {walkInPhone.trim() !== "" && !isValidSlMobile(walkInPhone) && (
                              <span className="mt-1 block text-xs font-semibold text-amber-600">{t("msg.phone_invalid")}</span>
                            )}
                          </label>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-bold text-slate-700">{t("common.payment")}</p>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-slate-600">
                        <input
                          type="checkbox"
                          checked={splitPayment}
                          onChange={(event) => {
                            const enabled = event.target.checked;
                            setSplitPayment(enabled);
                            if (enabled) {
                              if (secondaryPayment === payment) {
                                const alternate = (PAYMENT_OPTIONS as CheckoutPayment[]).find((item) => item !== payment) ?? "card";
                                setSecondaryPayment(alternate);
                              }
                              if (secondaryAmount === "" || Number(secondaryAmount) <= 0 || Number(secondaryAmount) >= netTotal) {
                                setSecondaryAmount(netTotal > 0 ? Math.round((netTotal / 2) * 100) / 100 : "");
                              }
                            }
                            setPendingSaleId(null);
                          }}
                          className="h-3.5 w-3.5 accent-teal-600"
                        />
                        <span>{groceryPos ? grocery("splitPayment") : si ? "බෙදා ගෙවීම" : "Split"}</span>
                      </label>
                    </div>
                    <div className="mt-1 grid grid-cols-5 gap-1">
                      {(PAYMENT_OPTIONS as CheckoutPayment[]).map((method) => (
                        <button
                          key={method}
                          type="button"
                          onClick={() => {
                            setPayment(method);
                            if (splitPayment && secondaryPayment === method) {
                              const alternate = (PAYMENT_OPTIONS as CheckoutPayment[]).find((item) => item !== method) ?? "cash";
                              setSecondaryPayment(alternate);
                            }
                            setPendingSaleId(null);
                          }}
                          aria-pressed={payment === method}
                          className={`min-h-10 break-words rounded-lg border px-1 py-2 text-[11px] font-semibold transition ${payment === method ? "border-teal-700 bg-teal-700 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-teal-400 hover:bg-teal-50"}`}
                          title={paymentLabel(t, method)}
                        >
                          {method === "bank_transfer"
                            ? (locale === "si" ? "බැංකු" : locale === "ta" ? "வங்கி" : "Bank")
                            : paymentLabel(t, method)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {splitPayment && (
                    <div className="rounded-xl border border-teal-200 bg-teal-50 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold uppercase tracking-[0.14em] text-teal-700">{si ? "දෙවන ගෙවීම" : "Second payment"}</p>
                          <p className="mt-1 text-xs text-slate-500">{si ? "මෙම මුදල දෙවන ක්‍රමයට යයි. ඉතිරිය පළමු ක්‍රමයට." : "This amount uses the second method; the balance stays on the first."}</p>
                        </div>
                        <ProBadge tone="emerald">Mixed</ProBadge>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2">
                        {(PAYMENT_OPTIONS as CheckoutPayment[])
                          .filter((method) => method !== payment)
                          .map((method) => (
                            <button
                              key={method}
                              type="button"
                              onClick={() => { setSecondaryPayment(method); setPendingSaleId(null); }}
                              className={`rounded-lg border px-3 py-2.5 text-xs font-bold transition ${secondaryPayment === method ? "border-teal-300 bg-white text-teal-800 ring-2 ring-teal-100" : "border-slate-200 bg-white/70 text-slate-600 hover:border-teal-200"}`}
                            >
                              {paymentLabel(t, method)}
                            </button>
                          ))}
                      </div>

                      <label className="mt-3 block text-xs font-bold text-slate-600">
                        {si ? "දෙවන ගෙවීම් මුදල" : "Second payment amount"}
                        <input
                          type="number"
                          min={0.01}
                          max={Math.max(0.01, netTotal - 0.01)}
                          step="any"
                          value={secondaryAmount}
                          onChange={(event) => {
                            setSecondaryAmount(event.target.value === "" ? "" : Number(event.target.value));
                            setPendingSaleId(null);
                          }}
                          className="mt-1.5 h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-right text-sm font-bold text-slate-900 outline-none focus:border-teal-300"
                        />
                      </label>

                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
                          <p className="font-semibold text-slate-500">{paymentLabel(t, payment)}</p>
                          <p className="mt-1 font-mono text-sm font-bold text-slate-900">{formatLkr(primaryTenderPreview)}</p>
                        </div>
                        <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
                          <p className="font-semibold text-slate-500">{paymentLabel(t, secondaryPayment)}</p>
                          <p className="mt-1 font-mono text-sm font-bold text-slate-900">{formatLkr(secondaryAmountValue)}</p>
                        </div>
                      </div>
                    </div>
                  )}

                  {cashTenderPreview > 0 && netTotal > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="pos-cash-received" className="text-xs font-bold text-slate-700">
                          {t("sales.cash_received")}
                        </label>
                        <input
                          id="pos-cash-received"
                          type="number"
                          min={0}
                          step="any"
                          placeholder={String(cashTenderPreview)}
                          value={cashReceived}
                          onChange={(event) => setCashReceived(event.target.value === "" ? "" : Number(event.target.value))}
                          className="h-8 w-28 rounded-lg border border-slate-200 bg-white px-2.5 text-right font-mono text-sm font-extrabold text-slate-950 outline-none [appearance:textfield] focus:border-teal-400 focus:ring-2 focus:ring-teal-100 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        />
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => setCashReceived(cashTenderPreview)}
                          className={`rounded-md border px-2 py-1 text-[11px] font-extrabold transition ${
                            cashReceived === cashTenderPreview
                              ? "border-teal-600 bg-teal-600 text-white"
                              : "border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100"
                          }`}
                        >
                          {si ? "නිවැරදි" : locale === "ta" ? "சரி" : "Exact"}
                        </button>
                        {[500, 1000, 2000, 5000].map((note) => (
                          <button
                            key={note}
                            type="button"
                            onClick={() => setCashReceived(note)}
                            className={`rounded-md border px-2 py-1 font-mono text-[11px] font-bold transition ${
                              cashReceived === note
                                ? "border-slate-900 bg-slate-900 text-white"
                                : "border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50"
                            }`}
                          >
                            {note.toLocaleString()}
                          </button>
                        ))}
                      </div>
                      {cashReceived !== "" && (
                        Number(cashReceived) >= cashTenderPreview ? (
                          <div className="mt-2 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-emerald-900">
                            <span className="text-[11px] font-extrabold uppercase tracking-wide">{t("sales.change_due")}</span>
                            <span className="font-mono text-base font-black">{formatLkr(changeDue)}</span>
                          </div>
                        ) : (
                          <div className="mt-2 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-amber-900">
                            <span className="text-[11px] font-bold">
                              {si ? "තව අවශ්‍යයි" : locale === "ta" ? "மீதம் தேவை" : "Short by"}
                            </span>
                            <span className="font-mono text-sm font-extrabold">
                              {formatLkr(Math.max(0, cashTenderPreview - Number(cashReceived)))}
                            </span>
                          </div>
                        )
                      )}
                    </div>
                  )}

                  {(payment === "cheque" || (splitPayment && secondaryPayment === "cheque")) && (
                    <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                      <label className="text-xs font-bold text-slate-600">Cheque no.
                        <input value={chequeNo} onChange={(event) => { setChequeNo(event.target.value); setPendingSaleId(null); }} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-teal-300" />
                      </label>
                      <label className="text-xs font-bold text-slate-600">Bank
                        <select value={chequeBank} onChange={(event) => { setChequeBank(event.target.value); setPendingSaleId(null); }} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-teal-300">
                          {LK_BANKS.map((bank) => <option key={bank}>{bank}</option>)}
                        </select>
                      </label>
                      <label className="text-xs font-bold text-slate-600">Cheque date
                        <input type="date" value={chequeDate} onChange={(event) => { setChequeDate(event.target.value); setPendingSaleId(null); }} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-teal-300" />
                      </label>
                      <label className="flex min-h-10 items-center gap-2 self-end rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700">
                        <input type="checkbox" checked={postDated} onChange={(event) => { setPostDated(event.target.checked); setPendingSaleId(null); }} /> Post-dated
                      </label>
                    </div>
                  )}

                  {lines.length > 0 && !testMode && (
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <a
                          href={quoteWaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-emerald-300 bg-emerald-50 px-4 text-sm font-bold text-emerald-800 hover:bg-emerald-100"
                        >
                          {t("bills.quote_whatsapp")}
                        </a>
                        {/* Was always just this one deep link — opens
                            WhatsApp with the quote pre-filled, but someone
                            still has to press Send by hand. When the real
                            WhatsApp API is available for this org, offer an
                            actual auto-send too instead of only the manual
                            open-and-send flow. */}
                        {canApiWhatsApp && (
                          <button
                            type="button"
                            disabled={sendingQuoteApi || !isValidSlMobile(recipientPhone)}
                            title={!isValidSlMobile(recipientPhone) ? t("msg.phone_invalid") : undefined}
                            onClick={() => void handleSendQuoteApi()}
                            className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-4 text-sm font-bold text-teal-800 hover:bg-teal-100 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            🚀 {sendingQuoteApi ? t("msg.sending") : t("msg.send_api_whatsapp")}
                          </button>
                        )}
                      </div>
                      {quoteApiFeedback && (
                        quoteApiFeedback.ok ? (
                          <p className="text-center text-xs font-semibold text-emerald-700">{quoteApiFeedback.message}</p>
                        ) : (
                          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900">
                            <p className="font-semibold">{quoteApiFeedback.message}</p>
                            <Link
                              href="/settings/notifications"
                              className="mt-1 inline-block font-semibold text-amber-800 underline underline-offset-2 hover:text-amber-900"
                            >
                              {t("msg.configure_whatsapp_link")}
                            </Link>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>
                )}
                {testMode && (
                  <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
                    <p className="text-sm font-semibold leading-6 text-amber-950">{testCopy.noPayment}</p>
                  </div>
                )}
                </div>

                {/* Always-Visible Pinned Bottom Checkout Footer */}
                <div className="shrink-0 border-t border-slate-200 bg-white/95 px-5 py-3.5 backdrop-blur">
                  {lines.length > 0 && !testMode && (
                    <div className="mb-2.5 flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-600">
                        {creditCheckout
                          ? locale === "si"
                            ? `නව ණය: ${formatLkr(creditCheckout.newCreditBalance)}`
                            : locale === "ta"
                              ? `புதிய கடன்: ${formatLkr(creditCheckout.newCreditBalance)}`
                              : `New Credit: ${formatLkr(creditCheckout.newCreditBalance)}`
                          : cashReceived !== "" && Number(cashReceived) >= cashTenderPreview && cashTenderPreview > 0
                            ? `${t("sales.change_due")}: ${formatLkr(changeDue)}`
                            : paymentSummaryLabel}
                      </span>
                      <span className="font-mono text-base font-black text-slate-950">
                        {formatLkr(netTotal)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={lines.length === 0 && data.sales.length === 0}
                      onClick={() => {
                        const retailPriceByProductId: Record<string, number> = {};
                        const sinhalaNameByProductId: Record<string, string> = {};
                        for (const product of data.products) {
                          const mrp = Number(product.customFields.mrp);
                          retailPriceByProductId[product.id] =
                            Number.isFinite(mrp) && mrp > 0 ? mrp : product.sellPrice;
                          sinhalaNameByProductId[product.id] = groceryProductLabel(product, "si");
                        }
                        if (lines.length > 0) {
                          setCompletedReceipt({
                            sale: {
                              id: "preview",
                              billNo: testMode ? "TEST-PREVIEW" : "PREVIEW",
                              date: new Date().toISOString(),
                              lines: lines.map((line) => ({
                                productId: line.product.id,
                                productName: nameOverrides[line.product.id]?.trim() || line.product.name,
                                qty: line.qty,
                                unitPrice: line.unitPrice,
                                buyPrice: line.product.buyPrice,
                              })),
                              discount: discountClamped,
                              total: netTotal,
                              profit:
                                lines.reduce(
                                  (sum, l) => sum + (l.unitPrice - l.product.buyPrice) * l.qty,
                                  0,
                                ) - discountClamped,
                              paymentMethod: splitPayment ? "mixed" : payment,
                              customerId: customerId || undefined,
                              customerName: buyerName || undefined,
                              creditAmount: creditCheckout
                                ? creditCheckout.addedToCreditFromCurrentBill
                                : payment === "credit"
                                  ? netTotal
                                  : 0,
                            },
                            cashReceived: cashReceived === "" ? null : Number(cashReceived),
                            changeDue: cashReceived === "" ? null : changeDue,
                            retailPriceByProductId,
                            sinhalaNameByProductId,
                            customerPhone: selectedCustomer?.phone || walkInPhone.trim() || undefined,
                            isDraftPreview: true,
                          });
                        } else if (data.sales[0]) {
                          const latestSale = data.sales[0];
                          const latestCust = latestSale.customerId
                            ? data.customers.find((c) => c.id === latestSale.customerId)
                            : undefined;
                          setCompletedReceipt({
                            sale: latestSale,
                            cashReceived: null,
                            changeDue: null,
                            retailPriceByProductId: readSaleRetailPrices(org.id, latestSale.id) ?? {},
                            sinhalaNameByProductId,
                            customerPhone: latestCust?.phone,
                            isDraftPreview: false,
                          });
                        }
                      }}
                      title={
                        lines.length > 0
                          ? locale === "si"
                            ? "80mm බිල්පත බලන්න"
                            : locale === "ta"
                              ? "80mm பில்லைப் பார்"
                              : "Preview 80mm invoice"
                          : locale === "si"
                            ? "අවසන් බිල්පත බලන්න / මුද්‍රණය කරන්න"
                            : locale === "ta"
                              ? "கடைசி பில்லைப் பார் / அச்சிடு"
                              : "View / reprint last bill"
                      }
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3.5 text-xs font-extrabold text-slate-800 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-900 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <BillsIcon className="h-4 w-4 shrink-0" />
                      <span>
                        {lines.length > 0
                          ? locale === "si"
                            ? "බිල"
                            : locale === "ta"
                              ? "பில்"
                              : "Invoice"
                          : locale === "si"
                            ? "පෙර බිල"
                            : locale === "ta"
                              ? "கடைசி பில்"
                              : "Last bill"}
                      </span>
                    </button>
                    {testMode ? (
                      <button
                        type="button"
                        disabled={lines.length === 0 || !canWrite || saving || netTotal <= 0}
                        onClick={() => void handleSale()}
                        className="flex-1 rounded-xl bg-amber-700 py-3.5 text-sm font-extrabold text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600 disabled:opacity-100 disabled:shadow-none disabled:hover:bg-slate-100"
                      >
                        {saving ? t("common.saving") : editingTestBillId ? testCopy.update : testCopy.save}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={lines.length === 0 || !canWrite || saving || identityBlocked || netTotal <= 0}
                        title={!canWrite ? (disabledHint ?? undefined) : identityBlocked ? (si ? "Prescription / batch / variant / IMEI අවශ්‍යතා සම්පූර්ණ කරන්න" : "Complete prescription / inventory requirements") : "F9"}
                        onClick={() => void handleSale()}
                        className="flex-1 rounded-xl bg-teal-700 py-3.5 text-sm font-bold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600 disabled:opacity-100 disabled:shadow-none disabled:hover:bg-slate-100"
                      >
                        {saving ? t("common.saving") : identityBlocked ? (si ? "Checkout අවශ්‍යතා සම්පූර්ණ කරන්න" : "Complete checkout requirements") : groceryPos ? grocery("completed") : splitPayment ? (si ? "බෙදා ගෙවීමෙන් විකිණීම සම්පූර්ණ කරන්න" : "Complete split-payment sale") : t("sales.complete")}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </aside>
          </section>
        )}

        {data.sales.length > 0 && (
          <section className="mt-6">
            <ProCard title={t("sales.recent")} action={<ProBadge tone="slate">Latest 10</ProBadge>}>
              <div className="hidden overflow-x-auto rounded-xl border border-slate-200 md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="whitespace-nowrap px-3 py-2.5">{t("common.date")}</th>
                      <th className="whitespace-nowrap px-3 py-2.5">{t("common.customer")}</th>
                      <th className="whitespace-nowrap px-3 py-2.5">{t("common.payment")}</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-right">{t("common.total")}</th>
                      {canSeeFinancials && <th className="whitespace-nowrap px-3 py-2.5 text-right">{t("sales.profit")}</th>}
                      <th className="whitespace-nowrap px-3 py-2.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {[...data.sales].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 10).map((sale) => (
                      <tr key={sale.id} className="border-b border-slate-200 last:border-0 hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs font-semibold text-slate-600">
                          {new Date(sale.date).toLocaleString("en-LK", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                        </td>
                        <td className="max-w-[140px] truncate px-3 py-2.5 font-bold text-slate-900">{sale.customerName || "—"}</td>
                        <td className="whitespace-nowrap px-3 py-2.5"><ProBadge tone="slate">{sale.paymentMethod === "mixed" ? (si ? "බෙදා ගෙවීම" : "Mixed") : paymentLabel(t, sale.paymentMethod)}</ProBadge></td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums font-semibold text-slate-900">{formatLkr(sale.total)}</td>
                        {canSeeFinancials && <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums font-semibold text-teal-700">{formatLkr(sale.profit)}</td>}
                        <td className="whitespace-nowrap px-3 py-2.5 text-right"><Link href={`/bills/${sale.id}`} className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-700 hover:bg-teal-100">{t("sales.bill")}</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ProCard>
          </section>
        )}
      </ProMain>

      {lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur-xl safe-area-pb xl:hidden">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
            {groceryPos ? (
              <button
                type="button"
                onClick={() => setMobileCartOpen(true)}
                aria-label={locale === "si" ? "බිල්පත් අයිතම බලන්න" : locale === "ta" ? "பில் பொருட்களைப் பார்க்க" : "View bill items"}
                className="min-w-0 flex-1 rounded-xl py-1 text-left transition hover:bg-slate-50 active:scale-[0.99]"
              >
                {lines[0] && <p className="max-w-[52vw] truncate text-[11px] font-bold text-slate-600">{groceryProductLabel(lines[0].product, locale)}</p>}
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{cartCount} {locale === "si" ? "භාණ්ඩ" : locale === "ta" ? "பொருட்கள்" : cartCount === 1 ? "item" : "items"} · {locale === "si" ? "භාණ්ඩ බලන්න" : locale === "ta" ? "பொருட்களைப் பார்க்க" : "View items"}</p>
                <p className="text-lg font-bold text-slate-950">{formatLkr(netTotal)}</p>
                {splitPayment && <p className="text-[10px] font-bold tracking-wide text-teal-600">{si ? "බෙදා ගෙවීම" : "Split payment"}</p>}
              </button>
            ) : (
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{cartCount} items</p>
                <p className="text-lg font-bold text-slate-950">{formatLkr(netTotal)}</p>
                {splitPayment && <p className="text-[10px] font-bold uppercase tracking-wide text-teal-600">{si ? "බෙදා ගෙවීම" : "Split payment"}</p>}
              </div>
            )}
            <button
              type="button"
              disabled={!canWrite || saving || identityBlocked || netTotal <= 0}
              onClick={() => void handleSale()}
              className="rounded-lg bg-teal-600 px-5 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? t("common.saving") : identityBlocked ? (si ? "අවශ්‍යතා" : "Requirements") : groceryPos && testMode ? (editingTestBillId ? testCopy.update : testCopy.save) : t("sales.complete")}
            </button>
          </div>
        </div>
      )}
      {mobileCartOpen && groceryPos && lines.length > 0 && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center xl:hidden">
          <button
            type="button"
            aria-label={locale === "si" ? "වසා දමන්න" : locale === "ta" ? "மூடு" : "Close cart"}
            onClick={() => setMobileCartOpen(false)}
            className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-cart-title"
            className="relative z-10 flex max-h-[82dvh] w-full max-w-2xl flex-col rounded-t-[28px] border border-slate-200 bg-white shadow-[0_-18px_55px_rgba(15,23,42,0.2)] safe-area-pb"
          >
            <div className="shrink-0 border-b border-slate-100 px-5 pb-4 pt-3">
              <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-slate-200" />
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.16em] text-emerald-700">{locale === "si" ? "වත්මන් බිල්පත" : locale === "ta" ? "தற்போதைய பில்" : "CURRENT BILL"}</p>
                  <h2 id="mobile-cart-title" className="mt-1 text-xl font-extrabold text-slate-950">
                    {locale === "si" ? "භාණ්ඩ ලැයිස්තුව" : locale === "ta" ? "பொருள் பட்டியல்" : "Your items"}
                  </h2>
                  <p className="mt-1 text-sm font-semibold text-slate-500">
                    {cartCount} {locale === "si" ? "භාණ්ඩ" : locale === "ta" ? "பொருட்கள்" : cartCount === 1 ? "item" : "items"} · {formatLkr(netTotal)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileCartOpen(false)}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 px-3.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
                >
                  {locale === "si" ? "වසා දමන්න" : locale === "ta" ? "மூடு" : "Close"}
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-4 py-3">
              {lines.map((line) => {
                const productName = groceryProductLabel(line.product, locale);
                const editedName = nameOverrides[line.product.id] ?? line.product.name;
                const maxQty = testMode ? Number.MAX_SAFE_INTEGER : line.product.stockQty;
                const hasCatalogueDiff =
                  (nameOverrides[line.product.id] !== undefined && editedName.trim() !== line.product.name) ||
                  (priceOverrides[line.product.id] !== undefined && priceOverrides[line.product.id] !== line.product.sellPrice);
                return (
                  <article key={line.product.id} className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        {canOverridePosPrice ? (
                          <input
                            type="text"
                            aria-label={locale === "si" ? "භාණ්ඩයේ නම" : locale === "ta" ? "பொருளின் பெயர்" : "Item name"}
                            value={editedName}
                            onChange={(event) => setNameOverrides((current) => ({ ...current, [line.product.id]: event.target.value }))}
                            className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-sm font-extrabold text-slate-950 outline-none focus:border-teal-400 focus:bg-white"
                          />
                        ) : (
                          <p className="truncate text-sm font-extrabold text-slate-950">{productName}</p>
                        )}
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-500">
                            {groceryProductQuantityLabel(line.qty, line.product, locale)} · {formatLkr(line.unitPrice)}
                          </span>
                          <span className="font-mono text-sm font-extrabold text-slate-950">{formatLkr(line.unitPrice * line.qty)}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`${grocery("removeItem")} ${productName}`}
                        onClick={() => setQty(line.product.id, 0, maxQty)}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base font-bold text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        ×
                      </button>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={locale === "si" ? `${productName} ප්‍රමාණය අඩු කරන්න` : locale === "ta" ? `${productName} அளவைக் குறை` : `Decrease ${productName} quantity`}
                          onClick={() => setQty(line.product.id, Math.max(0, Math.round((line.qty - 1) * 1000) / 1000), maxQty)}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-lg font-bold text-slate-700 hover:bg-slate-50"
                        >−</button>
                        <input
                          type="number"
                          min={0}
                          max={testMode ? undefined : maxQty}
                          step="any"
                          aria-label={`${t("common.qty")} ${productName}`}
                          value={line.qty}
                          onChange={(event) => setQty(line.product.id, Number(event.target.value), maxQty)}
                          className="h-10 w-16 rounded-xl border border-slate-200 bg-white px-2 text-center font-mono text-sm font-extrabold text-slate-900 outline-none focus:border-teal-400"
                        />
                        <button
                          type="button"
                          aria-label={locale === "si" ? `${productName} ප්‍රමාණය වැඩි කරන්න` : locale === "ta" ? `${productName} அளவை அதிகரி` : `Increase ${productName} quantity`}
                          disabled={line.qty >= maxQty}
                          onClick={() => setQty(line.product.id, Math.round((line.qty + 1) * 1000) / 1000, maxQty)}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-lg font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                        >+</button>
                      </div>

                      {canOverridePosPrice && (
                        <label className="flex items-center gap-1.5 text-xs font-bold text-slate-500">
                          <span>{locale === "si" ? "මිල" : locale === "ta" ? "விலை" : "Price"}</span>
                          <input
                            type="number"
                            min={0.01}
                            step="any"
                            value={line.unitPrice}
                            onChange={(event) => {
                              setPriceOverrides((current) => ({ ...current, [line.product.id]: Math.max(0.01, Number(event.target.value)) }));
                              setPendingSaleId(null);
                            }}
                            className="h-10 w-24 rounded-xl border border-slate-200 bg-white px-2.5 text-right font-mono text-sm font-extrabold text-slate-900 outline-none focus:border-teal-400"
                          />
                        </label>
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setWeightDialogProduct(line.product)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:border-teal-300 hover:text-teal-700"
                      >
                        {locale === "si" ? "බර / රුපියල් ගණන" : locale === "ta" ? "எடை / ரூபாய்" : "Weight / By Rs."}
                      </button>
                      {canOverridePosPrice && canWrite && hasCatalogueDiff && (
                        <button
                          type="button"
                          disabled={syncingCatalogueId === line.product.id}
                          onClick={() => void saveLineEditsToStock(line.product, editedName, priceOverrides[line.product.id] ?? line.product.sellPrice)}
                          className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
                        >
                          {syncingCatalogueId === line.product.id
                            ? t("common.saving")
                            : locale === "si" ? "තොගයට සුරකින්න" : locale === "ta" ? "சரக்கில் சேமி" : "Save to Stock"}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
            <div className="shrink-0 border-t border-slate-100 bg-white px-4 pb-4 pt-3">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-600">{locale === "si" ? "මුළු එකතුව" : locale === "ta" ? "மொத்தம்" : "Total"}</span>
                <span className="font-mono text-xl font-extrabold text-slate-950">{formatLkr(netTotal)}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => { setMobileCartOpen(false); setBarcodeScannerOpen(true); }}
                  className="inline-flex min-h-12 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-sm font-extrabold text-emerald-800 hover:bg-emerald-100"
                >
                  {locale === "si" ? "තවත් ස්කෑන්" : locale === "ta" ? "அடுத்ததை ஸ்கேன்" : "Scan next"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileCartOpen(false);
                    window.setTimeout(() => document.getElementById("grocery-checkout")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
                  }}
                  className="inline-flex min-h-12 items-center justify-center rounded-xl bg-slate-950 px-3 text-sm font-extrabold text-white hover:bg-slate-800"
                >
                  {locale === "si" ? "බිල්පත බලන්න" : locale === "ta" ? "பில்லைப் பார்க்க" : "Review bill"}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {draftDialogOpen && org.id && data && (
        <HeldSaleDraftsDialog
          organizationId={org.id}
          locale={locale}
          onClose={closeHeldBills}
          onResume={resumeHeldBill}
        />
      )}

      {data && (
        <CashShiftDrawer
          open={cashShiftOpen}
          orgId={org.id ?? ""}
          business={data.business}
          sales={data.sales}
          customerPayments={data.customerPayments}
          onClose={() => setCashShiftOpen(false)}
          onShiftChange={setActiveShift}
        />
      )}

      {data && (
        <GrindingServiceDrawer
          open={grindingOpen}
          orgId={org.id ?? ""}
          saving={addingGrinding}
          onClose={() => setGrindingOpen(false)}
          onAddToBill={handleAddGrindingToBill}
        />
      )}

      {data && weightDialogProduct && (
        <WeightEntryDialog
          open={Boolean(weightDialogProduct)}
          productName={groceryPos ? groceryProductLabel(weightDialogProduct, locale) : weightDialogProduct.name}
          pricePerKg={
            priceOverrides[weightDialogProduct.id] ??
            effectiveUnitPrice(weightDialogProduct, customerId, data)
          }
          maxStockKg={testMode ? Number.MAX_SAFE_INTEGER : weightDialogProduct.stockQty}
          currentQtyKg={cart[weightDialogProduct.id]}
          onClose={() => setWeightDialogProduct(null)}
          onConfirm={(qtyKg) => {
            setQty(weightDialogProduct.id, qtyKg, testMode ? Number.MAX_SAFE_INTEGER : weightDialogProduct.stockQty);
            setCartOrder((current) => [
              weightDialogProduct.id,
              ...current.filter((id) => id !== weightDialogProduct.id),
            ]);
            setWeightDialogProduct(null);
            window.setTimeout(() => document.getElementById("grocery-pos-search")?.focus(), 40);
          }}
        />
      )}
      {data && completedReceipt && (
        <PosReceiptModal
          snapshot={completedReceipt}
          business={data.business}
          onClose={() => {
            setCompletedReceipt(null);
            window.setTimeout(() => document.getElementById("grocery-pos-search")?.focus(), 40);
          }}
        />
      )}
    </AppShell>
  );
}
