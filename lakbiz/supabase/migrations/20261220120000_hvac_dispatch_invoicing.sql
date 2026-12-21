-- Extend the masked projection and its existing INSTEAD OF trigger functions.
alter table public.ac_jobs_base add column scheduled_time text
  check (scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

create or replace view public.ac_jobs as
select
  id,
  organization_id,
  job_no,
  job_date,
  customer_id,
  customer_name,
  phone,
  address,
  brand,
  btu,
  unit_type,
  unit_count,
  description,
  (case when public.can_see_org_financials(organization_id) then quoted_amount else 0 end)::numeric(14, 2) as quoted_amount,
  (case when public.can_see_org_financials(organization_id) then deposit_amount else 0 end)::numeric(14, 2) as deposit_amount,
  pipe_meters,
  status,
  scheduled_date,
  installed_date,
  notes,
  created_at,
  updated_at,
  service_due_date,
  last_service_date,
  service_interval_months,
  amc_contract,
  job_type,
  assigned_technician,
  service_due_manual,
  service_interval_days,
  assignee_type,
  assignee_id,
  case when public.can_see_org_financials(organization_id) then subcontract_cost else null::numeric end as subcontract_cost,
  asset_id,
  crew_id,
  complaint,
  diagnosis,
  scheduled_time
from public.ac_jobs_base j
where organization_id in (
  select organization_id from public.org_members where user_id = auth.uid()
);

alter view public.ac_jobs set (security_invoker = false);
grant select, insert, update, delete on public.ac_jobs to authenticated;

-- Non-owner job creation is allowed for operational roles, but commercial
-- fields are forced to masked values. The owner can later price/collect it.
create or replace function public.ac_jobs_view_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.org_member_can_write_module(new.organization_id, 'ac_jobs')
     or not public.org_member_role_in(new.organization_id, array['owner','manager','data_entry']) then
    raise exception 'permission denied for table ac_jobs_base' using errcode = '42501';
  end if;

  insert into public.ac_jobs_base (
    id, organization_id, job_no, job_date, customer_id, customer_name, phone, address,
    brand, btu, unit_type, unit_count, description, quoted_amount, deposit_amount,
    pipe_meters, status, scheduled_date, installed_date, notes, service_due_date,
    last_service_date, service_interval_months, amc_contract, job_type, assigned_technician,
    service_due_manual, service_interval_days, assignee_type, assignee_id, subcontract_cost,
    asset_id, crew_id, complaint, diagnosis, scheduled_time
  ) values (
    new.id, new.organization_id, new.job_no, new.job_date, new.customer_id, new.customer_name,
    new.phone, new.address, new.brand, new.btu, new.unit_type, new.unit_count, new.description,
    case when public.can_see_org_financials(new.organization_id) then coalesce(new.quoted_amount, 0) else 0 end,
    case when public.can_see_org_financials(new.organization_id) then coalesce(new.deposit_amount, 0) else 0 end,
    new.pipe_meters, new.status, new.scheduled_date, new.installed_date, new.notes,
    new.service_due_date, new.last_service_date, new.service_interval_months,
    new.amc_contract, new.job_type, new.assigned_technician, new.service_due_manual,
    new.service_interval_days, new.assignee_type, new.assignee_id,
    case when public.can_see_org_financials(new.organization_id) then new.subcontract_cost else null end,
    new.asset_id, new.crew_id, new.complaint, new.diagnosis, new.scheduled_time
  );
  return new;
end;
$$;

-- A manager/data-entry update arrives through the masked view with zero/null
-- financial placeholders. Preserve the real base-table values rather than
-- letting an operational edit destroy the owner's commercial data.
create or replace function public.ac_jobs_view_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.org_member_can_write_module(new.organization_id, 'ac_jobs')
     or not public.org_member_role_in(new.organization_id, array['owner','manager','data_entry']) then
    raise exception 'permission denied for table ac_jobs_base' using errcode = '42501';
  end if;

  update public.ac_jobs_base b set
    job_no = new.job_no,
    job_date = new.job_date,
    customer_id = new.customer_id,
    customer_name = new.customer_name,
    phone = new.phone,
    address = new.address,
    brand = new.brand,
    btu = new.btu,
    unit_type = new.unit_type,
    unit_count = new.unit_count,
    description = new.description,
    quoted_amount = case when public.can_see_org_financials(new.organization_id) then new.quoted_amount else b.quoted_amount end,
    deposit_amount = case when public.can_see_org_financials(new.organization_id) then new.deposit_amount else b.deposit_amount end,
    pipe_meters = new.pipe_meters,
    status = new.status,
    scheduled_date = new.scheduled_date,
    installed_date = new.installed_date,
    notes = new.notes,
    service_due_date = new.service_due_date,
    last_service_date = new.last_service_date,
    service_interval_months = new.service_interval_months,
    amc_contract = new.amc_contract,
    job_type = new.job_type,
    assigned_technician = new.assigned_technician,
    service_due_manual = new.service_due_manual,
    service_interval_days = new.service_interval_days,
    assignee_type = new.assignee_type,
    assignee_id = new.assignee_id,
    subcontract_cost = case when public.can_see_org_financials(new.organization_id) then new.subcontract_cost else b.subcontract_cost end,
    asset_id = new.asset_id,
    crew_id = new.crew_id,
    complaint = new.complaint,
    scheduled_time = new.scheduled_time,
    diagnosis = new.diagnosis,
    updated_at = coalesce(new.updated_at, now())
  where b.id = old.id and b.organization_id = old.organization_id;
  return new;
end;
$$;

-- An invoice is a snapshot. Receipts and their corrections are append-only.
-- No POS sale or inventory movement is created by these postings.
create table public.hvac_invoice_events (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id),
  job_id text not null references public.ac_jobs_base(id) on delete restrict,
  version integer not null,
  kind text not null check (kind in ('issue','receipt','reversal')),
  amount numeric(14,2) not null,
  reference text not null,
  original uuid references public.hvac_invoice_events(id),
  snapshot jsonb,
  actor uuid not null,
  posted_at timestamptz not null default clock_timestamp(),
  unique (organization_id,job_id,version),
  unique (original)
);
create unique index hvac_once on public.hvac_invoice_events (organization_id, job_id) where kind='issue';
create unique index hvac_document_no on public.hvac_invoice_events (organization_id, lower(reference)) where kind='issue';
create unique index hvac_receipt_no on public.hvac_invoice_events (organization_id, job_id, lower(reference)) where kind='receipt';
alter table public.hvac_invoice_events enable row level security;
revoke all on public.hvac_invoice_events from anon, authenticated, public;
grant select on public.hvac_invoice_events to authenticated;
create policy hvac_read on public.hvac_invoice_events for select to authenticated using (
  public.org_member_role_in(organization_id,array['owner']) and
  exists(select 1 from public.organizations where id=organization_id and sector='ac_hvac')
);

