// Isolated PostgreSQL test for the offline wrapper. The existing v3 finalizer is stubbed.
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const db = new PGlite();
const org = "00000000-0000-0000-0000-000000000001", other = "00000000-0000-0000-0000-000000000002";
const lines = JSON.stringify([{ product_id: "p1", qty: 1, unit_price: 100 }]);
const tenders = JSON.stringify([{ id: "t1", kind: "cash", amount: 100 }]);
const call = (id, time, items = lines, payments = tenders, organization = org) => db.query(
  "select public.finalize_offline_cash_sale_v1($1::uuid,$2::text,$3::timestamptz,0,$4::jsonb,$5::jsonb) as result",
  [organization, id, time, items, payments]);
try {
  await db.exec(`
    create role anon; create role authenticated;
    create table public.organizations(id uuid primary key, sector text);
    create table public.subscriptions(organization_id uuid primary key, plan_id text);
    create table public.product_inventory_profiles(organization_id uuid, product_id text, tracking_mode text);
    create table public.sales_base(id text primary key, organization_id uuid, sale_date timestamptz, bill_no text);
    create table public.stock_logs(organization_id uuid, log_type text, note text, log_date timestamptz, created_at timestamptz default now());
    create function public.reject_stock_movement_mutation() returns trigger language plpgsql as $$
      begin raise exception 'Recorded stock movements are immutable; append a correction instead' using errcode = '42501'; end $$;
    create trigger stock_logs_immutable before delete or update on public.stock_logs
      for each row execute function public.reject_stock_movement_mutation();
    create function public.org_member_can_write_module(uuid,text) returns boolean language sql
      as $$ select current_setting('test.allowed',true) = 'yes' $$;
    create function public.org_member_role_in(uuid,text[]) returns boolean language sql as $$ select true $$;
    create function public.finalize_sale_with_private_tenders_v3(uuid,text,text,text,numeric,jsonb,jsonb)
      returns jsonb language plpgsql as $$
      declare existing public.sales_base%rowtype; bill text := 'B-' || $2;
      begin
        select * into existing from public.sales_base where id = $2;
        if found then
          if existing.organization_id <> $1 then raise exception 'Wrong organization' using errcode='42501'; end if;
          return jsonb_build_object('ok',true,'replayed',true,'sale_id',$2,'bill_no',existing.bill_no);
        end if;
        insert into public.sales_base values ($2,$1,now(),bill);
        insert into public.stock_logs values ($1,'sale','Bill ' || bill,now(),now());
        return jsonb_build_object('ok',true,'replayed',false,'sale_id',$2,'bill_no',bill);
      end $$;
  `);
  await db.query("insert into organizations values ($1,'grocery'),($2,'grocery')", [org, other]);
  await db.query("insert into subscriptions values ($1,'pro'),($2,'starter')", [org, other]);
  await db.exec(await readFile(new URL("../../supabase/migrations/20261217120000_offline_cash_sale_time.sql", import.meta.url), "utf8"));
  await db.exec("set role authenticated; select set_config('test.allowed','no',false)");
  const time = new Date(Date.now() - 3600000).toISOString();
  await assert.rejects(call("denied", time), error => error.code === "42501");
  await db.exec("select set_config('test.allowed','yes',false)");
  await assert.rejects(call("starter", time, lines, tenders, other), error => error.code === "42501");
  await assert.rejects(call("old", new Date(Date.now() - 8 * 86400000).toISOString()), error => error.code === "22023");
  await assert.rejects(call("future", new Date(Date.now() + 3600000).toISOString()), error => error.code === "22023");
  await assert.rejects(call("card", time, lines, JSON.stringify([{ kind: "card", amount: 100 }])), error => error.code === "22023");
  await db.exec("reset role; insert into product_inventory_profiles values ('" + org + "','tracked','lot'); set role authenticated");
  await assert.rejects(call("tracked-sale", time, JSON.stringify([{ product_id: "tracked", qty: 1 }])), error => error.code === "23514");
  const first = (await call("sale-1", time)).rows[0].result;
  assert.equal(first.ok, true); assert.equal(first.replayed, false);
  const replay = (await call("sale-1", new Date().toISOString())).rows[0].result;
  assert.equal(replay.replayed, true);
  await assert.rejects(db.query("update sales_base set sale_date = now()"));
  await db.exec("reset role");
  const sale = (await db.query("select sale_date from sales_base where id='sale-1'")).rows[0];
  const logs = (await db.query("select log_date from stock_logs")).rows;
  assert.equal(new Date(sale.sale_date).toISOString(), time);
  assert.equal(logs.length, 1);
  assert.equal((await db.query("select * from sales_base")).rows.length, 1);
  await db.exec("set role anon");
  await assert.rejects(call("anonymous", time), error => error.code === "42501");
  console.log("Offline POS SQL authorization, timestamps, replay and inventory guards passed.");
} finally { await db.close(); }