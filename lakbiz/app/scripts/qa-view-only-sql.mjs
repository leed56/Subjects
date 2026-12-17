import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const shop = "00000000-0000-0000-0000-000000000001";
const views = ["job_items", "sale_lines", "sales", "products", "contractors", "vehicles", "ac_jobs", "technicians"];
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create table public.subscriptions (organization_id uuid primary key, status text, trial_ends_at timestamptz, current_period_end timestamptz);
    create table public.organizations (id uuid primary key, name text);
    create table public.expenses (id int primary key, organization_id uuid, amount numeric);
    alter table organizations enable row level security;
    alter table expenses enable row level security;
    create policy organization_membership on organizations for all to authenticated using (true) with check (true);
    create policy expense_membership on expenses for all to authenticated using (true) with check (true);
    grant select, insert, update, delete on organizations, expenses to authenticated;
  `);
  for (const view of views) await db.exec(`create view public.${view} as select 1 as id; grant select on public.${view} to anon, authenticated;`);
  await db.exec(await readFile(new URL("../../supabase/migrations/20261217000002_subscription_expiry.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../../supabase/migrations/20261217074431_enforce_view_only_settings_and_expenses.sql", import.meta.url), "utf8"));
  await db.query("insert into organizations values ($1, 'Shop')", [shop]);
  await db.query("insert into subscriptions values ($1, 'trialing', now() - interval '1 day', null)", [shop]);
  await db.query("insert into expenses values (1, $1, 100)", [shop]);
  await db.exec("set role authenticated");
  assert.equal((await db.query("select * from expenses")).rows.length, 1);
  assert.equal((await db.query("update expenses set amount = 200 where id = 1 returning id")).rows.length, 0);
  assert.equal((await db.query("delete from expenses where id = 1 returning id")).rows.length, 0);
  assert.equal((await db.query("update organizations set name = 'Changed' returning id")).rows.length, 0);
  await assert.rejects(db.query("insert into expenses values (2, $1, 50)", [shop]));
  assert.equal((await db.query("select * from products")).rows.length, 1);
  await db.exec("reset role; update subscriptions set status = 'active', current_period_end = null; set role authenticated");
  assert.equal((await db.query("update expenses set amount = 200 where id = 1 returning id")).rows.length, 1);
  assert.equal((await db.query("update organizations set name = 'Changed' returning id")).rows.length, 1);
  await db.exec("reset role; set role anon");
  await assert.rejects(db.query("select * from products"));
  await db.exec("reset role; update subscriptions set status = 'trialing', trial_ends_at = now() - interval '1 day'");
  await db.exec(`create function public.org_member_can_write(uuid) returns boolean language sql as $$ select public.org_can_write($1) $$`);
  const rpcSql = await readFile(new URL("../../supabase/migrations/20261217081013_enforce_view_only_rpc_writes.sql", import.meta.url), "utf8");
  // The functions declare row types from the full application schema. These
  // placeholders let the isolated database compile the guarded entry points.
  for (const table of new Set([...rpcSql.matchAll(/public\.(\w+)%rowtype/gi)].map((match) => match[1]))) {
    await db.exec(`create table if not exists public.${table} (id uuid)`);
  }
  await db.exec(rpcSql);
  const functions = [...rpcSql.matchAll(/grant execute on function public\.(\w+)\(([^)]+)\) to authenticated/gi)];
  assert.equal(functions.length, 14);
  await db.exec("set role authenticated");
  for (const [, name, args] of functions) {
    const remaining = args.split(",").slice(1).map(() => "null");
    const parameters = ["$1::uuid", ...remaining].join(", ");
    await assert.rejects(db.query(`select public.${name}(${parameters})`, [shop]), (error) => error.code === "42501");
  }
  console.log("View-only and anonymous-access SQL checks passed.");
} finally {
  await db.close();
}