create or replace function public.post_hvac_event(
  p_org uuid, p_job text, p_id uuid, p_version integer, p_kind text, p_amount numeric,
  p_reference text, p_original uuid, p_preview jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  j public.ac_jobs_base%rowtype;
  prior public.hvac_invoice_events%rowtype;
  n integer;
  total numeric;
  remaining numeric;
  lines jsonb;
  doc jsonb;
  ref text := btrim(p_reference);
begin
  if auth.uid() is null or public.org_member_role_in(p_org,array['owner']) is not true
    or public.org_member_can_write_module(p_org,'ac_jobs') is not true
    or not exists(select 1 from public.organizations where id=p_org and sector='ac_hvac')
    then raise exception 'not permitted' using errcode='42501'; end if;
  select * into strict j from public.ac_jobs_base where organization_id=p_org and id=p_job for update;
  select * into prior from public.hvac_invoice_events where id=p_id;
  if found then
    if prior.organization_id=p_org and prior.job_id=p_job and prior.kind=p_kind and prior.amount=p_amount
      and prior.reference=ref and prior.original is not distinct from p_original then return; end if;
    raise exception 'conflicting request';
  end if;
  select count(*),sum(case when kind='issue' then amount-(snapshot->'job'->>'depositAmount')::numeric else -amount end)
    into n,remaining from public.hvac_invoice_events where organization_id=p_org and job_id=p_job;
  if n is distinct from p_version or p_amount is null or p_amount<>round(p_amount,2)
    or p_amount::text in ('NaN','Infinity','-Infinity') or coalesce(length(ref),0) not between 1 and 150
    or (p_kind='reversal') is distinct from (p_original is not null) then raise exception 'refresh or check input'; end if;
  if p_kind='issue' then
    if n<>0 or j.status not in ('installed','completed','service_due') or ref<>'INV-'||j.job_no
      then raise exception 'not ready to issue'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'qty',qty,'unit',unit,
      'customerPrice',customer_price,'discount',discount,'invoiceable',true) order by id collate "C"),'[]'::jsonb),
      coalesce(round(sum(greatest(0,qty*customer_price-coalesce(discount,0))),2), j.quoted_amount)
      into lines,total from public.job_items_base
      where job_id=p_job and organization_id=p_org and invoiceable and customer_price is not null;
    if total<=0 or total<>p_amount or j.deposit_amount not between 0 and total
      or lines is distinct from p_preview->'items'
      or (p_preview->'job'->>'depositAmount')::numeric is distinct from j.deposit_amount
      or (p_preview->'job'->>'quotedAmount')::numeric is distinct from j.quoted_amount
      or p_preview->'job'->>'customerName' is distinct from j.customer_name
      or jsonb_typeof(p_preview->'business') is distinct from 'object'
      then raise exception 'check invoice preview'; end if;
    doc := jsonb_build_object('items',lines,'business',p_preview->'business','job',jsonb_build_object(
      'id',j.id,'jobNo',j.job_no,'customerId',j.customer_id,'customerName',j.customer_name,
      'phone',j.phone,'address',j.address,'description',j.description,'jobType',j.job_type,
      'quotedAmount',j.quoted_amount,'depositAmount',j.deposit_amount,'date',j.job_date,'status',j.status,'unitCount',j.unit_count));
  elsif p_kind='receipt' then
    if n=0 or p_amount<=0 or p_amount>remaining then raise exception 'invalid payment'; end if;
  elsif p_kind='reversal' then
    if not exists(select 1 from public.hvac_invoice_events where id=p_original and organization_id=p_org
      and job_id=p_job and kind='receipt' and amount=-p_amount)
      then raise exception 'invalid reversal'; end if;
  else raise exception 'unknown posting'; end if;
  insert into public.hvac_invoice_events (id,organization_id,job_id,version,kind,amount,reference,original,snapshot,actor)
    values (p_id,p_org,p_job,n+1,p_kind,p_amount,ref,p_original,doc,auth.uid());
