"use client";
import {useWords} from "@/components/hvac/ledger";
import {validMaterial} from "@/lib/hvac";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ProductForm } from "@/components/product-form";
import { StockCommandHeader } from "@/components/stock/stock-command-header";
import { GroceryCategoryReview } from "@/components/stock/grocery-category-review";
import { CatalogueIntegrityReview } from "@/components/stock/catalogue-integrity-review";
import { inventoryValuation } from "@/lib/inventory-valuation";
import { ScanStockSheet } from "@/components/stock/scan-stock-sheet";
import { ReceivingBasketSheet, readGrnDraftCount } from "@/components/stock/receiving-basket-sheet";
import { useHardwareBarcodeScanner } from "@/hooks/use-hardware-barcode-scanner";
import { GroceryProductArt } from "@/components/sales/grocery-product-art";
import { ExportActions } from "@/components/export/export-actions";
import { ProductConditionBadge } from "@/components/product-condition-badge";
import { AppShell } from "@/components/shell/app-shell";
import { ProMain, ProLoadingState } from "@/components/ui/pro-shell";
import { EmptyState, StatusBadge, SearchInput, FilterBar, ActionMenu, Pagination } from "@/components/ui/primitives";
import { Drawer, Dialog, ConfirmDialog } from "@/components/ui/overlay";
import { FormField, TextInput } from "@/components/ui/form";
import { DataTable, type DataTableColumn } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { StockIcon, PlusIcon } from "@/components/ui/icons";
import { formatLkr, newId } from "@/lib/format";
import { exportStockCsv } from "@/lib/export";
import { useLocale } from "@/lib/i18n/locale-provider";
import {
  groceryCategoryLabel,
  groceryProductLabel,
  groceryProductSearchText,
  groceryProductUnitDescription,
} from "@/lib/grocery-localization";
import { formatProductFieldBadge } from "@/lib/sector-fields";
import { useAppStore } from "@/lib/store/use-app-store";
import { getLowStockProducts, getReorderSuggestions } from "@/lib/store/actions";
import { getPlan } from "@/lib/subscription/plans";
import { WriteDisabledHint } from "@/components/write-disabled-hint";
import { useWriteAccess } from "@/lib/subscription/use-can-write";
import { useSubscription } from "@/lib/subscription/subscription-provider";
import type { Product, ProductCondition } from "@/lib/types";

type ConditionFilter = "all" | ProductCondition;

const STOCK_PAGE_SIZE = 50;

