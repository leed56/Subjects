import { chromium } from "playwright";

// Anonymous demo only. Block API calls, other origins and all mutations.
const origin = process.argv[2];
const expected = process.argv[3];
if (!/^https:\/\/subjects-[a-z0-9]+-nexuserp\.vercel\.app$/.test(origin ?? "") || !/^[a-f0-9]{40}$/.test(expected ?? "")) {
  throw new Error("Expected a Vercel preview origin and commit SHA");
}
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
const blocked = [];
await context.route("**/*", (route) => {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== origin || !["GET", "HEAD"].includes(request.method()) || url.pathname.includes("/api/")) {
    blocked.push(`${request.method()} ${url.pathname}`);
    return route.abort();
  }
  return route.continue();
});
await context.routeWebSocket("**/*", (socket) => socket.close());
await context.addInitScript(() => localStorage.setItem("lakbiz-locale", "en"));
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  await page.goto(`${origin}/lakbiz/login`, { waitUntil: "domcontentloaded", timeout: 60000 });
  const sha = await page.locator("body").getAttribute("data-lakbiz-build-sha");
  if (sha !== expected) throw new Error(`Unexpected build ${sha}`);
  await page.getByRole("button", { name: "Try demo" }).click({ timeout: 30000 });
  await page.goto(`${origin}/lakbiz/stock`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Add item", exact: true }).first().click();
  const form = page.locator("form[data-product-form]");
  await form.getByLabel("Item name *").fill("Isolated preview QA item");
  await form.getByRole("combobox", { name: "Category", exact: true }).selectOption("Sauces & Condiments");
  await form.getByLabel("Sell price (LKR)").fill("100");
  await form.getByLabel("Buy price (LKR)").fill("60");
  await form.getByLabel("Current stock qty").fill("10");
  await form.getByRole("button", { name: "Save item" }).click();
  await page.getByRole("button", { name: "Isolated preview QA item", exact: true }).waitFor();
  await page.goto(`${origin}/lakbiz/sales`, { waitUntil: "domcontentloaded" });
  await page.locator("#grocery-pos-search").fill("Isolated preview QA item");
  await page.getByRole("option", { name: /Isolated preview QA item/ }).first().click();
  const quantity = page.locator("#grocery-checkout").getByLabel("Qty Isolated preview QA item");
  await quantity.waitFor();
  if (await quantity.inputValue() !== "1" || errors.length || blocked.some((entry) => !/^(GET|HEAD) /.test(entry))) {
    throw new Error(JSON.stringify({ errors, blocked }));
  }
  console.log(JSON.stringify({ status: "pass", sha, checks: ["login", "isolated demo item", "POS cart"], blocked }));
} catch (error) {
  console.error(JSON.stringify({ status: "fail", error: error.message, errors, blocked }));
  process.exitCode = 1;
} finally {
  await browser.close();
}