end;
$$;
revoke all on function public.post_hvac_event(uuid,text,uuid,integer,text,numeric,text,uuid,jsonb) from public,anon;
grant execute on function public.post_hvac_event(uuid,text,uuid,integer,text,numeric,text,uuid,jsonb) to authenticated;

-- A stale job edit must never overwrite the quote or advance after issue.
create function public.guard_issued_hvac_job()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if (new.quoted_amount,new.deposit_amount,new.job_no,new.organization_id,new.customer_id)
       is distinct from (old.quoted_amount,old.deposit_amount,old.job_no,old.organization_id,old.customer_id)
     and exists(select 1 from public.hvac_invoice_events where job_id=old.id and kind='issue')
     then raise exception 'issued job financials are locked'; end if;
  return new;
end;
$$;
revoke all on function public.guard_issued_hvac_job() from public,anon,authenticated;
create trigger guard_issued_hvac_job before update on public.ac_jobs_base
for each row execute function public.guard_issued_hvac_job();

-- Keep the existing views and their permissions. A failed deletion must
-- roll back the dependent rows as well (including a concurrent invoice).
create function public.delete_unbilled_hvac_job(p_org uuid,p_job text)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if auth.uid() is null or public.org_member_role_in(p_org,array['owner','manager']) is not true
    or public.org_member_can_write_module(p_org,'ac_jobs') is not true then
    raise exception 'not permitted' using errcode='42501';
  end if;
  delete from public.ac_jobs where organization_id=p_org and id=p_job;
  if not found then raise exception 'job unavailable'; end if;
  delete from public.job_items where organization_id=p_org and job_id=p_job;
  delete from public.job_status_history where organization_id=p_org and job_id=p_job;
end;
$$;
revoke all on function public.delete_unbilled_hvac_job(uuid,text) from public,anon;
grant execute on function public.delete_unbilled_hvac_job(uuid,text) to authenticated;