export default function StockPage() {
  const {
    data,
    ready,
    saveProductToCloud,
    reviewGroceryCategoryToCloud,
    deleteProductToCloud,
    stockInToCloud,
    stockOutToCloud,
    writeOffStockToCloud,
    returnStockToSupplierToCloud,
  } = useAppStore();
  const { org, subscription, canSeeFinancials, can } = useSubscription();
  const { canWrite, disabledHint } = useWriteAccess();
  const hvac=org.sector==="ac_hvac";
  const w=useWords();
  const [movement,setMovement]=useState<Product|null>(null);
  const movementLabel=w("Stock movements","තොග චලන","சரக்கு இயக்கம்");
  const { t, locale } = useLocale();
  const { toast } = useToast();
  const conditionFilterRelevant = org.sector !== "pharmacy" && org.sector !== "grocery";

  // Create/edit drawer — form only exists in the DOM while open.
  const [formOpen, setFormOpen] = useState(false);
  const [categoryReviewOpen, setCategoryReviewOpen] = useState(false);
  const [integrityReviewOpen, setIntegrityReviewOpen] = useState(false);
  const [scanStockOpen, setScanStockOpen] = useState(false);
  const [grnOpen, setGrnOpen] = useState(false);
  const [grnDraftCount, setGrnDraftCount] = useState(0);
  const [hardwareScanCode, setHardwareScanCode] = useState<string | null>(null);
  const [editing, setEditing] = useState<Product | null>(null);
  const createIdsRef = useRef<{ productId: string; openingLogId: string } | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  // Stock in / out dialogs
  const [stockInId, setStockInId] = useState<string | null>(null);
  const [stockInQty, setStockInQty] = useState("1");
  const [savingStockIn, setSavingStockIn] = useState(false);
  const [stockOutId, setStockOutId] = useState<string | null>(null);
  const [stockOutQty, setStockOutQty] = useState("1");
  const [stockOutNote, setStockOutNote] = useState("");
  const [savingStockOut, setSavingStockOut] = useState(false);

  // Write-off / return-to-supplier dialogs (HVAC platform Phase 3 —
  // distinct stock-movement kinds from a manual Stock Out, kept in the
  // overflow menu since they're rarer than Stock In/Out).
  const [writeOffId, setWriteOffId] = useState<string | null>(null);
  const [writeOffQty, setWriteOffQty] = useState("1");
  const [writeOffNote, setWriteOffNote] = useState("");
  const [savingWriteOff, setSavingWriteOff] = useState(false);

  const [returnId, setReturnId] = useState<string | null>(null);
  const [returnQty, setReturnQty] = useState("1");
  const [returnSupplierId, setReturnSupplierId] = useState("");
  const [returnNote, setReturnNote] = useState("");
  const [savingReturn, setSavingReturn] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);

  // The pharmacy/grocery dashboard's "Low stock" KPI card and Replenishment
  // Queue rows link here with ?filter=low-stock and ?q=<product name>
  // respectively — before this, both links landed on an unfiltered list
  // (the dashboard promised a filtered detail view; this page never read
  // either param, so a "clickable" KPI card wasn't actually clickable in
  // any meaningful sense). Seeded once at mount, same pattern as
  // stock/rolls/page.tsx's `?receive=1`.
  const searchParams = useSearchParams();
  const [search, setSearch] = useState(() => searchParams.get("q") ?? "");
  const [conditionFilter, setConditionFilter] = useState<ConditionFilter>("all");
  // Discontinued items default to hidden — matches getLowStockProducts/the
  // sale picker, which already ignore inactive items — with an explicit
  // toggle to review/reactivate them instead of losing them silently.
  const [showInactive, setShowInactive] = useState(false);
  const autoRevealedInactive = useRef(false);
  // HVAC platform Phase 12 — a real filtered view of exactly what needs
  // reordering, not just the metric-card count that existed before.
  const [showLowStockOnly, setShowLowStockOnly] = useState(() => searchParams.get("filter") === "low-stock");
  // Round 2 Section 8 — the product form has never required a non-zero
  // price (only the name field is `required`; buy/sell price both default
  // to and accept 0), so a Rs. 0 item isn't necessarily a demo-seed
  // artifact — the same gap exists for real data entry today, most easily
  // hit by a role that never sees the buy-price field at all (see
  // `canSeeFinancials` below) leaving it at its 0 default. This filter is
  // the data-quality view requested: a zero sell price (or, for financial
  // roles, a zero buy price) silently breaks margin math on that item.
  const [showZeroPriceOnly, setShowZeroPriceOnly] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [search, conditionFilter, showInactive, showLowStockOnly, showZeroPriceOnly, categoryFilter]);

  useEffect(() => {
    if (!conditionFilterRelevant && conditionFilter !== "all") setConditionFilter("all");
  }, [conditionFilterRelevant, conditionFilter]);

  useEffect(() => {
    if (!ready || !data || autoRevealedInactive.current) return;
    autoRevealedInactive.current = true;
    if (org.sector === "grocery" && data.products.length > 0 && data.products.every((product) => !product.active)) {
      setShowInactive(true);
    }
  }, [data, org.sector, ready]);

  useEffect(() => {
    setGrnDraftCount(readGrnDraftCount(org.id));
  }, [org.id]);

  useHardwareBarcodeScanner({
    enabled: Boolean(
      ready &&
      canWrite &&
      !formOpen &&
      !scanStockOpen &&
      !grnOpen &&
      !stockInId &&
      !stockOutId &&
      !writeOffId &&
      !returnId &&
      !deleteTarget,
    ),
    onScan: (code) => {
      setHardwareScanCode(code);
      setScanStockOpen(true);
    },
  });

  if (!ready || !data) {
    return (
      <AppShell>
        <ProMain>
          <ProLoadingState label={t("common.loading")} />
        </ProMain>
      </AppShell>
    );
  }

  const query = search.trim().toLowerCase();
  const searched = query
    ? data.products.filter(
        (p) =>
          (org.sector === "grocery" ? groceryProductSearchText(p) : `${p.name} ${p.sku ?? ""} ${p.category}`.toLowerCase()).includes(query),
      )
    : data.products;
  const byCondition = !conditionFilterRelevant || conditionFilter === "all"
    ? searched
    : searched.filter((p) => p.condition === conditionFilter);
  const byActive = showInactive ? byCondition : byCondition.filter((p) => p.active);
  const categoryKey = (p: Product) => org.sector === "grocery" ? groceryCategoryLabel(p.category, "en") : p.category || "Other";
  const byCategory = categoryFilter === "all" ? byActive : byActive.filter((p) => categoryKey(p) === categoryFilter);
  const lowStock = getLowStockProducts(data.products);
  const lowStockIds = new Set(lowStock.map((p) => p.id));
  const isZeroPriced = (p: Product) => p.sellPrice <= 0 || (canSeeFinancials && p.buyPrice <= 0);
  const zeroPriced = data.products.filter((p) => p.active && isZeroPriced(p));
  const zeroPricedIds = new Set(zeroPriced.map((p) => p.id));
  // Missing cost is an accounting issue, not necessarily a checkout blocker.
  const valuation = inventoryValuation(data.products, canSeeFinancials);
  const missingSellPriceCount = valuation.missingSellingPriceCount;
  const missingCostCount = valuation.missingCostCount ?? 0;
  const byLowStock = showLowStockOnly ? byCategory.filter((p) => lowStockIds.has(p.id)) : byCategory;
  const products = showZeroPriceOnly ? byLowStock.filter((p) => zeroPricedIds.has(p.id)) : byLowStock;
  const totalPages = Math.max(1, Math.ceil(products.length / STOCK_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * STOCK_PAGE_SIZE;
  const pageProducts = products.slice(pageStart, pageStart + STOCK_PAGE_SIZE);
  const reorderSuggestions = showLowStockOnly ? getReorderSuggestions(data) : [];
  const reorderByProductId = new Map(reorderSuggestions.map((r) => [r.product.id, r] as const));

  const newCount = data.products.filter((p) => p.condition === "new").length;
  const usedCount = data.products.filter((p) => p.condition === "used").length;
  const inactiveCount = data.products.filter((p) => !p.active).length;
  const outOfStockCount = data.products.filter((p) => p.active && p.stockQty <= 0).length;
  const inventoryValue = data.products.reduce((sum, p) => sum + p.stockQty * p.buyPrice, 0);
  const sellValue = data.products.reduce((sum, p) => sum + p.stockQty * p.sellPrice, 0);
  const categoryProducts = data.products.filter((product) => showInactive || product.active);
  const categoryCounts = [...new Set(categoryProducts.map(categoryKey))]
    .map((name) => ({
      name,
      count: categoryProducts.filter((p) => categoryKey(p) === name).length,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const stockInProduct = stockInId ? data.products.find((p) => p.id === stockInId) : null;
  const stockOutProduct = stockOutId ? data.products.find((p) => p.id === stockOutId) : null;
  const stockInQtyNumber = Number(stockInQty) || 0;
  const stockOutQtyNumber = Number(stockOutQty) || 0;
  const writeOffProduct = writeOffId ? data.products.find((p) => p.id === writeOffId) : null;
  const writeOffQtyNumber = Number(writeOffQty) || 0;
  const returnProduct = returnId ? data.products.find((p) => p.id === returnId) : null;
  const returnQtyNumber = Number(returnQty) || 0;
  const invalidQty=(product:Product|undefined|null,qty:number)=>hvac?!validMaterial(qty,String(product?.customFields.unit||"pcs")):qty<1;

  const openCreate = () => {
    createIdsRef.current = { productId: newId(), openingLogId: newId() };
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (product: Product) => {
    setEditing(product);
    setFormOpen(true);
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deletingProductId) return;
    setDeletingProductId(deleteTarget.id);
    const result = await deleteProductToCloud(deleteTarget.id);
    setDeletingProductId(null);
    if (!result.ok) {
      toast({ tone: "error", title: t("common.save_failed"), description: result.error });
      return;
    }
    if (editing?.id === deleteTarget.id) setFormOpen(false);
    if (stockInId === deleteTarget.id) setStockInId(null);
    if (stockOutId === deleteTarget.id) setStockOutId(null);
    toast({ tone: "success", title: t("common.delete"), description: deleteTarget.name });
    setDeleteTarget(null);
  };

  const openStockIn = (productId: string) => {
    setStockInId(productId);
    setStockInQty("1");
  };

  const handleStockIn = async () => {
    if (!stockInId || savingStockIn || (stockInQtyNumber <= 0 || (hvac&&invalidQty(stockInProduct,stockInQtyNumber)))) return;
    setSavingStockIn(true);
    const result = await stockInToCloud(stockInId, stockInQtyNumber, "Purchase / GRN");
    setSavingStockIn(false);
    if (!result.ok) {
      toast({ tone: "error", title: t("common.save_failed"), description: result.error });
      return;
    }
    setStockInId(null);
    toast({ tone: "success", title: t("stock.updated") });
  };

  const openStockOut = (productId: string) => {
    setStockOutId(productId);
    setStockOutQty("1");
    setStockOutNote("");
  };

  const handleStockOut = async () => {
    if (!stockOutId || !stockOutProduct || savingStockOut || invalidQty(stockOutProduct,stockOutQtyNumber)) return;
    if (stockOutQtyNumber > stockOutProduct.stockQty) {
      toast({ tone: "error", title: t("stock.out_qty_exceeds") });
      return;
    }
    setSavingStockOut(true);
    const note = stockOutNote.trim() || t("stock.stock_out");
    const result = await stockOutToCloud(stockOutId, stockOutQtyNumber, note);
    setSavingStockOut(false);
    if (!result.ok) {
      toast({ tone: "error", title: t("common.save_failed"), description: result.error });
      return;
    }
    setStockOutId(null);
    toast({ tone: "success", title: t("stock.updated") });
  };

  const openWriteOff = (productId: string) => {
    setWriteOffId(productId);
    setWriteOffQty("1");
    setWriteOffNote("");
  };

  const handleWriteOff = async () => {
    if (!writeOffId || !writeOffProduct || savingWriteOff || invalidQty(writeOffProduct,writeOffQtyNumber)) return;
    if (writeOffQtyNumber > writeOffProduct.stockQty) {
      toast({ tone: "error", title: t("stock.out_qty_exceeds") });
      return;
    }
    setSavingWriteOff(true);
    const result = await writeOffStockToCloud(writeOffId, writeOffQtyNumber, writeOffNote.trim() || undefined);
    setSavingWriteOff(false);
    if (!result.ok) {
      toast({ tone: "error", title: t("common.save_failed"), description: result.error });
      return;
    }
    setWriteOffId(null);
    toast({ tone: "success", title: t("stock.updated") });
  };

  const openReturn = (productId: string) => {
    setReturnId(productId);
    setReturnQty("1");
    setReturnSupplierId("");
    setReturnNote("");
  };

  const handleReturn = async () => {
    if (!returnId || !returnProduct || !returnSupplierId || savingReturn || invalidQty(returnProduct,returnQtyNumber)) return;
    if (returnQtyNumber > returnProduct.stockQty) {
      toast({ tone: "error", title: t("stock.out_qty_exceeds") });
      return;
    }
    setSavingReturn(true);
    const result = await returnStockToSupplierToCloud(returnId, returnQtyNumber, returnSupplierId, returnNote.trim() || undefined);
    setSavingReturn(false);
    if (!result.ok) {
      toast({ tone: "error", title: t("common.save_failed"), description: result.error });
      return;
    }
    setReturnId(null);
    toast({ tone: "success", title: t("stock.updated") });
  };

  const canExport = can("export");
  const stockExportLabels = {
    name: t("common.name"),
    sku: t("stock.sku"),
    category: t("stock.category"),
    condition: t("stock.condition"),
    qty: t("common.items"),
    sellPrice: t("stock.sell_price"),
    buyPrice: t("stock.buy_price"),
    reorderLevel: t("stock.reorder_level"),
  };

  const columns: DataTableColumn<Product>[] = [
    {
      key: "name",
      header: t("stock.item_name"),
      render: (p) => {
        const badge = formatProductFieldBadge(p);
        const barcode = typeof p.customFields.barcode === "string" ? p.customFields.barcode.trim() : "";
        const identifiers = [...new Set([p.sku?.trim(), barcode, badge?.trim()].filter(Boolean))];
        return (
          <div className="flex min-w-0 items-center gap-3">
            {org.sector === "grocery" && typeof p.customFields.imageUrl === "string" && p.customFields.imageUrl.trim() && (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white p-1">
                <GroceryProductArt
                  name={p.name}
                  sku={p.sku}
                  barcode={typeof p.customFields.barcode === "string" ? p.customFields.barcode : undefined}
                  category={p.category}
                  imageUrl={typeof p.customFields.imageUrl === "string" ? p.customFields.imageUrl : undefined}
                  className="h-full w-full"
                />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => openEdit(p)} className={`font-semibold hover:text-teal-700 hover:underline ${p.active ? "text-slate-900" : "text-slate-400"}`}>
                  {org.sector === "grocery" ? groceryProductLabel(p, locale) : p.name}
                </button>
                {conditionFilterRelevant && <ProductConditionBadge condition={p.condition} />}
                {!p.active && <StatusBadge tone="neutral">{t("stock.inactive_badge")}</StatusBadge>}
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {org.sector === "grocery"
                  ? [groceryCategoryLabel(p.category, locale), ...identifiers].join(" · ")
                  : [p.sku, p.category || "General", badge].filter(Boolean).join(" · ")}
              </p>
              {showLowStockOnly && (() => {
                const suggestion = reorderByProductId.get(p.id);
                if (!suggestion?.lastSupplierName) return null;
                return (
                  <p className="mt-0.5 text-xs text-amber-700">
                    {t("stock.last_bought_from")} {suggestion.lastSupplierName}
                    {suggestion.lastPurchaseDate ? ` · ${new Date(suggestion.lastPurchaseDate).toLocaleDateString("en-LK")}` : ""}
                  </p>
                );
              })()}
            </div>
          </div>
        );
      },
    },
    {
      key: "stock",
      header: t("stock.title"),
      align: "right",
      render: (p) => {
        const unit = org.sector === "grocery"
          ? groceryProductUnitDescription(p, locale)
          : String(p.customFields.unit ?? "pcs");
        const low = p.reorderLevel != null && p.stockQty <= p.reorderLevel;
        return (
          <div className="text-right">
            <p className={low ? "font-semibold text-amber-700" : "font-semibold text-slate-900"}>
              <span className="tabular-nums">{p.stockQty}</span>
              <span className="block text-xs font-normal text-slate-500">{unit}</span>
            </p>
            {low && <StatusBadge tone="warning">{t("common.low")}</StatusBadge>}
          </div>
        );
      },
    },
    ...(canSeeFinancials
      ? [
          {
            key: "buy",
            header: t("stock.buy_price"),
            align: "right" as const,
            hideOnMobile: !hvac,
            render: (p: Product) => (
              <div className="text-right">
                <span>{formatLkr(p.buyPrice)}</span>
                {p.buyPrice <= 0 && (
                  <div className="mt-0.5">
                    <StatusBadge tone="warning">{hvac?w("Missing cost","පිරිවැය නැත","செலவு இல்லை"):t("stock.zero_price_badge")}</StatusBadge>
                  </div>
                )}
              </div>
            ),
          },
        ]
      : []),
    {
      key: "sell",
      header: t("stock.sell_price"),
      align: "right",
      render: (p) => (
        <div className="text-right">
          <span className="tabular-nums font-semibold text-teal-700">{formatLkr(p.sellPrice)}</span>
          {p.sellPrice <= 0 && (
            <div className="mt-0.5">
              <StatusBadge tone="danger">{t("stock.zero_price_badge")}</StatusBadge>
            </div>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: t("common.actions"),
      align: "right",
      render: (p) => (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <button disabled={!canWrite} type="button" onClick={() => openStockIn(p.id)} className="whitespace-nowrap rounded-lg bg-slate-100 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200">
            {t("stock.stock_in")}
          </button>
          <button
            type="button"
            onClick={() => openStockOut(p.id)}
            disabled={!canWrite||p.stockQty<=0}
            className="whitespace-nowrap rounded-lg bg-amber-50 px-2.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {t("stock.stock_out")}
          </button>
          <ActionMenu
            items={[
              ...(hvac?[{label:movementLabel,onSelect:()=>setMovement(p)}]:[]),
              { label: t("common.edit"), onSelect: () => openEdit(p) },
              ...(data.suppliers.length > 0
                ? [{ label: t("stock.return_to_supplier"), onSelect: () => openReturn(p.id), disabled: p.stockQty <= 0 }]
                : []),
              { label: t("stock.write_off"), onSelect: () => openWriteOff(p.id), disabled: p.stockQty <= 0 },
              { label: t("common.delete"), tone: "danger" as const, onSelect: () => setDeleteTarget(p) },
            ]}
          />
        </div>
      ),
    },
  ];

  return (
    <AppShell>
      <ProMain>
        <div className={hvac?"hv-stock":""}>
        <StockCommandHeader
          sector={org.sector}
          shopName={data.business.name || org.name || "LakBiz"}
          itemCount={hvac?data.products.filter(p=>p.active).length:org.sector === "grocery" ? categoryProducts.length : data.products.length}
          activeCount={data.products.filter((p) => p.active).length}
          totalCount={data.products.length}
          readyCount={org.sector === "grocery" || hvac ? valuation.readyCount : data.products.filter((product) => product.active && product.stockQty > 0).length}
          lowStockCount={lowStock.length}
          outOfStockCount={outOfStockCount}
          costValue={org.sector === "grocery" || hvac ? valuation.costValue ?? 0 : inventoryValue}
          costIncomplete={Boolean(valuation.missingCostWithStockCount)}
          sellValue={org.sector === "grocery" || hvac ? valuation.retailValue : sellValue}
          canSeeFinancials={canSeeFinancials}
          filteredCount={products.length}
          categories={categoryCounts}
          selectedCategory={categoryFilter}
          onCategoryChange={setCategoryFilter}
          actions={
            <>
              {canExport && (
                <ExportActions
                  compact
                  disabled={products.length === 0}
                  onExportCsv={() =>
                    exportStockCsv(data.business, products, {
                      includeBuyPrice: canSeeFinancials,
                      labels: stockExportLabels,
                      conditionLabel: (c) => t(c === "used" ? "stock.condition_used" : "stock.condition_new"),
                    })
                  }
                />
              )}
              {org.sector === "grocery" && canWrite && (
                <button type="button" onClick={() => setCategoryReviewOpen(true)}
                  className="inline-flex h-11 items-center rounded-xl border border-teal-200 bg-white px-4 text-sm font-semibold text-teal-800 shadow-sm hover:bg-teal-50">
                  {locale === "si" ? "කාණ්ඩ සමාලෝචනය" : locale === "ta" ? "வகை மதிப்பாய்வு" : "Review categories"}
                </button>
              )}
              {canWrite && (
                <button type="button" onClick={() => setIntegrityReviewOpen(true)}
                  className="inline-flex h-11 items-center rounded-xl border border-teal-200 bg-white px-4 text-sm font-semibold text-teal-800 shadow-sm hover:bg-teal-50">
                  {locale === "si" ? "නාමාවලි දත්ත පරීක්ෂාව" : locale === "ta" ? "பட்டியல் தரவு ஆய்வு" : "Review catalogue"}
                </button>
              )}
              <button
                type="button"
                disabled={!canWrite}
                title={!canWrite ? disabledHint ?? undefined : undefined}
                onClick={() => setGrnOpen(true)}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 text-sm font-semibold text-indigo-800 shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {locale === "si" ? "තොග භාරගැනීම (GRN)" : locale === "ta" ? "சரக்கு பெறுதல் (GRN)" : "Receive delivery (GRN)"}
                {grnDraftCount > 0 && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-extrabold text-amber-900">
                    {grnDraftCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                disabled={!canWrite}
                title={!canWrite ? disabledHint ?? undefined : undefined}
                onClick={() => setScanStockOpen(true)}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-teal-200 bg-white px-4 text-sm font-semibold text-teal-800 shadow-sm transition hover:border-teal-300 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
                  <path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2" strokeLinecap="round" />
                  <path d="M7 9v6M10 9v6M13 9v6M17 9v6" strokeLinecap="round" />
                </svg>
                {locale === "si" ? "ස්කෑන් තොග" : locale === "ta" ? "ஸ்கேன் சரக்கு" : "Scan stock"}
              </button>
              <button
                type="button"
                disabled={!canWrite}
                title={!canWrite ? disabledHint ?? undefined : undefined}
                onClick={openCreate}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-500 px-4 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(20,184,166,0.2)] transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PlusIcon className="h-4 w-4" />
                {t("stock.add_item")}
              </button>
            </>
          }
        /></div>
        {hvac&&movement&&<Drawer open onClose={()=>setMovement(null)} title={movement.name} description={movementLabel}>
          {canSeeFinancials&&<><a className="hv-link" href="/lakbiz/suppliers">{t("nav.suppliers")} →</a>
            {data.purchases.filter(x=>x.lines.some(line=>line.productId===movement.id)).map(x=><div className="hv-pair" key={x.id}>{x.supplierName} · {x.grnNo}<b>{x.date.slice(0,10)}</b></div>)}</>}
          {data.stockLogs.filter(x=>x.productId===movement.id).map(x=><div key={x.id} className="hv-pair"><div>{x.date.slice(0,10)} · {x.type.replaceAll("_"," ")}<p>{data.acJobs.find(j=>j.id===x.relatedJobId)?.jobNo}</p></div><b>{x.qty} {String(movement.customFields.unit||"pcs")}</b></div>)}
          {!data.stockLogs.some(x=>x.productId===movement.id)&&<p className="hv-empty">{movementLabel} · 0</p>}
        </Drawer>}
        {hvac&&canSeeFinancials&&missingCostCount>0&&<button className="hv-link mb-3" onClick={()=>{setShowLowStockOnly(false);setCategoryFilter("all");setSearch("");setShowZeroPriceOnly(true);}}>{w("Review missing costs","පිරිවැය බලන්න","விடுபட்ட செலவுகள்")} · {missingCostCount} →</button>}
        <WriteDisabledHint className="mb-4" />
        {canWrite && <CatalogueIntegrityReview open={integrityReviewOpen}
          onClose={() => setIntegrityReviewOpen(false)} products={data.products} onEdit={openEdit} />}
        {org.sector === "grocery" && canWrite && (
          <GroceryCategoryReview open={categoryReviewOpen} onClose={() => setCategoryReviewOpen(false)}
            organizationId={org.id ?? null} products={data.products} onReview={reviewGroceryCategoryToCloud} />
        )}

        <FilterBar>
          <SearchInput value={search} onChange={setSearch} placeholder={t("stock.search_placeholder")} className="min-w-[220px] flex-1" />
          {conditionFilterRelevant && (
            <div className="flex gap-1.5">
              {(
                [
                  { id: "all" as const, label: t("stock.filter_all"), count: data.products.length },
                  { id: "new" as const, label: t("stock.condition_new"), count: newCount },
                  { id: "used" as const, label: t("stock.condition_used"), count: usedCount },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setConditionFilter(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    conditionFilter === tab.id ? "bg-teal-600 text-white" : "border border-slate-200 bg-white text-slate-600 hover:border-teal-200"
                  }`}
                >
                  {tab.label} <span className="opacity-70">({tab.count})</span>
                </button>
              ))}
            </div>
          )}
          {lowStock.length > 0 && (
            <button
              type="button"
              onClick={() => setShowLowStockOnly((v) => !v)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                showLowStockOnly ? "bg-amber-600 text-white" : "border border-amber-200 bg-amber-50 text-amber-800 hover:border-amber-300"
              }`}
            >
              {t("stock.low_stock_filter")} <span className="opacity-70">({lowStock.length})</span>
            </button>
          )}
          {inactiveCount > 0 && (
            <button
              type="button"
              onClick={() => setShowInactive((v) => !v)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                showInactive ? "bg-slate-700 text-white" : "border border-slate-200 bg-white text-slate-600 hover:border-teal-200"
              }`}
            >
              {t("stock.filter_inactive")} <span className="opacity-70">({inactiveCount})</span>
            </button>
          )}
          {zeroPriced.length > 0 && (
            <button
              type="button"
              onClick={() => setShowZeroPriceOnly((v) => !v)}
              aria-pressed={showZeroPriceOnly}
              title={locale === "en" ? `${missingSellPriceCount} missing selling price${canSeeFinancials ? `; ${missingCostCount} missing cost price` : ""}. Missing cost alone does not prevent checkout.` : undefined}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                showZeroPriceOnly ? "bg-rose-600 text-white" : "border border-rose-200 bg-rose-50 text-rose-800 hover:border-rose-300"
              }`}
            >
              {t("stock.zero_price_filter")} <span className="opacity-70">({zeroPriced.length})</span>
            </button>
          )}
        </FilterBar>
        {org.sector === "grocery" && (zeroPriced.length > 0 || valuation.negativeStockCount > 0 || valuation.inactiveWithStockCount > 0) && (
          <p className="mb-3 text-xs leading-5 text-slate-600">
            {locale === "si"
              ? `මිල සමාලෝචනය · විකුණුම් මිල නැති: ${missingSellPriceCount}${canSeeFinancials ? ` · පිරිවැය නැති: ${missingCostCount}` : ""} · ඍණ තොග: ${valuation.negativeStockCount} · තොග ඇති අක්‍රිය භාණ්ඩ: ${valuation.inactiveWithStockCount}. වටිනාකමට ඇතුළත් වන්නේ සක්‍රීය ධන තොග පමණි.`
              : locale === "ta"
                ? `விலை ஆய்வு · விற்பனை விலை இல்லை: ${missingSellPriceCount}${canSeeFinancials ? ` · கொள்முதல் விலை இல்லை: ${missingCostCount}` : ""} · எதிர்மறை சரக்கு: ${valuation.negativeStockCount} · சரக்குள்ள செயலற்ற பொருட்கள்: ${valuation.inactiveWithStockCount}. மதிப்பில் செயலில் உள்ள நேர்மறை சரக்கு மட்டும் சேர்க்கப்படும்.`
                : `Pricing review · Missing selling price: ${missingSellPriceCount}${canSeeFinancials ? ` · Missing cost: ${missingCostCount}` : ""} · Negative stock: ${valuation.negativeStockCount} · Inactive with stock: ${valuation.inactiveWithStockCount}. Values include active positive stock only. Missing costs do not prevent checkout.`}
            {canSeeFinancials && Boolean(valuation.missingCostWithStockCount) && (
              <> {locale === "si" ? "පිරිවැය වටිනාකම අසම්පූර්ණයි." : locale === "ta" ? "செலவு மதிப்பு முழுமையற்றது." : "Cost value is incomplete."}</>
            )}
          </p>
        )}

        {data.products.length === 0 ? (
          <EmptyState
            icon={<StockIcon className="h-6 w-6" />}
            title={t("stock.no_stock")}
            description={t("stock.no_stock_hint")}
            action={<button type="button" onClick={openCreate} className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700">{t("stock.add_item")}</button>}
          />
        ) : (
          <>
            {(!hvac||totalPages>1)&&<div className="mb-3">
              <Pagination
                page={currentPage}
                totalPages={totalPages}
                start={pageStart + 1}
                end={Math.min(pageStart + STOCK_PAGE_SIZE, products.length)}
                total={products.length}
                pageSize={STOCK_PAGE_SIZE}
                onPageChange={setPage}
              />
            </div>}
            <DataTable columns={columns} rows={pageProducts} emptyState={<EmptyState title={t("sales.no_match")} description={t("stock.search_no_match_desc")} />} />
            {products.length > STOCK_PAGE_SIZE && (
              <div className="mt-3">
                <Pagination
                  page={currentPage}
                  totalPages={totalPages}
                  start={pageStart + 1}
                  end={Math.min(pageStart + STOCK_PAGE_SIZE, products.length)}
                  total={products.length}
                  pageSize={STOCK_PAGE_SIZE}
                  onPageChange={setPage}
                />
              </div>
            )}
          </>
        )}

        {/* Create / edit drawer — always opens immediately. */}
        <Drawer
          open={formOpen}
          onClose={() => setFormOpen(false)}
          size="lg"
          title={editing ? editing.name : t("stock.add_item")}
          description={editing ? t("stock.edit_inventory_eyebrow") : t("stock.create_inventory_eyebrow")}
        >
          {formOpen && (editing ? (
            <ProductForm
              initial={editing}
              products={data.products}
              lockedSectorId={org.isAuthenticated ? org.sector : undefined}
              defaultSectorId={org.sector}
              submitLabel={saving ? t("common.saving") : t("common.update")}
              onCancel={() => setFormOpen(false)}
              onSubmit={async (input) => {
                setSaving(true);
                const result = await saveProductToCloud(input, editing.id);
                setSaving(false);
                if (!result.ok) {
                  toast({ tone: "error", title: t("common.save_failed"), description: result.error });
                  return;
                }
                setFormOpen(false);
                toast({ tone: "success", title: t("stock.updated"), description: input.name });
              }}
            />
          ) : (
            <ProductForm
              products={data.products}
              lockedSectorId={org.isAuthenticated ? org.sector : undefined}
              defaultSectorId={org.sector}
              submitLabel={saving ? t("common.saving") : undefined}
              onCancel={() => setFormOpen(false)}
              onSubmit={async (input) => {
                const plan = getPlan(subscription.planId);
                const atCap = plan.maxProducts != null && data.products.length >= plan.maxProducts;
                if (atCap) {
                  toast({ tone: "error", title: t("stock.limit_reached") });
                  return;
                }
                setSaving(true);
                const result = await saveProductToCloud(input, undefined, createIdsRef.current);
                setSaving(false);
                if (!result.ok) {
                  toast({ tone: "error", title: t("common.save_failed"), description: result.error });
                  return;
                }
                setFormOpen(false);
                toast({ tone: "success", title: t("stock.added"), description: input.name });
              }}
            />
          ))}
        </Drawer>

        {/* Multi-item supplier receiving basket (GRN) */}
        <ReceivingBasketSheet
          open={grnOpen}
          onClose={() => setGrnOpen(false)}
          organizationId={org.id}
          products={data.products}
          sector={org.sector}
          canSeeFinancials={canSeeFinancials}
          onDraftCountChange={setGrnDraftCount}
          onSaveProduct={(input, existingId) => saveProductToCloud(input, existingId)}
          onStockIn={(productId, qty, note) => stockInToCloud(productId, qty, note)}
          onSuccessToast={(title, description) => toast({ tone: "success", title, description })}
          onErrorToast={(title, description) => toast({ tone: "error", title, description })}
        />

        {/* Scan-to-Stock quick receive / new product draft */}
        <ScanStockSheet
          open={scanStockOpen}
          onClose={() => {
            setScanStockOpen(false);
            setHardwareScanCode(null);
          }}
          organizationId={org.id}
          initialCode={hardwareScanCode}
          products={data.products}
          sector={org.sector}
          canSeeFinancials={canSeeFinancials}
          atProductCap={(() => {
            const plan = getPlan(subscription.planId);
            return plan.maxProducts != null && data.products.length >= plan.maxProducts;
          })()}
          onSaveProduct={(input, existingId) => saveProductToCloud(input, existingId)}
          onStockIn={(productId, qty, note) => stockInToCloud(productId, qty, note)}
          onSuccessToast={(title, description) => toast({ tone: "success", title, description })}
          onErrorToast={(title, description) => toast({ tone: "error", title, description })}
        />

        {/* Stock in */}
        <Dialog
          open={!!stockInId && !!stockInProduct}
          onClose={() => setStockInId(null)}
          title={t("stock.stock_in")}
          description={stockInProduct?.name}
          footer={
            <>
              <button type="button" onClick={() => setStockInId(null)} className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                {t("common.cancel")}
              </button>
              <button
                type="button"
                disabled={savingStockIn || (stockInQtyNumber <= 0 || (hvac&&invalidQty(stockInProduct,stockInQtyNumber)))}
                onClick={() => void handleStockIn()}
                className="rounded-lg bg-teal-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {savingStockIn ? t("common.saving") : t("stock.add_stock_btn")}
              </button>
            </>
          }
        >
          {stockInProduct && (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium uppercase text-slate-500">{t("stock.current_qty")}</p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {stockInProduct.stockQty} {String(stockInProduct.customFields.unit ?? "pcs")}
                </p>
              </div>
              <FormField label={t("stock.stock_in")} required>
                <TextInput type="number" step={hvac?0.001:1} min={hvac?0.001:1} value={stockInQty} onChange={(e) => setStockInQty(e.target.value)} autoFocus />
              </FormField>
            </div>
          )}
        </Dialog>

        {/* Stock out */}
        <Dialog
          open={!!stockOutId && !!stockOutProduct}
          onClose={() => setStockOutId(null)}
          title={t("stock.stock_out")}
          description={stockOutProduct?.name}
          footer={
            <>
              <button type="button" onClick={() => setStockOutId(null)} className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                {t("common.cancel")}
              </button>
              <button
                type="button"
                disabled={savingStockOut || !stockOutProduct || invalidQty(stockOutProduct,stockOutQtyNumber) || stockOutProduct.stockQty <= 0}
                onClick={() => void handleStockOut()}
                className="rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {savingStockOut ? t("common.saving") : t("stock.remove_stock_btn")}
              </button>
            </>
          }
        >
          {stockOutProduct && (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium uppercase text-slate-500">{t("stock.current_qty")}</p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {stockOutProduct.stockQty} {String(stockOutProduct.customFields.unit ?? "pcs")}
                </p>
              </div>
              <FormField label={t("stock.stock_out")} required>
                <TextInput type="number" step={hvac?0.001:1} min={hvac?0.001:1} max={stockOutProduct.stockQty} value={stockOutQty} onChange={(e) => setStockOutQty(e.target.value)} autoFocus />
              </FormField>
              <FormField label={t("stock.out_note")}>
                <TextInput value={stockOutNote} onChange={(e) => setStockOutNote(e.target.value)} placeholder={t("stock.out_note_ph")} />
              </FormField>
            </div>
          )}
        </Dialog>

        {/* Write off (HVAC platform Phase 3) */}
        <Dialog
          open={!!writeOffId && !!writeOffProduct}
          onClose={() => setWriteOffId(null)}
          title={t("stock.write_off")}
          description={writeOffProduct?.name}
          footer={
            <>
              <button type="button" onClick={() => setWriteOffId(null)} className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                {t("common.cancel")}
              </button>
              <button
                type="button"
                disabled={savingWriteOff || !writeOffProduct || invalidQty(writeOffProduct,writeOffQtyNumber) || writeOffProduct.stockQty <= 0}
                onClick={() => void handleWriteOff()}
                className="rounded-lg bg-rose-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {savingWriteOff ? t("common.saving") : t("stock.write_off")}
              </button>
            </>
          }
        >
          {writeOffProduct && (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium uppercase text-slate-500">{t("stock.current_qty")}</p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {writeOffProduct.stockQty} {String(writeOffProduct.customFields.unit ?? "pcs")}
                </p>
              </div>
              <FormField label={t("stock.write_off")} required>
                <TextInput type="number" step={hvac?0.001:1} min={hvac?0.001:1} max={writeOffProduct.stockQty} value={writeOffQty} onChange={(e) => setWriteOffQty(e.target.value)} autoFocus />
              </FormField>
              <FormField label={t("stock.out_note")}>
                <TextInput value={writeOffNote} onChange={(e) => setWriteOffNote(e.target.value)} placeholder={t("stock.write_off_note_ph")} />
              </FormField>
            </div>
          )}
        </Dialog>

        {/* Return to supplier (HVAC platform Phase 3) */}
        <Dialog
          open={!!returnId && !!returnProduct}
          onClose={() => setReturnId(null)}
          title={t("stock.return_to_supplier")}
          description={returnProduct?.name}
          footer={
            <>
              <button type="button" onClick={() => setReturnId(null)} className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                {t("common.cancel")}
              </button>
              <button
                type="button"
                disabled={savingReturn || !returnProduct || !returnSupplierId || invalidQty(returnProduct,returnQtyNumber) || returnProduct.stockQty <= 0}
                onClick={() => void handleReturn()}
                className="rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {savingReturn ? t("common.saving") : t("stock.return_to_supplier")}
              </button>
            </>
          }
        >
          {returnProduct && (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium uppercase text-slate-500">{t("stock.current_qty")}</p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {returnProduct.stockQty} {String(returnProduct.customFields.unit ?? "pcs")}
                </p>
              </div>
              <FormField label={t("sup.title")} required>
                <select
                  value={returnSupplierId}
                  onChange={(e) => setReturnSupplierId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">{t("common.select")}</option>
                  {data.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </FormField>
              <FormField label={t("stock.return_to_supplier")} required>
                <TextInput type="number" step={hvac?0.001:1} min={hvac?0.001:1} max={returnProduct.stockQty} value={returnQty} onChange={(e) => setReturnQty(e.target.value)} />
              </FormField>
              <FormField label={t("stock.out_note")}>
                <TextInput value={returnNote} onChange={(e) => setReturnNote(e.target.value)} placeholder={t("stock.out_note_ph")} />
              </FormField>
            </div>
          )}
        </Dialog>

        <ConfirmDialog
          open={!!deleteTarget}
          title={t("common.confirm_delete")}
          description={deleteTarget?.name}
          tone="danger"
          confirmLabel={t("common.delete")}
          cancelLabel={t("common.cancel")}
          loading={!!deletingProductId}
          onConfirm={() => void confirmDelete()}
          onClose={() => setDeleteTarget(null)}
        />
      </ProMain>
    </AppShell>
  );
}
