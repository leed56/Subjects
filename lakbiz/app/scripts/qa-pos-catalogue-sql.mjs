import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql as
      'select nullif(current_setting(''test.uid'', true), '''')::uuid';
    create function auth.role() returns text language sql as
      'select current_setting(''test.role'', true)';
    create function public.org_member_can_write_module(uuid, text) returns boolean language sql as
      'select current_setting(''test.write'', true) = ''yes''';
    create function public.org_member_role_in(uuid, text[]) returns boolean language sql as
      'select current_setting(''test.member_role'', true) = any($2)';
    create table products_base(id text primary key, organization_id uuid, name text,
      sell_price numeric, stock_qty numeric, sector_id text, updated_at timestamptz);
    create table customers(id text primary key, organization_id uuid, contact_type text);
    create table customer_product_prices(organization_id uuid, customer_id text, product_id text, price numeric);
    create table sales_base(id text primary key, organization_id uuid, customer_id text);
    create table sale_lines_base(organization_id uuid, sale_id text, product_id text, unit_price numeric);
    insert into products_base values ('p', '00000000-0000-0000-0000-000000000001', 'Rice', 100, 12, 'grocery', now());
    insert into customers values ('c', '00000000-0000-0000-0000-000000000001', 'company');
    insert into customer_product_prices values ('00000000-0000-0000-0000-000000000001', 'c', 'p', 90);
    insert into sales_base values ('s', '00000000-0000-0000-0000-000000000001', 'c');
    select set_config('test.uid', '00000000-0000-0000-0000-000000000002', false),
      set_config('test.role', 'authenticated', false), set_config('test.write', 'yes', false),
      set_config('test.member_role', 'cashier', false);
  `);
  await db.exec(await readFile(new URL("../../supabase/migrations/20261217000001_pos_catalogue_details.sql", import.meta.url), "utf8"));
  const org = "00000000-0000-0000-0000-000000000001";
  const insert = (price) => db.query("insert into sale_lines_base values ($1, 's', 'p', $2)", [org, price]);
  await insert(90);
  await assert.rejects(() => insert(1), /override is not permitted/);
  const edit = () => db.query("select update_pos_catalogue_details($1, 'p', 'Rice', 100, 'Red Rice', 110)", [org]);
  await assert.rejects(edit, /Permission denied/);
  await db.exec("select set_config('test.member_role', 'manager', false)");
  await edit();
  const row = (await db.query("select name, sell_price, stock_qty from products_base where id = 'p'")).rows[0];
  assert.equal(row.name, "Red Rice");
  assert.equal(Number(row.sell_price), 110);
  assert.equal(Number(row.stock_qty), 12);
  await assert.rejects(edit, /Product details changed/);
  await insert(75);
  await assert.rejects(() => db.query("select update_pos_catalogue_details($1, 'p', 'Red Rice', 110, 'Other', 1)", ["00000000-0000-0000-0000-000000000003"]), /Product not found/);
  console.log("POS catalogue and price guard SQL checks passed.");
} finally {
  await db.close();
}
