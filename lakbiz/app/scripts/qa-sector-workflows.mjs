import { chromium } from "playwright";

// This check only uses an isolated browser demo against a local server.
const base = (process.env.LAKBIZ_LOCAL_QA_URL ?? "http://localhost:3211/lakbiz").replace(/\/$/, "");
const origin = new URL(base).origin;
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname)) throw new Error("Local QA URL required");
const all = ["grocery", "pharmacy", "electronics", "mobile_shop", "electricals", "spare_parts", "footwear", "textile", "ac_hvac", "car_sales"];
const requested = process.argv.slice(2);
const sectors = requested.length ? requested : all;
if (sectors.some((sector) => !all.includes(sector))) throw new Error("Unknown sector");
const special = {
  pharmacy: ["/stock/advanced"], electronics: ["/stock/advanced"], mobile_shop: ["/stock/advanced"],
  footwear: ["/stock/advanced"], textile: ["/stock/rolls", "/stock/cutting", "/stock/dispatch", "/textile/trade-control", "/textile/owner-intelligence"],
  ac_hvac: ["/jobs", "/schedule", "/workforce", "/assets", "/job-costing", "/teams"], car_sales: ["/vehicles"],
};
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const results = [];
try {
  for (const sector of sectors) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
    await context.addInitScript(({ sector }) => {
      localStorage.setItem("lakbiz-org-demo", JSON.stringify({ id: null, name: `${sector} QA demo`, sector, role: "owner", isAuthenticated: false }));
      localStorage.setItem("lakbiz-subscription-demo", JSON.stringify({ planId: "pro", status: "active", billingCycle: "monthly", trialEndsAt: null, currentPeriodEnd: null, addons: [], isDemo: true }));
      localStorage.setItem("lakbiz-locale", "en");
    }, { sector });
    await context.addCookies([{ name: "lakbiz-demo-mode", value: "1", url: origin }]);
    const blocked = [];
    await context.route("**/*", (route) => {
      const request = route.request();
      if (new URL(request.url()).origin !== origin || !["GET", "HEAD"].includes(request.method())) {
        blocked.push(`${request.method()} ${new URL(request.url()).pathname}`);
        return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const record = { sector, checked: [], blocked };
    try {
      await page.goto(`${base}/stock`, { waitUntil: "domcontentloaded" });
      await page.getByText(`${sector} QA demo`, { exact: true }).first().waitFor({ timeout: 20000 });
      await page.getByRole("button", { name: "Add item", exact: true }).first().click();
      const form = page.locator("form[data-product-form]");
      const name = `QA ${sector} item`;
      await form.getByLabel("Item name *").fill(name);
      const category = form.getByRole("combobox", { name: "Category", exact: true });
      if (!(await category.inputValue())) await category.selectOption({ index: 1 });
      await form.getByLabel("Sell price (LKR)").fill("100");
      await form.getByLabel("Buy price (LKR)").fill("60");
      await form.getByLabel("Current stock qty").fill("10");
      await form.getByRole("button", { name: "Save item" }).click();
      await page.getByRole("button", { name, exact: true }).waitFor({ timeout: 10000 });
      record.checked.push("local item created");
      await page.goto(`${base}/sales`, { waitUntil: "domcontentloaded" });
      if (["grocery", "pharmacy"].includes(sector)) {
        const search = sector === "grocery" ? page.locator("#grocery-pos-search") : page.locator('main input[type="search"]').first();
        await search.fill(name);
        if (sector === "grocery") await page.getByRole("option", { name: new RegExp(name) }).first().click();
        else await search.press("Enter");
      } else if (["electronics", "mobile_shop", "electricals", "spare_parts", "footwear"].includes(sector)) {
        await page.locator('main input[type="search"]').first().fill(name);
        await page.getByRole("button", { name: `Increase ${name}` }).click();
      } else {
        if (sector === "textile") {
          await page.getByText("Sign in to your business workspace to access physical rolls and measured sales.").waitFor();
          record.checked.push("Textile POS explains authenticated roll requirement");
        } else {
          await page.locator("main h1").waitFor({ timeout: 15000 });
          record.checked.push("specialized sales page loaded");
        }
      }
      if (!["textile", "ac_hvac", "car_sales"].includes(sector)) {
        if (sector === "grocery") {
          const quantity = page.locator("#grocery-checkout").getByLabel(`Qty ${name}`);
          await quantity.waitFor();
          if (await quantity.inputValue() !== "1") throw new Error("Grocery cart quantity was not added");
        } else await page.getByText(name, { exact: true }).first().waitFor();
        record.checked.push("local item added to POS cart");
      }
      for (const path of ["/dashboard", "/bills", "/customers", "/reports", "/expenses", ...(special[sector] ?? [])]) {
        await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded" });
        await page.getByText(`${sector} QA demo`, { exact: true }).first().waitFor({ timeout: 20000 });
        await page.waitForFunction(() => {
          const main = document.querySelector("main");
          return main && (main.textContent?.trim().length ?? 0) > 30 && !/^Loading(?:\.\.\.|\s)/i.test(main.textContent?.trim() ?? "");
        }, undefined, { timeout: 20000 });
        if (await page.getByText("This page could not load", { exact: true }).count()) throw new Error(`Recovery screen at ${path}`);
        if (["/expenses", "/schedule", "/assets", "/job-costing", "/teams"].includes(path)) {
          await page.getByText("Business sign in required", { exact: true }).waitFor();
        }
        record.checked.push(path);
      }
      if (errors.length) throw new Error(errors.join("; "));
      record.status = "pass";
    } catch (error) {
      record.status = "fail";
      record.error = String(error);
      record.body = (await page.locator("body").innerText().catch(() => "")).slice(-1200);
      record.pageErrors = errors;
    }
    results.push(record);
    console.log(JSON.stringify(record));
    await context.close();
  }
} finally { await browser.close(); }
if (results.some((result) => result.status !== "pass")) process.exitCode = 1;
