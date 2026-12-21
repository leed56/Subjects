// Local, ephemeral PostgreSQL. No Supabase environment or live data.
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const db = new PGlite();
const org = randomUUID(),
  actor = randomUUID();
try {
  await db.exec(`
    create role authenticated;
    create role anon;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$select '${actor}'::uuid$$;
    create table organizations(id uuid primary key,sector text);
    insert into organizations values ('${org}','ac_hvac');
    create table org_members(organization_id uuid,user_id uuid);
    insert into org_members values ('${org}','${actor}');
    create function org_member_role_in(uuid,text[]) returns boolean language sql as $$select current_setting('app.testrole')=any($2)$$;
    create function org_member_can_write_module(uuid,text) returns boolean language sql as $$select current_setting('app.writable')='on'$$;
    create function can_see_org_financials(uuid) returns boolean language sql as $$select current_setting('app.testrole')='owner'$$;
    create table ac_jobs_base(id text primary key,organization_id uuid,job_no text,job_date timestamptz,customer_id text,customer_name text,phone text,address text,brand text,btu int,unit_type text,unit_count int,description text,quoted_amount numeric,deposit_amount numeric,pipe_meters numeric,status text,scheduled_date date,installed_date date,notes text,created_at timestamptz,updated_at timestamptz,service_due_date date,last_service_date date,service_interval_months int,amc_contract boolean,job_type text,assigned_technician text,service_due_manual boolean,service_interval_days int,assignee_type text,assignee_id text,subcontract_cost numeric,asset_id text,crew_id text,complaint text,diagnosis text);
    create table job_items_base(id text,organization_id uuid,job_id text,invoiceable boolean,customer_price numeric,qty numeric,name text,unit text,discount numeric);
    insert into ac_jobs_base(id,organization_id,job_no,customer_name,quoted_amount,deposit_amount,status) values ('a','${org}','J1','QA',650,100,'quote');
    insert into job_items_base values('part','${org}','a',true,200,2,'Pipe','m',10),('labour','${org}','a',true,110,1,'Repair',null,null),('private','${org}','a',false,300,1,'Private',null,null);
    set app.testrole='owner';
    set app.writable='on';
  `);
  await db.exec(
    await readFile(
      new URL("../../supabase/migrations/20261221062243_hvac_dispatch_invoicing.sql", import.meta.url),
      "utf8",
    ),
  );
  await db.exec(
    "create view job_items as select * from job_items_base;create table job_status_history(organization_id uuid,job_id text);",
  );
  const doc = {
    job: { customerName: "QA", depositAmount: 100, quotedAmount: 650 },
    business: { name: "Test" },
    items: [
      {
        id: "labour",
        name: "Repair",
        qty: 1,
        customerPrice: 110,
        discount: null,
        unit: null,
        invoiceable: true,
      },
      { id: "part", name: "Pipe", qty: 2, customerPrice: 200, discount: 10, unit: "m", invoiceable: true },
    ],
  };
  const post = (kind, version, amount, ref, id = randomUUID(), original = null, tenant = org) =>
    db.query("select post_hvac_event($1,'a',$2,$3,$4,$5,$6,$7,$8)", [
      tenant,
      id,
      version,
      kind,
      amount,
      ref,
      original,
      JSON.stringify(doc),
    ]);
  const issue = () => post("issue", 0, 500, "INV-J1");
  await assert.rejects(issue(), /not ready/);
  await db.exec(
    "update ac_jobs_base set status='completed',scheduled_time='09:30'; set app.testrole='technician'",
  );
  await assert.rejects(issue(), /not permitted/);
  await db.exec("set app.testrole='owner';set app.writable='off'");
  await assert.rejects(issue(), /not permitted/);
  await db.exec("set app.writable='on'");
  await assert.rejects(post("issue", 0, 500, "INV-J1", randomUUID(), null, randomUUID()), /not permitted/);
  await assert.rejects(post("issue", 0, 650, "INV-J1"), /check invoice preview/);
  await issue();
  await assert.rejects(db.exec("update ac_jobs_base set deposit_amount=1"), /locked/);
  await db.exec("update ac_jobs_base set scheduled_time='10:15'");
  await assert.rejects(db.exec("update ac_jobs_base set scheduled_time='27:05'"));
  await assert.rejects(db.query("select delete_unbilled_hvac_job($1,'a')", [org]));
  assert.equal((await db.query("select * from job_items_base")).rows.length, 3);
  await assert.rejects(issue());
  await assert.rejects(post("issue", 1, 500, "INV-J1"));
  const id = randomUUID();
  await post("receipt", 1, 150, "R1", id);
  await post("receipt", 1, 150, "R1", id);
  await assert.rejects(post("receipt", 1, 100, "R2"));
  await assert.rejects(post("receipt", 2, 150, "r1"));
  await assert.rejects(post("receipt", 2, 250.01, "R2"));
  await post("reversal", 2, -150, "Wrong reference", randomUUID(), id);
  await assert.rejects(post("reversal", 3, -150, "Again", randomUUID(), id));
  await post("receipt", 3, 400, "R3");
  await assert.rejects(post("receipt", 4, 1, "R4"));
  await db.exec(
    "update job_items_base set customer_price=999;grant select on organizations to authenticated;set role authenticated;",
  );
  const rows = (await db.query("select * from hvac_invoice_events order by version")).rows;
  assert.equal(rows.length, 4);
  assert.equal(rows[0].snapshot.items[0].customerPrice, 110);
  await assert.rejects(db.exec("delete from hvac_invoice_events"));
  await db.exec("set app.testrole='manager'");
  assert.equal((await db.query("select * from hvac_invoice_events")).rows.length, 0);
  console.log("HVAC migration, snapshots, retries, reversals, access and overpayment checks passed.");
} finally {
  await db.close();
}
