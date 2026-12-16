import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

const db = new PGlite();
const orgA = "00000000-0000-0000-0000-000000000001";
const orgB = "00000000-0000-0000-0000-000000000002";

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create table products_base (
      id text primary key, organization_id uuid not null, sku text, custom_fields jsonb not null default '{}',
      name text not null
    );
    insert into products_base values
      ('old1', '${orgA}', 'legacy', '{"barcode":"001"}', 'Old 1'),
      ('old2', '${orgA}', 'LEGACY', '{"barcode":"001"}', 'Old 2');
  `);
  await db.exec(await readFile(new URL("../../../supabase/migrations/20261216000002_product_identifier_guard.sql", import.meta.url), "utf8"));
}, 60000);

afterAll(async () => { await db.close(); });

describe("product identifier guard migration", () => {
  it("retains existing duplicates and allows unrelated edits", async () => {
    await expect(db.exec("update products_base set name = 'Updated' where id = 'old1'")).resolves.toBeDefined();
    await expect(db.exec("update products_base set sku = sku, custom_fields = custom_fields where id = 'old1'")).resolves.toBeDefined();
  });

  it("rejects new duplicate identifiers within the shop and allows other shops and distinct variants", async () => {
    await expect(db.exec(`insert into products_base values ('p1', '${orgA}', ' Legacy ', '{}', 'New')`)).rejects.toThrow(/SKU already exists/i);
    await expect(db.exec(`insert into products_base values ('p2', '${orgA}', 'unique', '{"barcode":" 001 "}', 'New')`)).rejects.toThrow(/barcode already exists/i);
    await expect(db.exec(`insert into products_base values ('p3', '${orgB}', 'legacy', '{"barcode":"001"}', 'Other shop')`)).resolves.toBeDefined();
    await expect(db.exec(`insert into products_base values ('p4', '${orgA}', 'variant', '{"barcode":"002"}', 'Old 1')`)).resolves.toBeDefined();
    await expect(db.exec("update products_base set sku = 'legacy' where id = 'p4'")).rejects.toThrow(/SKU already exists/i);
  });
});
