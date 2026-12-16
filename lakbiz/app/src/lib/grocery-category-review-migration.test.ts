import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

const db = new PGlite();
const orgA = "00000000-0000-0000-0000-000000000001";
const orgB = "00000000-0000-0000-0000-000000000002";
const actor = "00000000-0000-0000-0000-000000000003";

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.actor', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
    create table public.organizations (id uuid primary key);
    create table public.products_base (
      id text primary key, organization_id uuid not null, sector_id text not null,
      category text, active boolean not null, name text not null, sku text,
      buy_price numeric, sell_price numeric, stock_qty numeric, updated_at timestamptz default now()
    );
    create function public.org_member_can_write_module(org_id uuid, module_key text)
      returns boolean language sql stable as $$
        select org_id::text = current_setting('test.org', true) and module_key = 'stock'
      $$;
    create function public.org_member_role_in(org_id uuid, roles text[])
      returns boolean language sql stable as $$
        select org_id::text = current_setting('test.org', true)
          and current_setting('test.role', true) = any(roles)
      $$;
    insert into organizations values ('${orgA}'), ('${orgB}');
    insert into products_base values
      ('p1', '${orgA}', 'grocery', 'Vegetables', true, 'MD Tomato Sauce', 'SKU1', 10, 20, 8, now()),
      ('p2', '${orgB}', 'grocery', 'Vegetables', true, 'Other shop', 'SKU2', 15, 25, 9, now()),
      ('p3', '${orgA}', 'pharmacy', 'Other', true, 'Medicine', 'SKU3', 1, 2, 3, now());
  `);
  const migration = await readFile(new URL("../../../supabase/migrations/20261216000001_grocery_category_review.sql", import.meta.url), "utf8");
  await db.exec(migration);
  await db.exec(`set test.actor = '${actor}'; set test.org = '${orgA}'; set test.role = 'owner'; set role authenticated;`);
}, 60000);

afterAll(async () => { await db.close(); });

function review(product: string, org: string, expected: string, suggested: string, decision: string) {
  return db.query("select public.review_grocery_product_category($1, $2, $3, $4, $5)", [org, product, expected, suggested, decision]);
}

describe("grocery category review migration", () => {
  it("enforces tenant, role, sector, stale-write and audit boundaries", async () => {
    await expect(review("p2", orgB, "Vegetables", "Sauces & Condiments", "approve")).rejects.toThrow(/permission denied/i);
    await expect(review("p3", orgA, "Other", "Stationery", "approve")).rejects.toThrow(/not found or unavailable/i);
    await db.exec("set test.role = 'technician'");
    await expect(review("p1", orgA, "Vegetables", "Sauces & Condiments", "approve")).rejects.toThrow(/permission denied/i);
    await db.exec("set test.role = 'owner'");
    await expect(review("p1", orgA, "Old", "Sauces & Condiments", "approve")).rejects.toThrow(/changed since review/i);
    await expect(review("p1", orgA, "Vegetables", "Arbitrary", "approve")).rejects.toThrow(/invalid category/i);
    await review("p1", orgA, "Vegetables", "Sauces & Condiments", "reject");
    await review("p1", orgA, "Vegetables", "Sauces & Condiments", "reject");
    await review("p1", orgA, "Vegetables", "Sauces & Condiments", "approve");
    await expect(review("p1", orgA, "Vegetables", "Sauces & Condiments", "approve")).rejects.toThrow(/changed since review/i);
    await expect(db.exec("delete from grocery_product_category_audit")).rejects.toThrow(/permission denied/i);
    await db.exec("reset role");
    const product = await db.query("select category, sku, buy_price, sell_price, stock_qty from products_base where id = 'p1'");
    expect(product.rows).toEqual([{ category: "Sauces & Condiments", sku: "SKU1", buy_price: "10", sell_price: "20", stock_qty: "8" }]);
    const audit = await db.query("select event_type, previous_category, next_category from grocery_product_category_audit order by recorded_at");
    expect(audit.rows).toEqual([
      { event_type: "rejected", previous_category: "Vegetables", next_category: "Sauces & Condiments" },
      { event_type: "changed", previous_category: "Vegetables", next_category: "Sauces & Condiments" },
    ]);
  });
});
