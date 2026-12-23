// Local-only regression: never log in to a real shop or submit a sale.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = new URL(process.env.LAKBIZ_LOCAL_URL || "http://127.0.0.1:3011/lakbiz");
assert.ok(["127.0.0.1", "localhost"].includes(base.hostname), "Use a local app only");
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    return url.origin === base.origin && !url.pathname.includes("/api/")
      && ["GET", "HEAD"].includes(request.method()) ? route.continue() : route.abort();
  });
  await context.addCookies([{ name: "lakbiz-demo-mode", value: "1", url: base.origin }]);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    if (!localStorage.getItem("lakbiz-locale")) localStorage.setItem("lakbiz-locale", "en");
    if (!localStorage.getItem("pos-viewport-fixture-seeded")) {
      const products = Array.from({ length: 16 }, (_, i) => ({
        id: "pos-viewport-" + i,
        name: "Viewport QA item " + String(i).padStart(2, "0"),
        sku: String(1000000000000 + i),
        category: "Household",
        sectorId: "grocery",
        condition: "new",
        buyPrice: 80,
        sellPrice: 100,
        stockQty: 50,
        active: true,
        customFields: { unit: "piece" },
      }));
      products.push({
        id: "qa-weight", name: "QA weighted sugar", sku: "9876543210123",
        sectorId: "grocery", category: "Rice, Flour & Dry Goods", stockQty: 20,
        buyPrice: 150, sellPrice: 200, active: true, condition: "new", customFields: { unit: "kg" },
      });
      const customers = Array.from({ length: 35 }, (_, i) => ({
        id: "pos-customer-" + i, name: "QA customer " + String(i).padStart(2, "0"),
        contactType: "individual", phone: "07000000" + String(i).padStart(2, "0"),
        creditBalance: i === 34 ? 500 : 0, creditLimit: 10000,
      }));
      localStorage.setItem("lakbiz-app-data-v2-demo-grocery", JSON.stringify({ products, customers }));
      localStorage.setItem("pos-viewport-fixture-seeded", "1");
    }
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base.href.replace(/\/$/, "") + "/sales", { waitUntil: "domcontentloaded" });
  const search = page.locator("#grocery-pos-search");
  await search.waitFor({ timeout: 90_000 });
  const footer = page.locator(".grocery-pos-payment-footer");
  const body = page.locator(".grocery-pos-payment-scroll");
  const left = page.locator(".grocery-pos-workspace-scroll");
  await footer.waitFor({ timeout: 90_000 });
  const assertVisible = async (selector) => {
    const box = await page.locator(selector).boundingBox();
    const { width, height } = page.viewportSize();
    assert.ok(box && box.x >= -1 && box.y >= -1 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1,
      `${selector} outside viewport: ${JSON.stringify(box)} in ${width}x${height}`);
  };
  const assertPaymentFieldsVisible = async () => {
    const bodyBox = await body.boundingBox();
    for (const selector of ["#pos-cash-received", 'input[aria-label="Discount"]']) {
      const box = await page.locator(selector).boundingBox();
      assert.ok(box && box.y >= bodyBox.y - 1 && box.y + box.height <= bodyBox.y + bodyBox.height + 1,
        `${selector} is clipped by the payment body: ${JSON.stringify({ box, bodyBox })}`);
    }
  };
  const assertDesktop = async () => {
    const { scrollHeight, scrollWidth, height, width } = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      scrollWidth: document.documentElement.scrollWidth,
      height: innerHeight,
      width: innerWidth,
    }));
    assert.ok(scrollHeight <= height + 2, `Document scrolls vertically: ${scrollHeight} > ${height}`);
    assert.ok(scrollWidth <= width + 2, `Document scrolls horizontally: ${scrollWidth} > ${width}`);
    await assertVisible("#grocery-pos-search");
    await assertVisible(".grocery-pos-payment-footer");
    await assertVisible('.grocery-pos-payment-panel [role="group"]');
    await assertVisible('.grocery-pos-payment-footer button[data-testid="pos-complete-sale"]');
  };

  assert.equal(await page.getByRole("button", { name: "Listening for USB scanner input" }).count(), 0);
  await page.getByLabel("More tools").click();
  await page.getByRole("button", { name: "Barcode scanner", exact: true }).click();
  await page.getByText(/USB scanners in keyboard mode/).waitFor();
  await page.getByRole("button", { name: "Close scanner help" }).click();
  // Hardware keyboard-wedge scan, without enabling a scanner button.
  await page.getByRole("button", { name: /All Products 17/ }).waitFor();
  await search.focus();
  // Dispatch a deterministic keyboard-wedge burst in the browser so the
  // scanner timing threshold isn't affected by remote Playwright scheduling.
  await search.evaluate(input => {
    for (const key of [..."1000000000000", "Enter"]) {
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }
  });
  await footer.getByText(/100\.00/).first().waitFor();
  assert.equal(await search.inputValue(), "");
  const cart = page.getByRole("region", { name: "Cart", exact: true });
  await cart.getByText("1 item", { exact: true }).waitFor();
  // Searching by name crosses category boundaries.
  await page.getByRole("button", { name: /Rice, Flour & Dry Goods/ }).first().click();
  for (let i = 1; i < 16; i++) {
    await search.fill("Viewport QA item " + String(i).padStart(2, "0"));
    const option = page.getByRole("option", { name: /Viewport QA item/ }).first();
    await option.waitFor();
    await search.press("Enter");
  }
  await footer.getByText(/1,600\.00/).first().waitFor();
  // Match the reported 1366x606 screen, including the demo trial banner.
  await page.setViewportSize({ width: 1366, height: 606 });
  await page.getByRole("button", { name: "Cash", exact: true }).click();
  await assertDesktop();
  await assertPaymentFieldsVisible();
  const customerDialog = page.locator("#grocery-pos-customer-dialog");
  const customerTrigger = page.locator('button[aria-controls="grocery-pos-customer-dialog"]');
  const initialBodySize = await body.evaluate(el => ({ height: el.clientHeight, content: el.scrollHeight }));
  await customerTrigger.click();
  await customerDialog.waitFor({ state: "visible" });
  assert.equal(await customerDialog.evaluate(el => el.matches(":modal")), true);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("type")), "search");
  assert.deepEqual(await body.evaluate(el => ({ height: el.clientHeight, content: el.scrollHeight })), initialBodySize,
    "Customer dialog must not expand/scroll the checkout body");
  await customerDialog.getByRole("textbox", { name: "Walk-in name (optional)" }).fill("QA walk-in");
  await customerDialog.getByRole("textbox", { name: "Phone number" }).fill("0700000099");
  assert.ok((await customerDialog.getByRole("link", { name: "Quote via WhatsApp" }).getAttribute("href")).includes("94700000099"));
  // Keyboard shortcuts must not submit a sale or alter cart quantities while editing.
  await customerDialog.getByRole("button", { name: "Done" }).focus();
  await page.keyboard.press("+");
  await page.keyboard.press("F9");
  await footer.getByText(/1,600\.00/).first().waitFor();
  assert.equal(await customerDialog.isVisible(), true);
  if (process.env.POS_QA_SCREENSHOTS) await page.screenshot({ path: process.env.POS_QA_SCREENSHOTS + "/customer-dialog.png" });
  await customerDialog.getByRole("button", { name: "Done" }).click();
  await customerDialog.waitFor({ state: "hidden" });
  await page.getByText("QA walk-in", { exact: true }).waitFor();
  await assertPaymentFieldsVisible();
  await customerTrigger.click();
  await customerDialog.getByRole("searchbox", { name: "Search customer" }).fill("0700000034");
  await customerDialog.getByRole("combobox", { name: "Customer" }).selectOption("pos-customer-34");
  await customerDialog.getByRole("button", { name: "Done" }).click();
  await customerDialog.waitFor({ state: "hidden" });
  await customerTrigger.click();
  assert.equal(await customerDialog.getByRole("combobox", { name: "Customer" }).inputValue(), "pos-customer-34", "Selected customer remains selected outside first 25 results");
  await page.keyboard.press("Escape");
  await customerDialog.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Credit", exact: true }).click();
  assert.ok(await footer.getByRole("button", { name: "Complete Credit Sale" }).isEnabled(), "Selected customer with available credit can checkout");
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  assert.ok(await footer.getByRole("button", { name: "Complete Credit Sale" }).isDisabled(), "Credit without customer is blocked");
  await customerTrigger.click();
  await customerDialog.getByRole("button", { name: "Done" }).click();
  await customerDialog.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Cash", exact: true }).click();
  await page.locator("#pos-cash-received").fill("2000");
  await footer.getByText(/400\.00/).waitFor();
  await assertPaymentFieldsVisible();
  await assertDesktop();
  if (process.env.POS_QA_SCREENSHOTS) {
    await page.waitForTimeout(250);
    await page.screenshot({ path: process.env.POS_QA_SCREENSHOTS + "/cash-compact.png" });
  }
  await page.locator("#pos-cash-received").fill("1500");
  await footer.getByRole("alert").filter({ hasText: /short by Rs\. 100\.00/ }).waitFor();
  assert.ok(await footer.getByRole("button", { name: "Complete Cash Sale" }).isDisabled());
  await assertDesktop();
  await page.locator("#pos-cash-received").fill("");
  console.log("PASS compact cash checkout, customer dialog, search, quote, credit and guarded keyboard shortcuts");
  await page.setViewportSize({ width: 1366, height: 696 });
  await search.fill("QA weighted sugar");
  await page.getByRole("option", { name: /QA weighted sugar/ }).waitFor();
  await search.press("Enter");
  await page.getByRole("button", { name: "750g", exact: true }).click();
  await page.getByRole("button", { name: /Add to Bill/ }).click();
  await cart.getByText("17 items", { exact: true }).waitFor();
  await footer.getByText("Rs. 1,750.00", { exact: true }).first().waitFor();
  const weighted = cart.getByRole("spinbutton", { name: /Qty QA weighted sugar/i });
  const packaged = cart.getByRole("spinbutton", { name: /Qty Viewport QA item 15/i });
  assert.equal(await weighted.inputValue(), "0.75");
  const weightBox = await weighted.boundingBox();
  const pieceBox = await packaged.boundingBox();
  assert.ok(Math.abs(weightBox.x - pieceBox.x) <= 2, "Weight and piece quantity controls must align");
  await cart.getByRole("button", { name: "g / kg / Rs", exact: true }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Split", exact: true }).click();
  await page.locator("#pos-split-method-2").selectOption("card");
  await page.locator("#pos-split-amount-1").fill("1000");
  assert.equal(await page.locator("#pos-split-amount-2").inputValue(), "750");
  await page.locator("#pos-split-amount-2").fill("700");
  const splitComplete = footer.getByRole("button", { name: "Complete Split Payment", exact: true });
  assert.ok(await splitComplete.isDisabled(), "Unallocated amount must block completion");
  await page.getByRole("button", { name: "Fill remaining · Payment 2", exact: true }).click();
  assert.equal(await page.locator("#pos-split-amount-2").inputValue(), "750");
  const cash = footer.locator("#pos-cash-received");
  assert.equal(await cash.count(), 1, "Cash tender belongs in the pinned split footer");
  await cash.fill("900");
  assert.ok(await splitComplete.isDisabled(), "Insufficient split cash must block completion");
  await cash.fill("1500");
  await footer.getByText("Rs. 500.00", { exact: true }).waitFor();
  assert.ok(await splitComplete.isEnabled());
  for (const height of [696, 606]) {
    await page.setViewportSize({ width: 1366, height });
    await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await assertDesktop();
    await assertVisible("#pos-cash-received");
    assert.ok(await splitComplete.isEnabled());
    if (process.env.POS_QA_SCREENSHOTS) {
      await body.evaluate(el => { el.scrollTop = 0; });
      await left.evaluate(el => { el.scrollTop = 0; });
      await page.screenshot({ path: process.env.POS_QA_SCREENSHOTS + "/mixed-split-" + height + ".png" });
    }
  }
  await cart.getByRole("button", { name: /Remove.*QA weighted sugar/ }).click();
  await page.getByRole("button", { name: "Cash", exact: true }).click();
  await page.locator("#pos-cash-received").fill("");
  console.log("PASS scanner auto-input, cross-category search, mixed-unit cart, split allocation and pinned tender");
  for (const [width, height] of [[1280, 720], [1366, 606], [1366, 768], [1024, 600], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "Cash", exact: true }).click();
    await assertDesktop();
    assert.ok(await footer.getByRole("button", { name: "Complete Cash Sale" }).isEnabled(), "Cash checkout should remain available");
    if (process.env.POS_QA_SCREENSHOTS && width === 1280) await page.screenshot({ path: process.env.POS_QA_SCREENSHOTS + "/cash.png" });
    await left.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    assert.ok(await left.evaluate((element) => element.scrollTop > 0), "Long cart must scroll independently");
    await assertDesktop();

    for (const method of ["Card", "Bank", "Cheque", "Credit", "Split"]) {
      await page.getByRole("group", { name: "Payment", exact: true }).getByRole("button", { name: method, exact: true }).click();
      await assertDesktop();
      if (method === "Cheque" || method === "Credit") {
        assert.ok(await footer.locator('button[data-testid="pos-complete-sale"]').isDisabled(), `${method} requires details before sale completion`);
      }
      await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
      if (method === "Split" && await body.evaluate(el => el.scrollHeight > el.clientHeight + 2)) {
        assert.ok(await body.evaluate((element) => element.scrollTop > 0), "Overflowing split fields must scroll independently");
      }
      await assertDesktop();
      if (process.env.POS_QA_SCREENSHOTS && width === 1280 && method === "Split") {
        await body.evaluate((element) => { element.scrollTop = 0; });
        await page.screenshot({ path: process.env.POS_QA_SCREENSHOTS + "/split.png" });
      }
    }
    console.log(`PASS viewport ${width}x${height}: long cart, cash, card, bank, cheque, credit, split`);
  }

  // Localized labels must fit without changing the viewport contract.
  for (const locale of ["si", "ta"]) {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate((value) => localStorage.setItem("lakbiz-locale", value), locale);
    await page.reload({ waitUntil: "domcontentloaded" });
    await footer.waitFor();
    await page.waitForFunction((value) => document.documentElement.lang === value, locale);
    await search.fill("Viewport QA item 00");
    await page.getByRole("option", { name: /Viewport QA item/ }).first().waitFor();
    await search.press("Enter");
    await assertDesktop();
    await customerTrigger.click();
    await customerDialog.waitFor({ state: "visible" });
    assert.ok(await customerDialog.getByRole("searchbox").isVisible());
    await page.keyboard.press("Escape");
    await customerDialog.waitFor({ state: "hidden" });
    console.log(`PASS localized desktop: ${locale}`);
  }

  // A smaller/mobile display uses the normal page rather than trapping content.
  for (const viewport of [{ width: 1280, height: 500 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    assert.equal(await page.locator(".grocery-pos-viewport").evaluate((element) => getComputedStyle(element).overflowY), "visible");
    await footer.scrollIntoViewIfNeeded();
    assert.ok(await footer.isVisible(), "Checkout footer remains reachable");
  }
  await customerTrigger.scrollIntoViewIfNeeded();
  await customerTrigger.click();
  await customerDialog.waitFor({ state: "visible" });
  await assertVisible("#grocery-pos-customer-dialog");
  await page.keyboard.press("Escape");
  await customerDialog.waitFor({ state: "hidden" });
  assert.deepEqual(errors, [], "Unexpected browser errors");
  console.log("PASS mobile flow; no sale submitted");
} finally {
  await browser.close();
}
