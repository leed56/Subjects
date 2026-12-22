import { describe, expect, it } from "vitest";
import {
  clampOfflineLicenseHours,
  computeOfflineLicenseExpiry,
  DEFAULT_OFFLINE_LICENSE_HOURS,
  MAX_OFFLINE_LICENSE_HOURS,
  MIN_OFFLINE_LICENSE_HOURS,
} from "./workspace-db";
import { matchPosBarcode } from "@/lib/pos-barcode-match";
import { emptyAppData, parseAppData, saveAppData } from "@/lib/store/storage";
import type { Sale } from "@/lib/store/types";
import type { Product } from "@/lib/types";

describe("offline workspace license & revocation", () => {
  const now = Date.parse("2026-12-22T06:00:00Z");

  it("clamps configured offline duration within safe bounds", () => {
    expect(clampOfflineLicenseHours(1)).toBe(MIN_OFFLINE_LICENSE_HOURS);
    expect(clampOfflineLicenseHours(24)).toBe(24);
    expect(clampOfflineLicenseHours(999)).toBe(MAX_OFFLINE_LICENSE_HOURS);
    expect(clampOfflineLicenseHours(Number.NaN)).toBe(DEFAULT_OFFLINE_LICENSE_HOURS);
  });

  it("bounds offline licence expiry by subscription currentPeriodEnd / trialEndsAt", () => {
    const subEnd = now + 6 * 60 * 60 * 1000; // 6 hours left
    const expiry = computeOfflineLicenseExpiry(
      { status: "active", trialEndsAt: null, currentPeriodEnd: new Date(subEnd).toISOString() },
      72,
      now,
    );
    expect(expiry).toBe(subEnd);

    const longSubEnd = now + 30 * 24 * 60 * 60 * 1000;
    const expiry24 = computeOfflineLicenseExpiry(
      { status: "active", trialEndsAt: null, currentPeriodEnd: new Date(longSubEnd).toISOString() },
      24,
      now,
    );
    expect(expiry24).toBe(now + 24 * 60 * 60 * 1000);
  });

  it("revokes offline licence when subscription is expired, read_only, past_due, or canceled", () => {
    const pastIso = new Date(now - 1000).toISOString();
    expect(computeOfflineLicenseExpiry({ status: "active", trialEndsAt: null, currentPeriodEnd: pastIso }, 24, now)).toBeNull();
    expect(computeOfflineLicenseExpiry({ status: "read_only", trialEndsAt: null, currentPeriodEnd: null }, 24, now)).toBeNull();
    expect(computeOfflineLicenseExpiry({ status: "past_due", trialEndsAt: null, currentPeriodEnd: null }, 24, now)).toBeNull();
    expect(computeOfflineLicenseExpiry({ status: "canceled", trialEndsAt: null, currentPeriodEnd: null }, 24, now)).toBeNull();
  });
});

describe("10,000-product catalogue performance & quota safety", () => {
  const products: Product[] = Array.from({ length: 10_000 }, (_, i) => ({
    id: `prod-${i + 1}`,
    name: i === 9876 ? "White Sugar 1kg" : `Grocery Item ${i + 1}`,
    sku: i === 9876 ? "479999999132" : `SKU-${String(i + 1).padStart(5, "0")}`,
    category: i % 5 === 0 ? "Meat & Poultry" : i % 3 === 0 ? "Spices & Seasoning" : "Rice, Flour & Dry Goods",
    sectorId: "grocery",
    condition: "new",
    buyPrice: 100 + (i % 500),
    sellPrice: 140 + (i % 500),
    stockQty: 25,
    reorderLevel: 5,
    unit: i % 4 === 0 ? "kg" : "pcs",
    active: true,
    customFields: { barcode: i === 9876 ? "479999999132" : `479${String(100000000 + i)}` },
  }));

  const sales: Sale[] = Array.from({ length: 1_000 }, (_, i) => ({
    id: `sale-${i + 1}`,
    billNo: `LB-20261222-${String(i + 1).padStart(4, "0")}`,
    date: new Date(Date.parse("2026-12-22T00:00:00Z") + i * 60_000).toISOString(),
    lines: [{ productId: "prod-1", productName: "Grocery Item 1", qty: 2, unitPrice: 140, buyPrice: 100 }],
    discount: 0,
    subtotal: 280,
    outputVat: 0,
    total: 280,
    profit: 80,
    paymentMethod: i % 4 === 0 ? "card" : "cash",
    creditAmount: 0,
  }));

  it("matches exact barcode and 3-digit suffix across 10,000 products quickly", () => {
    const t0 = performance.now();
    const exact = matchPosBarcode("479999999132", products);
    const exactMs = performance.now() - t0;

    const t1 = performance.now();
    const suffixMatches = products.filter(
      (p) => p.sku?.endsWith("132") || String(p.customFields?.barcode ?? "").endsWith("132"),
    );
    const suffixMs = performance.now() - t1;

    const t2 = performance.now();
    const hydrated = parseAppData({ ...emptyAppData(), products, sales });
    const hydrateMs = performance.now() - t2;

    console.log(
      `[BENCHMARK 10k products + 1k sales] exactBarcode=${exactMs.toFixed(2)}ms suffixScan=${suffixMs.toFixed(2)}ms hydrate=${hydrateMs.toFixed(2)}ms`,
    );

    expect(exact.status).toBe("matched");
    if (exact.status === "matched") expect(exact.product.id).toBe("prod-9877");
    expect(suffixMatches.some((p) => p.id === "prod-9877")).toBe(true);
    expect(hydrated.products).toHaveLength(10_000);
    expect(hydrated.sales).toHaveLength(1_000);
    expect(exactMs).toBeLessThan(100);
    expect(suffixMs).toBeLessThan(100);
  });

  it("never throws when localStorage hits QuotaExceededError on large datasets", () => {
    const originalWindow = globalThis.window;
    const originalStorage = globalThis.localStorage;
    try {
      // Simulate a browser whose localStorage throws QuotaExceededError
      (globalThis as unknown as { window: object }).window = {};
      (globalThis as unknown as { localStorage: Storage }).localStorage = {
        length: 0,
        clear: () => {},
        getItem: () => null,
        key: () => null,
        removeItem: () => {},
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
      };
      expect(() => saveAppData({ ...emptyAppData(), products, sales }, "org-bench")).not.toThrow();
    } finally {
      (globalThis as unknown as { window: typeof originalWindow }).window = originalWindow;
      (globalThis as unknown as { localStorage: typeof originalStorage }).localStorage = originalStorage;
    }
  });
});
