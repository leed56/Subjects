// Browser-level PWA smoke test. Uses a local HTTP fixture, never production services.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const publicDir = new URL("../public/", import.meta.url);
const files = new Map([
  ["sw.js", "text/javascript"], ["pos-offline.html", "text/html"],
  ["pos-offline.js", "text/javascript"], ["pos-offline-db.js", "text/javascript"],
  ["pos-offline.css", "text/css"], ["pos-connectivity.txt", "text/plain"],
]);
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname.replace(/^\/lakbiz\//, "");
  if (files.has(path)) {
    try {
      res.writeHead(200, { "Content-Type": files.get(path), "Cache-Control": "no-store" });
      res.end(await readFile(fileURLToPath(new URL(path, publicDir))));
    } catch { res.writeHead(500); res.end(); }
  } else if (["manifest.webmanifest", "icon-192", "icon", "apple-icon"].includes(path)) {
    res.writeHead(200); res.end("public fixture");
  } else if (path === "sales" && req.headers.rsc === "1") {
    res.writeHead(200, { "Content-Type": "text/x-component" });
    res.end("Flight " + req.headers["next-router-state-tree"]);
  } else if (path === "dashboard") {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end('<!doctype html><title>Incomplete shell</title><script src="/lakbiz/_next/static/chunks/missing.js"></script>');
  } else if (path === "_next/static/chunks/missing.js") {
    res.writeHead(404); res.end("Missing");
  } else if (path === "stock") {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end('<!doctype html><title>Stock test</title><script src="/lakbiz/_next/static/chunks/stock.js"></script>');
  } else if (path === "_next/static/chunks/stock.js") {
    res.writeHead(200, { "Content-Type": "text/javascript" });
    res.end('document.documentElement.dataset.stockReady = "yes";');
  } else if (path === "sales") {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<!doctype html><title>Sales test</title><p>Online sales fixture</p>");
  } else {
    res.writeHead(200, { "Content-Type": "text/html" }); res.end("Private fixture");
  }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
const base = process.env.LAKBIZ_TEST_URL || "http://127.0.0.1:" + address.port + "/lakbiz";
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || chromium.executablePath() });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(base + "/sales");
  await page.evaluate(async () => {
    await caches.open("unrelated-app-cache");
    await navigator.serviceWorker.register("/lakbiz/sw.js", { scope: "/lakbiz/" });
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise(resolve =>
      navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
    const db = await import("/lakbiz/pos-offline-db.js");
    await db.saveSnapshot({ orgId: "test-org", userId: "test-user", shopName: "Test shop",
      expiresAt: Date.now() + 600000,
      products: [{ id: "rice", name: "Rice", sku: "12345678", sellPrice: 100, stockQty: 2 }] });
  });
  await context.setOffline(true);
  await page.goto(base + "/sales");
  await page.locator("#workspace").waitFor({ state: "visible" });
  await page.locator("#language").selectOption("si");
  assert.equal(await page.locator("html").getAttribute("lang"), "si");
  await page.locator("#language").selectOption("en");
  await page.locator("#search").fill("12345678");
  await page.locator("#search").press("Enter");
  await page.locator("#cash-received").fill("99.99");
  assert.equal(await page.locator("#save").isDisabled(), true, "Short cash must block offline checkout");
  assert.equal(await page.locator("#cash-shortfall").isVisible(), true);
  await page.locator("#cash-received").fill("100");
  // Fail receipt rendering after durable persistence, then recover the same
  // bill from Last bill. The cart must not permit a duplicate checkout.
  await page.evaluate(() => {
    const body = document.getElementById("receipt-body");
    const original = body.replaceChildren;
    body.replaceChildren = function (...args) {
      body.replaceChildren = original;
      throw new Error("QA simulated receipt rendering failure");
    };
  });
  await page.locator("#save").click();
  await page.getByText("Sale saved. Reopen the last bill if needed. Do not collect cash again.", { exact: true }).waitFor();
  assert.equal(await page.locator("#save").isDisabled(), true);
  await page.locator("#last-bill").click();
  await page.locator("#receipt").waitFor({ state: "visible" });
  assert.match(await page.locator("#receipt-body").innerText(), /Provisional offline receipt|Pending cloud sync/);
  await page.reload();
  await page.locator("#workspace").waitFor({ state: "visible" });
  assert.match(await page.locator("#status").innerText(), /1 (?:awaiting sync|sale)/);
  const stored = await page.evaluate(async () => {
    const db = await import("/lakbiz/pos-offline-db.js");
    return (await db.listSales("test-org", "test-user")).length;
  });
  assert.equal(stored, 1);
  if (!process.env.LAKBIZ_TEST_URL) {
    await context.setOffline(false);
    await page.waitForFunction(() => document.title === "Sales test");
    // Two different Flight variants for one pathname must never be replayed.
    const flight = async (state) => page.evaluate(async state => {
      try {
        const response = await fetch("/lakbiz/sales?_rsc=" + state, {
          headers: { RSC: "1", "Next-Router-State-Tree": state }
        });
        return response.ok ? await response.text() : "unavailable";
      } catch { return "unavailable"; }
    }, state);
    assert.equal(await flight("A"), "Flight A");
    assert.equal(await flight("B"), "Flight B");
    // Warm two otherwise unvisited routes; only the one with its required JS
    // available should become an offline app shell.
    await page.evaluate(() => navigator.serviceWorker.controller.postMessage({
      type: "WARM_SHELLS", routes: ["/dashboard", "/stock", "/sales"]
    }));
    let warmed = false;
    for (let attempt = 0; attempt < 100 && !warmed; attempt++) {
      warmed = await page.evaluate(async () => {
        const key = (await caches.keys()).find(k => k.endsWith("-shells"));
        if (!key) return false;
        const shells = await caches.open(key);
        return !!(await shells.match("/lakbiz/stock")) && !!(await shells.match("/lakbiz/sales"));
      });
      if (!warmed) await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(warmed, "Complete route shells were not warmed");
    const cached = await page.evaluate(async () => {
      const keys = await caches.keys();
      const shells = await caches.open(keys.find(k => k.endsWith("-shells")));
      return { dashboard: !!(await shells.match("/lakbiz/dashboard")),
        flights: (await shells.keys()).some(req => new URL(req.url).searchParams.has("_lakbiz_rsc")) };
    });
    assert.deepEqual(cached, {dashboard: false, flights: false});
    await context.setOffline(true);
    assert.equal(await flight("A"), "unavailable");
    await page.reload({waitUntil:"load"});
    assert.equal(await page.title(), "Sales test");
    const stockResponse = await page.goto(base + "/stock");
    if (stockResponse?.status() !== 200) {
      console.log("Stock failure", await page.title(), await page.evaluate(async () => {
        return await Promise.all((await caches.keys()).map(async key => [key, (await (await caches.open(key)).keys()).map(req => req.url)]));
      }));
    }
    assert.equal(stockResponse?.status(), 200);
    await page.waitForFunction(() => document.documentElement.dataset.stockReady === "yes",undefined,{timeout:5000});
    await page.goto(base + "/dashboard", {waitUntil: "load"});
    await page.locator("#workspace").waitFor({state: "visible"});
    assert.match(await page.locator("#status").innerText(), /1 (?:awaiting sync|sale)/);
    // Simulate browser cache eviction after a successful warm-up.
    await page.evaluate(async () => {
      for (const key of await caches.keys()) {
        if (key.endsWith("-static")) {
          await (await caches.open(key)).delete("/lakbiz/_next/static/chunks/stock.js");
        }
      }
    });
    const incomplete = await page.goto(base + "/stock");
    assert.equal(incomplete?.status(), 200);
    assert.match(await page.title(), /LakBiz — Offline/);
    const recoveryHref = await page.getByRole("link", {name: /Open Offline POS/i}).getAttribute("href");
    assert.equal(recoveryHref, "/lakbiz/pos-offline.html");
    await page.getByRole("link", {name: /Open Offline POS/i}).click();
    await page.locator("#workspace").waitFor({state:"visible", timeout:10000});
    console.log("Flight isolation, complete warm-up, incomplete-shell fallback and cache eviction passed.");
  }
  const privateResponse = await page.goto(base + "/bills", { waitUntil: "domcontentloaded" });
  assert.equal(privateResponse?.status(), 200);
  assert.match(await page.title(), /LakBiz — Offline/);
  assert.doesNotMatch(await page.locator("body").innerText(), /Private fixture/);
  // Use a fresh tab to verify direct offline startup with the same local database.
  const lockPage = await context.newPage();
  await lockPage.goto(base + "/pos-offline.html", { waitUntil: "load" });
  await lockPage.locator("#workspace").waitFor({ state: "visible" });
  await lockPage.locator("#lock").click();
  await lockPage.locator("#unavailable").waitFor({ state: "visible" });
  const retained = await lockPage.evaluate(async () => {
    const db = await import("/lakbiz/pos-offline-db.js");
    return { count: (await db.listSales("test-org", "test-user")).length,
      snapshot: !!(await db.readSnapshot()), otherCache: await caches.has("unrelated-app-cache") };
  });
  assert.deepEqual(retained, { count: 1, snapshot: false, otherCache: true });
  await context.close();
  console.log("PWA offline startup, short-cash guard, receipt recovery, cash sale, reload, private-route protection and lock passed.");
} finally {
  if (browser) await browser.close();
  server.close();
}
