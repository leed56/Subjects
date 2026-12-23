"use client";

import { AdvancedSaleSelector, type AdvancedSaleLineState } from "@/components/sales/advanced-sale-selector";
import { BillsIcon } from "@/components/ui/icons";
import { formatLkrFixed } from "@/lib/format";
import {
  groceryProductLabel,
  groceryProductQuantityLabel,
  groceryUnitLabel,
  type GroceryUiKey,
} from "@/lib/grocery-localization";
import type { Locale } from "@/lib/i18n/translations";
import {
  allowsFractionalQuantity,
  distinctPackageDescription,
  isWeightBasedProduct,
  productSellingUnit,
} from "@/lib/product-units";
import type { Product } from "@/lib/types";

export interface CartLineItem {
  product: Product;
  qty: number;
  unitPrice: number;
}

export interface PosCartPanelProps {
  locale: Locale;
  t: (key: string) => string;
  grocery: (key: GroceryUiKey) => string;
  groceryPos: boolean;
  advancedRetail: boolean;
  testMode: boolean;
  canWrite: boolean;
  canOverridePosPrice: boolean;
  lines: CartLineItem[];
  cartCount: number;
  activeCartProductId: string | null;
  nameOverrides: Record<string, string>;
  priceOverrides: Record<string, number>;
  qtyDrafts: Record<string, string>;
  priceDrafts: Record<string, string>;
  syncingCatalogueId: string | null;
  inventoryStates: Record<string, AdvancedSaleLineState>;
  onSelectLine: (productId: string) => void;
  onSetQty: (productId: string, qty: number, max: number) => void;
  onSetNameOverride: (productId: string, name: string) => void;
  onSetPriceOverride: (productId: string, price: number) => void;
  onSetQtyDraft: (productId: string, value: string | undefined) => void;
  onSetPriceDraft: (productId: string, value: string | undefined) => void;
  onOpenWeightDialog: (product: Product) => void;
  onSaveLineToStock: (product: Product, nextName: string, nextPrice: number) => void;
  onInventoryStateChange: (productId: string, state: AdvancedSaleLineState) => void;
}

