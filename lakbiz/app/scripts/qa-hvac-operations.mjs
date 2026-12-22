import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const origin = process.env.QA_ORIGIN || "http://127.0.0.1:3186";
const dir = join(tmpdir(), process.env.QA_ORIGIN ? "lakbiz-hvac-live-qa" : "lakbiz-hvac-qa");
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Colombo" }).format(new Date());
const offsetDay = (n) => {
  const d = new Date(today + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const fixture = {
  business: { name: "Northwind Cooling", phone: "0770000000", address: "Test address, Colombo" },
  customers: ["Asha Perera", "Sahan Silva", "Maya Fernando", "East Coast Studio"].map((name, i) => ({
    name,
    id: "c" + i,
    phone: "077000000" + i,
    address: "Test address " + i,
    contactType: i === 3 ? "company" : "individual",
    creditBalance: 0,
  })),
  technicians: [{ id: "t1", name: "Ravi", active: true }],
  products: [
    {
      id: "p",
      name: "Copper pipe",
      category: "Materials",
      customFields: { unit: "m" },
      sectorId: "ac_hvac",
      active: true,
      buyPrice: 350,
      sellPrice: 500,
      stockQty: 8.5,
      reorderLevel: 10,
    },
    {
      id: "a",
      name: "Air conditioner",
      category: "AC",
      customFields: { unit: "pcs" },
      sectorId: "ac_hvac",
      active: true,
      buyPrice: 0,
      sellPrice: 99500,
      stockQty: 1,
      reorderLevel: 0,
    },
  ],
  suppliers: [{ id: "su", name: "Parts Lanka", phone: "0770000000", payableBalance: 2800 }],
  purchases: [
    {
      id: "grn",
      grnNo: "GRN-001",
      date: today,
      supplierId: "su",
      supplierName: "Parts Lanka",
      lines: [{ productId: "p", qty: 8, unitCost: 350, productName: "Copper pipe" }],
      subtotal: 2800,
      total: 2800,
      creditAmount: 2800,
      paymentMethod: "credit",
    },
  ],
  jobItems: [
    {
      id: "m1",
      jobId: "j2",
      name: "Service and maintenance",
      invoiceable: true,
      itemType: "service",
      qty: 1,
      customerPrice: 5000,
      unitPrice: 1250,
      lineTotal: 1250,
    },
  ],
  stockLogs: [
    {
      id: "l",
      date: today,
      productId: "p",
      type: "purchase",
      productName: "Copper pipe",
      qty: 8,
      relatedSupplierId: "su",
    },
  ],
};
fixture.acJobs = fixture.customers.map((c, i) => ({
  id: "j" + i,
  jobNo: "JOB-010" + i,
  jobType: ["installation", "repair", "service", "installation"][i],
  customerId: c.id,
  customerName: c.name,
  phone: c.phone,
  address: ["Colombo 03", "Mount Lavinia", "Dehiwala", "Nugegoda"][i],
  date: today,
  scheduledDate: i === 2 ? "2026-01-05" : i === 3 ? offsetDay(2) : offsetDay(-1),
  scheduledTime: ["09:00", "12:30", "08:00", "15:00"][i],
  description: "Inverter · 18,000 BTU",
  brand: "Daikin",
  unitCount: 1,
  assignedTechnician: i === 1 ? undefined : "Ravi",
  status: i === 2 ? "completed" : "scheduled",
  quotedAmount: 6500,
  depositAmount: i === 2 ? 1000 : i === 0 ? 3500 : 0,
  pipeMeters: i === 0 ? 100000 : 4,
  lastServiceDate: i === 2 ? "2026-01-05" : null,
  serviceDueDate: i === 2 ? offsetDay(-40) : i === 0 ? offsetDay(48) : null,
}));
let count = 0;
try {
  for (const [role, locale] of [
    ["owner", "en"],
    ["manager", "en"],
    ["data_entry", "en"],
    ["technician", "en"],
    ["owner", "si"],
    ["owner", "ta"],
  ]) {
    const context = await browser.newContext({
      serviceWorkers: "block",
      viewport: { width: 1364, height: 686 },
    });
    await context.addCookies([{ name: "lakbiz-demo-mode", value: "1", url: origin }]);
    await context.route("**/*", (route) =>
      route.request().url().startsWith(origin + "/") &&
      ["GET", "HEAD"].includes(route.request().method()) &&
      !new URL(route.request().url()).pathname.includes("/api/")
        ? route.continue()
        : route.abort(),
    );
    await context.addInitScript(
      ({ role, locale, fixture }) => {
        localStorage.setItem(
          "lakbiz-org-demo",
          JSON.stringify({
            id: null,
            name: "Northwind Cooling",
            sector: "ac_hvac",
            role,
            isAuthenticated: false,
          }),
        );
        localStorage.setItem(
          "lakbiz-subscription-demo",
          JSON.stringify({
            planId: "pro",
            status: "active",
            billingCycle: "monthly",
            trialEndsAt: null,
            currentPeriodEnd: null,
            addons: [],
            isDemo: true,
          }),
        );
        localStorage.setItem("lakbiz-locale", locale);
        if (!localStorage.getItem("lakbiz-app-data-v2-demo-ac_hvac"))
          localStorage.setItem("lakbiz-app-data-v2-demo-ac_hvac", JSON.stringify(fixture));
        window.print = () => {
          document.body.dataset.printed = "true";
        };
      },
      { role, locale, fixture },
    );
    await context.routeWebSocket("**/*", (socket) => socket.close());
    const page = await context.newPage();
    page.on("pageerror", (err) => errors.push(err.message));
    page.setDefaultTimeout(12000);
    async function open(path) {
      await page.goto(origin + "/lakbiz/" + path, { waitUntil: "domcontentloaded" });
      try {
        await page.locator("main h1, main h2, main .hv-panel").first().waitFor({ state: "visible" });
      } catch (error) {
        console.log(page.url(), (await page.locator("body").innerText()).slice(0, 500));
        throw error;
      }
      if (process.env.QA_SHA) assert.equal(await page.locator("body").getAttribute("data-lakbiz-build-sha"), process.env.QA_SHA);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(200);
    }
    async function shot(name, width = 1364, height = 686) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(130);
      const issue = await page.evaluate(() => {
        const bad =
          document.documentElement.scrollWidth > innerWidth + 2 ||
          document.body.innerText.includes("This page could not load");
        return bad
          ? [
              document.documentElement.scrollWidth,
              Array.from(document.querySelectorAll("main *"))
                .filter((el) => el.getBoundingClientRect().right > innerWidth + 4)
                .slice(0, 3)
                .map((e) => e.className),
            ]
          : null;
      });
      if (issue) errors.push([role, locale, name, width, issue]);
      await page.screenshot({
        path: join(dir, role + "-" + locale + "-" + name + "-" + width + ".png"),
        animations: "disabled",
      });
      count++;
    }
    async function checkMenu(trigger, direction) {
      await trigger.click();
      const menu = page.getByRole("menu");
      await menu.waitFor({ state: "visible" });
      const bounds = await menu.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const viewport = window.visualViewport;
        return {
          top: r.top, bottom: r.bottom, left: r.left, right: r.right,
          viewportTop: viewport?.offsetTop ?? 0,
          viewportLeft: viewport?.offsetLeft ?? 0,
          viewportHeight: viewport?.height ?? innerHeight,
          viewportWidth: viewport?.width ?? innerWidth,
          scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
          onTop: el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 12)),
        };
      });
      assert.ok(bounds.top >= bounds.viewportTop + 7 && bounds.bottom <= bounds.viewportTop + bounds.viewportHeight - 7, JSON.stringify(bounds));
      assert.ok(bounds.left >= bounds.viewportLeft + 7 && bounds.right <= bounds.viewportLeft + bounds.viewportWidth - 7, JSON.stringify(bounds));
      assert.ok(bounds.onTop, "Menu should be above other page content");
      const triggerBounds = await trigger.boundingBox();
      if (direction === "above") assert.ok(bounds.bottom <= triggerBounds.y - 6, "Menu should open upward near the bottom");
      if (direction === "below") assert.ok(bounds.top >= triggerBounds.y + triggerBounds.height + 6, "Menu should open downward when space is available");
      return { menu, bounds };
    }
    if (role !== "owner") {
      await open("dashboard");
      assert.equal(await page.locator('a[href*="/bills?due"]').count(), 0);
      await open("jobs");
      assert.equal(await page.locator('main a[href*="/invoice"]').count(), 0);
      await shot("jobs", 390, 844);
      await page.getByRole("button", { name: "Cards", exact: true }).click();
      assert.equal(await page.locator(".hv-card-finance").count(), 0);
      await shot("Cards", 390, 844);
      await context.close();
      continue;
    }
    if (locale === "en") {
      await open("sales");
      console.log((await page.locator("main").innerText()).slice(0, 400));
      await open("jobs/j2/invoice");
      await shot("draft");
      await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
      await page.locator("#payment input[type=number]").fill("1500");
      await page.locator("#payment input:not([type=number])").fill("EFT-1001");
      await page.getByRole("button", { name: "Receive payment", exact: true }).click();
      await page.getByText("EFT-1001", { exact: true }).waitFor();
      assert.match(await page.locator("main").innerText(), /2,500/);
      await shot("receipt");
      await shot("receipt", 375, 812);
      await page.getByRole("button", { name: "Reverse receipt", exact: true }).click();
      await page.locator("#payment input").fill("Reference correction");
      await page.locator("#payment button[type=submit], #payment form button.primary").first().click();
      await page.getByText("Reference correction", { exact: true }).waitFor();
      await open("jobs/j2/invoice?print=1");
      await page.waitForFunction(() => document.body.dataset.printed === "true");
      assert.match(await page.locator("main").innerText(), /4,000/);
    }
    for (const path of ["dashboard", "jobs", "sales", "bills", "customers", "stock", "suppliers"]) {
      await open(path);
      if (locale === "en") console.log(path, (await page.locator("main").innerText()).slice(0, 90));
      if (path === "dashboard" && locale === "en") {
        await page.getByText("No appointments today", { exact: true }).waitFor();
        await page.getByRole("heading", { name: "Next services due" }).waitFor();
        await page.getByRole("heading", { name: "Team workload" }).waitFor();
        const billing = page.locator(".hv-billing-overview");
        await billing.getByText("Recorded advances", { exact: true }).waitFor();
        assert.match(await billing.locator(".hv-billing-groups > div").first().innerText(), /3,500/);
        assert.match(await billing.locator(".hv-billing-groups > div").last().innerText(), /4,000/);
        await page.getByRole("link", { name: "Schedule a job", exact: false }).click();
        const scheduledForm = page.locator("#job-form");
        await scheduledForm.waitFor();
        assert.equal(await scheduledForm.locator("select").filter({ has: page.locator('option[value="scheduled"]') }).inputValue(), "scheduled");
        assert.equal(await scheduledForm.locator("input[type=date]").first().inputValue(), today);
        await open("dashboard");
      }
      for (const [width, height] of locale === "en"
        ? [
            [1364, 686],
            [1440, 900],
            [1920, 1080],
            [375, 812],
            [390, 844],
          ]
        : [[375, 812]])
        await shot(path, width, height);
      if (path === "jobs" && locale === "en") {
        for (const name of ["Board", "Calendar", "Cards", "List"]) {
          await page.getByRole("button", { name, exact: true }).click();
          if (name === "Cards") {
            const legacy = page.locator(".hv-job-card").filter({ hasText: "JOB-0100" });
            await legacy.getByText(/Check pipe length.*100,000/).waitFor();
            await legacy.getByText("Invoice not issued", { exact: true }).waitFor();
            const billed = page.locator(".hv-job-card").filter({ hasText: "JOB-0102" });
            await billed.getByText("Partially paid", { exact: true }).waitFor();
            assert.match(await billed.locator(".hv-card-amounts").innerText(), /4,000/);
            assert.equal(await billed.locator('a[href$="#payment"]').count(), 1);
            await page.setViewportSize({ width: 1364, height: 640 });
            const lastCard = page.locator(".hv-job-card").last();
            const lastMenu = lastCard.getByRole("button", { name: "More", exact: true });
            await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
            const desktop = await checkMenu(lastMenu, "above");
            assert.ok(desktop.bounds.scrollHeight <= desktop.bounds.clientHeight + 1, "Every desktop option should fit");
            await shot("menu-bottom", 1364, 640);
            await page.keyboard.press("Escape");
            await desktop.menu.waitFor({ state: "hidden" });
            assert.equal(await lastMenu.getAttribute("aria-expanded"), "false");

            await page.setViewportSize({ width: 390, height: 560 });
            await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
            const mobile = await checkMenu(lastMenu, "above");
            await shot("menu-bottom", 390, 560);
            await page.keyboard.press("Escape");
            await mobile.menu.waitFor({ state: "hidden" });

            await page.setViewportSize({ width: 1364, height: 240 });
            await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
            const compact = await checkMenu(lastMenu, "above");
            assert.ok(compact.bounds.scrollHeight > compact.bounds.clientHeight, "A short viewport should have a scrollable menu");
            await compact.menu.getByRole("menuitem", { name: "Edit", exact: true }).click();
            await page.locator("#job-form").waitFor();
            for (const [width, height] of [[1364, 640], [390, 640]]) {
              await page.setViewportSize({ width, height });
              const nav = page.getByRole("navigation", { name: "Jump to section" });
              for (const label of ["Schedule & status", "Customer & site", "Equipment", "Commercial", "Work details"]) {
                const link = nav.getByRole("button", { name: label, exact: true });
                const id = await link.getAttribute("aria-controls");
                await link.click();
                const geometry = await page.locator("#" + id).evaluate((section) => {
                  const form = section.closest("form");
                  const body = form.parentElement;
                  const heading = section.querySelector("h3").getBoundingClientRect();
                  const toolbar = document.querySelector(".hv-job-section-nav").getBoundingClientRect();
                  const viewport = body.getBoundingClientRect();
                  return { headingTop: heading.top, headingBottom: heading.bottom, toolbarBottom: toolbar.bottom, bodyTop: viewport.top, bodyBottom: viewport.bottom, scrollTop: body.scrollTop };
                });
                assert.ok(geometry.headingTop >= geometry.bodyTop - 1 && geometry.headingBottom <= geometry.bodyBottom + 1, label + " " + JSON.stringify(geometry));
                assert.ok(geometry.toolbarBottom <= geometry.bodyTop, "Section navigation must never overlap the form");
              }
              await shot("job-form-work", width, height);
            }
            await page.setViewportSize({ width: 1364, height: 686 });
            await page.getByRole("button", { name: "Cancel", exact: true }).click();

            await lastCard.getByRole("button", { name: "Open", exact: true }).click();
            const drawer = page.locator('[role="dialog"]:visible');
            const drawerMenu = drawer.getByRole("button", { name: "More", exact: true });
            const inside = await checkMenu(drawerMenu);
            await shot("menu-drawer");
            await page.keyboard.press("Escape");
            await inside.menu.waitFor({ state: "hidden" });
            assert.equal(await drawer.count(), 1, "Escape should close only the open menu");
            await page.keyboard.press("Escape");
            await drawer.waitFor({ state: "hidden" });

            await page.evaluate(() => window.scrollTo(0, 0));
          }
          await shot(name, 390, 844);
          await shot(name);
        }
        await page.locator(".hv-dispatch .hv-btn").first().click();
        await shot("edit", 375, 812);
        const edit = page.locator("#job-form");
        assert.equal(await edit.locator('option[value="existing"]:checked').innerText(), "Ravi");
        await edit.locator("input[type=time]").fill("10:30");
        await page.getByRole("button", { name: "Update job", exact: true }).click();
        const updated = page.locator(".hv-dispatch").filter({ hasText: "JOB-0102" });
        await updated.getByText(/10:30/).waitFor();
        await updated.getByText(/Ravi/).waitFor();
      }
      if (path === "stock" && locale === "en") {
        const toggle = page.getByRole("button", { name: /Stock summary/ });
        await toggle.focus();
        await page.keyboard.press("Enter");
        await page.locator("#hv-stock-metrics").waitFor({ state: "visible" });
        await page.keyboard.press("Space");
        await page.locator("#hv-stock-metrics").waitFor({ state: "hidden" });
      }
      if (path === "customers" && locale === "en") {
        await page.setViewportSize({ width: 1364, height: 640 });
        const tableMenu = page.locator('main tbody button[aria-haspopup="menu"]').last();
        await tableMenu.scrollIntoViewIfNeeded();
        const table = await checkMenu(tableMenu);
        await shot("menu-table", 1364, 640);
        await page.keyboard.press("Escape");
        await table.menu.waitFor({ state: "hidden" });
        await page
          .getByRole("button", { name: /Maya Fernando/ })
          .first()
          .click();
        await page.getByText("INV-JOB-0102", { exact: false }).first().waitFor();
        await shot("profile", 375, 812);
      }
    }
    if (locale === "en") {
      await page.setViewportSize({ width: 1364, height: 686 });
      await open("jobs?new=1");
      const form = page.locator("#job-form");
      await form
        .locator("select")
        .filter({ has: page.locator('option[value="c0"]') })
        .selectOption("c0");
      await form.getByLabel(/Quote \(LKR\)/).fill("7000");
      await form.getByLabel(/Deposit \(LKR\)/).fill("1000");
      await page.getByRole("button", { name: "Create job", exact: true }).click();
      const row = page.locator(".hv-dispatch").filter({ hasText: "Test address 0" });
      await row.getByRole("button", { name: "Assign / edit" }).click();
      await form
        .locator("select")
        .filter({ has: page.locator('option[value="scheduled"]') })
        .selectOption("scheduled");
      await form
        .locator("select")
        .filter({ has: page.locator('option[value="team:t1"]') })
        .selectOption("team:t1");
      await form.locator("input[type=date]").first().fill(today);
      await form.locator("input[type=time]").fill("17:45");
      await page.getByRole("button", { name: "Update job", exact: true }).click();
      await row.getByText(/17:45/).waitFor();
      await row.getByText(/Mark installed/).click();
      await row.getByText(/Complete/).click();
      await page.getByRole("button", { name: "Complete anyway" }).click();
      await row.getByText("Completed", { exact: true }).waitFor();
      await row.locator('a[href*="/invoice"]').click();
      await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
      await page.locator("#payment input[type=number]").fill("6000");
      await page.locator("#payment input:not([type=number])").fill("FULL-001");
      await page.getByRole("button", { name: "Receive payment", exact: true }).click();
      await page.getByText("FULL-001", { exact: true }).waitFor();
      assert.match(await page.locator("main").innerText(), /paid in full/i);
      await open("bills");
      await page.locator("main input[type=search]").first().fill("Asha");
      assert.equal(await page.locator(".hv-row").count(), 1);
      await shot("paid");
    }
    await context.close();
  }
} finally {
  console.log("Screenshots", count, dir, JSON.stringify(errors));
  await browser.close();
}
assert.deepEqual(errors, []);
