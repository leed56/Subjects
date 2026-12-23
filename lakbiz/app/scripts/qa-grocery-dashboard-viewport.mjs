// Local-only dashboard QA. All records are isolated demo fixtures; no real sales or network writes.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const base = new URL(process.env.LAKBIZ_LOCAL_URL || "http://127.0.0.1:3011/lakbiz");
assert.ok(["127.0.0.1", "localhost"].includes(base.hostname), "Use a local app only");
const screenshotDir = process.env.DASHBOARD_QA_SCREENSHOTS;
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const panels = ["sales", "categories", "inventory", "recent"];
try {
  for (const scenario of ["quiet", "busy", "empty"]) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 606 }, serviceWorkers: "block" });
    await context.route("**/*", route => {
      const req = route.request();
      const url = new URL(req.url());
      return url.origin === base.origin && ["GET", "HEAD"].includes(req.method()) && !url.pathname.includes("/api/")
        ? route.continue() : route.abort();
    });
    await context.addCookies([{ name: "lakbiz-demo-mode", value: "1", url: base.origin }]);
    await context.addInitScript((mode) => {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
      if (!localStorage.getItem("lakbiz-locale")) localStorage.setItem("lakbiz-locale", "en");
      if (localStorage.getItem("dashboard-viewport-seeded")) return;
      const categories = ["Meat & Poultry", "Spices & Seasoning", "Rice, Flour & Dry Goods", "Dairy & Eggs", "Household", "Beverages"];
      const products = mode === "empty" ? [] : Array.from({ length: 813 }, (_, i) => ({
        id: "dashboard-qa-" + i, name: "QA item " + i, sku: String(1000000000000 + i),
        category: categories[i % categories.length], sectorId: "grocery", condition: "new",
        buyPrice: mode === "quiet" && i === 0 ? 0 : 80, sellPrice: 100, stockQty: mode === "busy" && i === 0 ? 0 : 50,
        active: true, reorderLevel: 5, customFields: { unit: "piece" },
      }));
      const sales = mode === "empty" ? [] : Array.from({ length: mode === "quiet" ? 2 : 8 }, (_, i) => {
        const date = new Date(Date.now() - (mode === "quiet" ? 8 + 5 * i : i % 7) * 86400000).toISOString();
        const lines = products.slice(0, 6).map(p => ({ productId: p.id, productName: p.name, qty: i + 1, unitPrice: 100, buyPrice: 80 }));
        return { id: "dashboard-sale-" + i, billNo: "LB-QA-" + i, date, lines, total: 600 * (i + 1),
          profit: 120 * (i + 1), paymentMethod: "cash", creditAmount: 0, customerName: "QA customer " + i };
      });
      localStorage.setItem("lakbiz-app-data-v2-demo-grocery", JSON.stringify({ business: { name: "Ammar Farm Shop QA" }, products, sales }));
      localStorage.setItem("dashboard-viewport-seeded", "1");
    }, scenario);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(base.href.replace(/\/$/, "") + "/dashboard", { waitUntil: "domcontentloaded" });
    const dashboard = page.locator("#grocery-dashboard");
    await dashboard.waitFor({ timeout: 90_000 });
    const salePanel = page.locator("#grocery-dashboard-sales");
    const checkLayout = async ({ fit = true } = {}) => {
      const viewport = page.viewportSize();
      const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(pageWidth <= viewport.width + 2, `Unexpected horizontal overflow: ${pageWidth} > ${viewport.width}`);
      const newBill = await dashboard.getByRole("link", { name: "New bill", exact: true }).count();
      if (newBill) {
        const box = await dashboard.getByRole("link", { name: "New bill", exact: true }).boundingBox();
        assert.ok(box.y >= 0 && box.y + box.height <= viewport.height, "New bill must remain above fold");
      }
      for (const panel of panels) {
        const element = page.locator("#grocery-dashboard-" + panel);
        assert.ok(await element.isVisible(), `Missing ${panel}`);
        if (fit) {
          const b = await element.boundingBox();
          assert.ok(b.y >= 0 && b.y + b.height <= viewport.height + 2, `${scenario} ${panel} below fold: ${JSON.stringify(b)} at ${JSON.stringify(viewport)}`);
        }
      }
    };
    // Desktop dashboards should use the available canvas, not just fit above
    // the fold. The remaining bottom margin should match the main padding.
    const checkDesktopFill = async () => {
      const viewport = page.viewportSize();
      const inventory = await page.locator("#grocery-dashboard-inventory").boundingBox();
      const recent = await page.locator("#grocery-dashboard-recent").boundingBox();
      const bottom = Math.max(inventory.y + inventory.height, recent.y + recent.height);
      const gap = viewport.height - bottom;
      assert.ok(gap >= -2 && gap <= 26, `${scenario}: bottom margin ${gap}px at ${viewport.width}x${viewport.height}`);
      assert.ok(Math.abs(inventory.y + inventory.height - recent.y - recent.height) <= 2, "Bottom panels must align");
      const dimensions = await page.evaluate(() => ({ scrollHeight: document.documentElement.scrollHeight, innerHeight, overflowing: [...document.querySelectorAll("body *")].filter(el => { const b = el.getBoundingClientRect(); return b.bottom > innerHeight + 2 && b.height > 0 && getComputedStyle(el).position !== "fixed"; }).slice(0, 8).map(el => ({ tag: el.tagName, id: el.id, text: el.textContent?.slice(0, 80), bottom: el.getBoundingClientRect().bottom })) }));
      assert.ok(dimensions.scrollHeight <= dimensions.innerHeight + 2, "Desktop dashboard unexpectedly scrolls: " + JSON.stringify(dimensions));
      console.log(`PASS ${scenario} ${viewport.width}x${viewport.height}, bottom margin: ${gap.toFixed(1)}px`);
    };
    if (scenario === "quiet") {
      await salePanel.getByText("No invoice revenue in the selected period.").waitFor();
      await page.locator("#grocery-dashboard-inventory").getByText("Incomplete", { exact: true }).waitFor();
      assert.equal(await page.locator("#grocery-dashboard-recent a[href*='/bills/dashboard-sale-']").count(), 2);
      for (const viewport of [{ width: 1366, height: 606 }, { width: 1366, height: 696 }, { width: 1280, height: 720 }, { width: 1440, height: 900 }]) {
        await page.setViewportSize(viewport);
        await checkLayout();
        await checkDesktopFill();
        if (screenshotDir) await page.screenshot({ path: screenshotDir + `/quiet-${viewport.width}x${viewport.height}.png`, fullPage: true });
      }
      await salePanel.getByRole("combobox", { name: "Sales period" }).selectOption("30d");
      await salePanel.getByText("Rs. 1,800.00", { exact: true }).first().waitFor();
      assert.equal(await salePanel.getByText("No invoice revenue in the selected period.").count(), 0);
      console.log("PASS empty current period and accurate 30-day history");
    }
    if (scenario === "busy") {
      await salePanel.getByText("Rs. 21,600.00", { exact: true }).first().waitFor();
      for (const viewport of [{ width: 1366, height: 606 }, { width: 1366, height: 696 }, { width: 1280, height: 720 }, { width: 1440, height: 900 }]) {
        await page.setViewportSize(viewport);
        if (screenshotDir) await page.screenshot({ path: screenshotDir + `/busy-${viewport.width}x${viewport.height}.png`, fullPage: true });
        await checkLayout();
        await checkDesktopFill();
      }
      await page.setViewportSize({ width: 1366, height: 606 });
      const recent = page.locator("#grocery-dashboard-recent [role=region]");
      await recent.evaluate(el => { el.scrollTop = el.scrollHeight; });
      assert.ok(await recent.evaluate(el => el.scrollTop > 0), "Long recent list scrolls locally");
      await page.locator("#grocery-dashboard-inventory a[href*='low-stock']").waitFor();
      for (const locale of ["si", "ta"]) {
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.evaluate(value => localStorage.setItem("lakbiz-locale", value), locale);
        await page.reload({ waitUntil: "domcontentloaded" });
        await dashboard.waitFor();
        await page.waitForFunction(value => document.documentElement.lang === value, locale);
        await checkLayout();
        await checkDesktopFill();
        console.log(`PASS localized dashboard ${locale}`);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await checkLayout({ fit: false });
      await page.locator("#grocery-dashboard-recent").scrollIntoViewIfNeeded();
      assert.ok(await page.locator("#grocery-dashboard-recent").isVisible());
      if (screenshotDir) await page.screenshot({ path: screenshotDir + "/mobile.png", fullPage: true });
      console.log("PASS mobile dashboard");
    }
    if (scenario === "empty") {
      await dashboard.getByText("Open Stock", { exact: true }).waitFor();
      await checkLayout({ fit: false });
      console.log("PASS empty catalogue setup path");
    }
    assert.deepEqual(errors, [], `Page errors in ${scenario}`);
    await context.close();
  }
} finally {
  await browser.close();
}