export function PosCartPanel(props: PosCartPanelProps) {
  const {
    locale,
    t,
    grocery,
    groceryPos,
    advancedRetail,
    testMode,
    canWrite,
    canOverridePosPrice,
    lines,
    cartCount,
    activeCartProductId,
    nameOverrides,
    priceOverrides,
    qtyDrafts,
    priceDrafts,
    syncingCatalogueId,
    inventoryStates,
    onSelectLine,
    onSetQty,
    onSetNameOverride,
    onSetPriceOverride,
    onSetQtyDraft,
    onSetPriceDraft,
    onOpenWeightDialog,
    onSaveLineToStock,
    onInventoryStateChange,
  } = props;

  const si = locale === "si";
  const ta = locale === "ta";

  // Quantities across unlike selling units must never be added together.
  const uniformUnit = lines.length > 0 && lines.every(line => productSellingUnit(line.product) === productSellingUnit(lines[0].product))
    ? productSellingUnit(lines[0].product)
    : null;
  const quantitySuffix = cartCount > 0 && cartCount !== lines.length
    ? !groceryPos ? ` · ${Math.round(cartCount * 1000) / 1000}`
      : uniformUnit ? ` · ${Math.round(cartCount * 1000) / 1000} ${groceryUnitLabel(uniformUnit, locale)}` : ""
    : "";

  return (
    <section
      aria-label={groceryPos ? grocery("cart") : t("sales.cart_title")}
      className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-extrabold text-slate-950">
            {groceryPos ? grocery("cart") : t("sales.cart_title")}
          </h2>
          <span className="rounded-full bg-teal-50 px-2 py-0.5 font-mono text-xs font-bold text-teal-800">
            {lines.length} {lines.length === 1 ? (si ? "අයිතමය" : ta ? "பொருள்" : "item") : (si ? "අයිතම" : ta ? "பொருட்கள்" : "items")}
            {quantitySuffix}
          </span>
        </div>
        {lines.length > 0 && (
          <span className="hidden text-[11px] font-medium text-slate-400 sm:inline">
            {si ? "↑↓ තෝරන්න · +/- ප්‍රමාණය · Del ඉවත්" : ta ? "↑↓ தேர்வு · +/- அளவு · Del நீக்கு" : "↑↓ Select · +/- Qty · Del Remove"}
          </span>
        )}
      </div>

      {/* Cart Body */}
      {lines.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
            <BillsIcon className="h-5 w-5" />
          </div>
          <p className="mt-3 text-sm font-bold text-slate-800">
            {groceryPos ? grocery("noItemsSelected") : t("sales.no_selected")}
          </p>
          <p className="mt-1 max-w-sm text-xs text-slate-500">
            {groceryPos
              ? si
                ? "බිල්පත ආරම්භ කිරීමට භාණ්ඩයක් සොයන්න, තීරු කේතයක් ස්කෑන් කරන්න හෝ කාණ්ඩයක් තෝරන්න."
                : ta
                  ? "பில்லிங் தொடங்க பொருளைத் தேடவும், பார்கோடு ஸ்கேன் செய்யவும் அல்லது வகையைத் தேர்வு செய்யவும்."
                  : "Search by product name, SKU, or scan a barcode above to start billing."
              : t("sales.choose_products_desc")}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {lines.map((line, lineIndex) => {
            const isLineActive = activeCartProductId === line.product.id;
            const isLatestLine = lineIndex === 0 && lines.length > 1;
            const weightEligible = isWeightBasedProduct(line.product);
            const fractionalAllowed = allowsFractionalQuantity(line.product);
            const unitLabel = productSellingUnit(line.product);
            const packageSize = distinctPackageDescription(line.product);
            const maxQty = testMode ? Number.MAX_SAFE_INTEGER : line.product.stockQty;
            const stepQty = weightEligible ? 0.25 : 1;
            const lineTotal = line.unitPrice * line.qty;
            const hasCatalogueDiff =
              (nameOverrides[line.product.id] !== undefined &&
                nameOverrides[line.product.id].trim() !== line.product.name) ||
              (priceOverrides[line.product.id] !== undefined &&
                priceOverrides[line.product.id] !== line.product.sellPrice);

            return (
              <div
                key={line.product.id}
                onClick={() => onSelectLine(line.product.id)}
                className={`px-3.5 py-2.5 transition ${
                  isLineActive ? "border-l-[3px] border-l-teal-600 bg-teal-50/35" : groceryPos ? "border-l-[3px] border-l-transparent hover:bg-slate-50/70" : "hover:bg-slate-50/70"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* Product Name + Unit + Package Size */}
                  <div className={`min-w-0 flex-1 ${groceryPos ? "basis-[160px]" : "basis-[200px]"}`}>
                    <div className="flex items-center gap-1.5">
                      {isLatestLine && (
                        <span className="shrink-0 rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-teal-800">
                          {si ? "නව" : ta ? "புதிய" : "Latest"}
                        </span>
                      )}
                      {canOverridePosPrice && groceryPos ? (
                        <input
                          type="text"
                          aria-label={si ? "භාණ්ඩයේ නම" : ta ? "பொருளின் பெயர்" : "Item name"}
                          value={nameOverrides[line.product.id] ?? line.product.name}
                          onChange={(event) => onSetNameOverride(line.product.id, event.target.value)}
                          className="w-full min-w-0 rounded border border-transparent bg-transparent px-1 py-0.5 text-sm font-bold text-slate-950 outline-none hover:border-slate-200 hover:bg-white focus:border-teal-500 focus:bg-white"
                        />
                      ) : (
                        <p title={groceryPos ? groceryProductLabel(line.product, locale) : line.product.name} className="truncate text-sm font-bold text-slate-950">
                          {groceryPos ? groceryProductLabel(line.product, locale) : line.product.name}
                        </p>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-1 text-xs text-slate-500">
                      <span className="font-semibold text-slate-600">
                        {groceryPos
                          ? groceryProductQuantityLabel(line.qty, line.product, locale)
                          : `${line.qty} ${unitLabel}`}
                      </span>
                      {!groceryPos && packageSize && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
                          {packageSize}
                        </span>
                      )}
                      {!testMode && (
                        <span className="text-[11px] text-slate-400">
                          ({Math.round(line.product.stockQty * 1000) / 1000} {unitLabel} avail)
                        </span>
                      )}
                      {/* Weight button ONLY for weight-based (kg/g) products */}
                      {groceryPos && weightEligible && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenWeightDialog(line.product);
                          }}
                          title="F3"
                          className="inline-flex min-h-7 shrink-0 items-center rounded-md border border-teal-200 bg-teal-50 px-2 text-[11px] font-bold text-teal-800 transition hover:bg-teal-100"
                        >
                          {si ? "ග්‍රෑම් / රු." : ta ? "கிராம் / ரூ." : "g / kg / Rs"}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Controls: matching quantity, unit price, total and remove columns. */}
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Quantity Stepper */}
                    <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-200 bg-white">
                      <button
                        type="button"
                        aria-label={`${grocery("decrease")} ${groceryProductLabel(line.product, locale)}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSetQtyDraft(line.product.id, undefined);
                          const nextVal = fractionalAllowed
                            ? Math.max(0, Math.round((line.qty - stepQty) * 1000) / 1000)
                            : Math.max(0, line.qty - 1);
                          onSetQty(line.product.id, nextVal, maxQty);
                        }}
                        className="flex h-8 w-8 items-center justify-center text-sm font-bold text-slate-600 transition hover:bg-slate-100"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min={0}
                        max={testMode ? undefined : maxQty}
                        step={fractionalAllowed ? "any" : 1}
                        aria-label={`${t("common.qty")} ${line.product.name}`}
                        value={qtyDrafts[line.product.id] ?? String(line.qty)}
                        onClick={(e) => e.stopPropagation()}
                        onFocus={(event) => event.currentTarget.select()}
                        onChange={(event) => {
                          const raw = event.target.value;
                          onSetQtyDraft(line.product.id, raw);
                          const parsed = Number(raw);
                          if (raw.trim() !== "" && Number.isFinite(parsed) && parsed > 0) {
                            onSetQty(line.product.id, parsed, maxQty);
                          }
                        }}
                        onBlur={() => onSetQtyDraft(line.product.id, undefined)}
                        className="h-8 w-14 border-x border-slate-200 bg-white px-1 text-center font-mono text-xs font-bold text-slate-900 outline-none [appearance:textfield] focus:bg-teal-50/40 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      />
                      <button
                        type="button"
                        aria-label={`${grocery("increase")} ${groceryProductLabel(line.product, locale)}`}
                        disabled={!testMode && line.qty >= maxQty}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSetQtyDraft(line.product.id, undefined);
                          const nextVal = fractionalAllowed
                            ? Math.round((line.qty + stepQty) * 1000) / 1000
                            : line.qty + 1;
                          onSetQty(line.product.id, nextVal, maxQty);
                        }}
                        className="flex h-8 w-8 items-center justify-center text-sm font-bold text-teal-700 transition hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>

                    {/* Unit Price */}
                    {canOverridePosPrice ? (
                      <label
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-500"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span>@</span>
                        <input
                          type="number"
                          aria-label={`${t("sales.unit_price")} ${line.product.name}`}
                          min={groceryPos ? 0.01 : 0}
                          step="0.01"
                          value={priceDrafts[line.product.id] ?? line.unitPrice.toFixed(2)}
                          onFocus={(event) => event.currentTarget.select()}
                          onChange={(event) => {
                            const raw = event.target.value;
                            onSetPriceDraft(line.product.id, raw);
                            const parsed = Number(raw);
                            const minPrice = groceryPos ? 0.01 : 0;
                            if (raw.trim() !== "" && Number.isFinite(parsed) && parsed >= minPrice) {
                              onSetPriceOverride(line.product.id, parsed);
                            }
                          }}
                          onBlur={() => onSetPriceDraft(line.product.id, undefined)}
                          className="h-8 w-22 rounded-lg border border-slate-200 bg-white px-2 text-right font-mono text-xs font-bold text-slate-800 outline-none [appearance:textfield] focus:border-teal-500 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        />
                      </label>
                    ) : (
                      <span className="font-mono text-xs font-medium text-slate-500">
                        @ {formatLkrFixed(line.unitPrice)}
                      </span>
                    )}

                    {/* Save to Stock button when owner edits name/price */}
                    {canOverridePosPrice && groceryPos && canWrite && hasCatalogueDiff && (
                      <button
                        type="button"
                        disabled={syncingCatalogueId === line.product.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSaveLineToStock(
                            line.product,
                            nameOverrides[line.product.id] ?? line.product.name,
                            priceOverrides[line.product.id] ?? line.product.sellPrice,
                          );
                        }}
                        className="h-8 rounded-lg bg-teal-600 px-2.5 text-[11px] font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                      >
                        {syncingCatalogueId === line.product.id
                          ? t("common.saving")
                          : si ? "තොගයට" : ta ? "சரக்கில்" : "Save"}
                      </button>
                    )}

                    {/* Line Total */}
                    <p className="min-w-[84px] text-right font-mono text-sm font-extrabold tabular-nums text-slate-950">
                      {formatLkrFixed(lineTotal)}
                    </p>

                    {/* Remove Button */}
                    <button
                      type="button"
                      title="Remove (Del / Ctrl+Backspace)"
                      aria-label={`${grocery("removeItem")} ${groceryProductLabel(line.product, locale)}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        onSetQty(line.product.id, 0, maxQty);
                      }}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-base font-bold text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    >
                      ×
                    </button>
                  </div>
                </div>

                {advancedRetail && (
                  <div className="mt-2">
                    <AdvancedSaleSelector
                      productId={line.product.id}
                      qty={line.qty}
                      value={inventoryStates[line.product.id]?.selection}
                      onChange={(next) => onInventoryStateChange(line.product.id, next)}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
