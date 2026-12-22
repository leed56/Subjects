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
  browser = await chromium.launch({ headless: true, executablePath: chromium.executablePath() });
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
  await page.locator("#save").click();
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
    await context.setOffline(true);
  }
  const privateResponse = await page.goto(base + "/bills", { waitUntil: "domcontentloaded" });
  assert.equal(privateResponse?.status(), 503);
  // After visiting /sales online, SW v16 caches the full static app shell for seamless offline reloads.
  const cachedSales = await page.goto(base + "/sales", { waitUntil: "domcontentloaded" });
  assert.equal(cachedSales?.status(), 200);
  if (!process.env.LAKBIZ_TEST_URL) {
    await page.waitForFunction(() => document.title === "Sales test");
  }
  await page.goto(base + "/pos-offline.html", { waitUntil: "domcontentloaded" });
  await page.locator("#lock").click();
  await page.locator("#unavailable").waitFor({ state: "visible" });
  const retained = await page.evaluate(async () => {
    const db = await import("/lakbiz/pos-offline-db.js");
    return { count: (await db.listSales("test-org", "test-user")).length,
      snapshot: !!(await db.readSnapshot()), otherCache: await caches.has("unrelated-app-cache") };
  });
  assert.deepEqual(retained, { count: 1, snapshot: false, otherCache: true });
  await context.close();
  console.log("PWA offline startup, cash sale, reload, private-route protection and lock passed.");
} finally {
  if (browser) await browser.close();
  server.close();
}
