// Local browser-only regression; simulated disconnect, no external mutation.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const base = new URL(process.env.LAKBIZ_LOCAL_URL || "http://127.0.0.1:3011/lakbiz");
assert.ok(["127.0.0.1", "localhost"].includes(base.hostname), "Use local app only");
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? {executablePath: process.env.CHROMIUM_PATH} : {}) });
try {
  const context = await browser.newContext({viewport: {width: 1366, height: 606}, serviceWorkers: "allow"});
  await context.addCookies([{name: "lakbiz-demo-mode", value: "1", url: base.origin}]);
  await context.addInitScript(() => {
    if (localStorage.getItem("offline-nav-seeded")) return;
    localStorage.setItem("lakbiz-locale", "en");
    const products = [{id:"qa-rice",name:"Offline QA rice",sku:"1234567890123",category:"Rice, Flour & Dry Goods",sectorId:"grocery",condition:"new",buyPrice:80,sellPrice:100,stockQty:50,active:true,customFields:{unit:"piece"}}];
    localStorage.setItem("lakbiz-app-data-v2-demo-grocery",JSON.stringify({products}));
    localStorage.setItem("offline-nav-seeded","1");
  });
  // All network activity stays within the local fixture app.
  await context.route("**/*", route => {
    const req = route.request(), url = new URL(req.url());
    return url.origin === base.origin && ["GET","HEAD"].includes(req.method()) && !url.pathname.includes("/api/") ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const errors=[];
  page.on("pageerror", error=>{errors.push(error.message);console.log("PAGE ERROR",error.message)});
  page.on("console", msg=>{if(msg.type()==="error" && !msg.text().includes("net::")) console.log("console",msg.text().slice(0,360))});
  const sales=base.href.replace(/\/$/,"")+"/sales",dashboard=base.href.replace(/\/$/,"")+"/dashboard";
  await page.goto(sales, {waitUntil:"domcontentloaded"});
  await page.locator("#grocery-pos-search").waitFor({timeout:30000});
  await page.evaluate(async()=>{await navigator.serviceWorker.ready; if(!navigator.serviceWorker.controller) await new Promise(resolve=>navigator.serviceWorker.addEventListener("controllerchange",resolve,{once:true}));});
  await page.reload({waitUntil:"domcontentloaded"});
  await page.locator("#grocery-pos-search").waitFor();
  await page.goto(dashboard,{waitUntil:"domcontentloaded"});
  await page.locator("#grocery-dashboard").waitFor();
  // Wait for route documents/JS cached by the service worker before disconnect.
  let warmed = false;
  for(let attempt=0;attempt<100&&!warmed;attempt++){
    warmed=await page.evaluate(async ({sales,dashboard})=>{
      const name=(await caches.keys()).find(k=>k.endsWith("-shells"));
      if(!name) return false;
      const cache=await caches.open(name);
      return !!(await cache.match(sales)) && !!(await cache.match(dashboard));
    },{sales,dashboard});
    if(!warmed) await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(warmed,"Dashboard and POS shells were not prepared");
  await context.setOffline(true);
  await page.getByRole("link",{name:"New bill",exact:true}).click();
  try {
    await page.locator("#grocery-pos-search").waitFor({timeout:10000});
    console.log("PASS offline navigation rendered standard POS");
  } catch {
    console.log("AFTER OFFLINE NAV", await page.locator("body").innerText());
    console.log("title",await page.title(),"url",page.url(),"errors",errors);
    throw new Error("Offline POS navigation failed");
  }
  await page.reload({waitUntil:"domcontentloaded"});
  await page.locator("#grocery-pos-search").waitFor({timeout:15000});
  const search=page.locator("#grocery-pos-search");
  await search.fill("Offline QA rice");
  await page.getByRole("option",{name:/Offline QA rice/}).first().click();
  await page.locator(".grocery-pos-payment-footer").getByText(/100\.00/).first().waitFor();
  console.log("PASS offline reload and cart");
  assert.deepEqual(errors,[]);
  await context.setOffline(false);
  await context.close();
} finally {await browser.close()}
