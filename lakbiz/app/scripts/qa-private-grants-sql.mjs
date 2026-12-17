import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const tables = ["products_base", "sales_base", "sale_lines_base", "org_members", "organizations", "subscriptions", "stock_logs"];
const views = ["products", "sales", "sale_lines", "job_items"];
try {
  await db.exec(`create role anon; create role authenticated;
    ${tables.map(t => `create table public.${t} (id integer);`).join("\n")}
    ${views.map(v => `create view public.${v} as select id from public.products_base;`).join("\n")}
    grant all privileges on all tables in schema public to anon, authenticated, public;`);
  await db.exec(await readFile(new URL("../../supabase/migrations/20261217000003_restrict_private_table_grants.sql", import.meta.url), "utf8"));
  for (const table of [...tables, ...views]) {
    const { rows: [r] } = await db.query(`select
      has_table_privilege('anon', $1, 'select') as anon_read,
      has_table_privilege('anon', $1, 'insert') as anon_write,
      has_table_privilege('authenticated', $1, 'select') as member_read,
      has_table_privilege('authenticated', $1, 'truncate') as member_truncate,
      has_table_privilege('authenticated', $1, 'references') as member_references,
      has_table_privilege('authenticated', $1, 'trigger') as member_trigger`, [table]);
    assert.equal(r.anon_read, false, table);
    assert.equal(r.anon_write, false, table);
    assert.equal(r.member_read, true, table);
    assert.equal(r.member_truncate || r.member_references || r.member_trigger, false, table);
  }
  console.log("Private grant checks passed.");
} finally {
  await db.close();
}
