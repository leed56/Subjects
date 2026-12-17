import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
try {
  await db.exec(`create table public.subscriptions (
    organization_id uuid primary key, status text, trial_ends_at timestamptz, current_period_end timestamptz
  );`);
  await db.exec(await readFile(new URL("../../supabase/migrations/20261217000002_subscription_expiry.sql", import.meta.url), "utf8"));
  const id = "00000000-0000-0000-0000-000000000001";
  const allowed = async () => (await db.query("select public.org_can_write($1) as allowed", [id])).rows[0].allowed;
  assert.equal(await allowed(), false);
  await db.query("insert into subscriptions values ($1, 'trialing', now() + interval '1 day', null)", [id]);
  assert.equal(await allowed(), true);
  await db.exec("update subscriptions set trial_ends_at = now() - interval '1 second'");
  assert.equal(await allowed(), false);
  await db.exec("update subscriptions set trial_ends_at = null");
  assert.equal(await allowed(), false);
  await db.exec("update subscriptions set status = 'active', current_period_end = null");
  assert.equal(await allowed(), true);
  await db.exec("update subscriptions set current_period_end = now() - interval '1 second'");
  assert.equal(await allowed(), false);
  await db.exec("update subscriptions set status = 'past_due', current_period_end = now() + interval '1 day'");
  assert.equal(await allowed(), false);
  console.log("Subscription expiry SQL checks passed.");
} finally {
  await db.close();
}
