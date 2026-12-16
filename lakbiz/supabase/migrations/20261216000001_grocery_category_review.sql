-- Additive migration. Review and apply separately to the intended environment.
-- Category changes are recorded for all grocery product update paths.
create table public.grocery_product_category_audit (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  product_id text not null,
  previous_category text,
  next_category text,
  event_type text not null check (event_type in ('changed', 'rejected')),
  actor_id uuid,
  recorded_at timestamptz not null default clock_timestamp()
);

create index grocery_category_audit_shop_product_time_idx
  on public.grocery_product_category_audit (organization_id, product_id, recorded_at, id);
create unique index grocery_category_rejection_unique
  on public.grocery_product_category_audit
    (organization_id, product_id, coalesce(previous_category, ''), coalesce(next_category, ''))
  where event_type = 'rejected';

alter table public.grocery_product_category_audit enable row level security;
revoke all on public.grocery_product_category_audit from public, anon, authenticated;
grant select on public.grocery_product_category_audit to authenticated;
create policy grocery_category_audit_read on public.grocery_product_category_audit
  for select to authenticated using (
    (select public.org_member_can_write_module(organization_id, 'stock')
      and public.org_member_role_in(organization_id, array['owner','manager','data_entry','cashier']))
    or (select public.org_member_role_in(organization_id, array['owner']))
  );

create function public.audit_grocery_product_category_change()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if old.sector_id = 'grocery' and new.sector_id = 'grocery'
     and old.category is distinct from new.category then
    insert into public.grocery_product_category_audit
      (organization_id, product_id, previous_category, next_category, event_type, actor_id)
    values (new.organization_id, new.id, old.category, new.category, 'changed', auth.uid());
  end if;
  return new;
end;
$$;
revoke all on function public.audit_grocery_product_category_change() from public, anon, authenticated;
create trigger audit_grocery_product_category_change
  after update of category on public.products_base
  for each row execute function public.audit_grocery_product_category_change();

create function public.review_grocery_product_category(
  p_organization_id uuid, p_product_id text, p_expected_category text,
  p_suggested_category text, p_decision text
) returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_product public.products_base%rowtype;
begin
  if auth.uid() is null
     or not public.org_member_can_write_module(p_organization_id, 'stock')
     or not public.org_member_role_in(p_organization_id, array['owner','manager','data_entry','cashier']) then
    raise exception 'Permission denied for category review' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approve', 'reject')
     or p_suggested_category is null or p_suggested_category not in (
       'Soya & Dry Foods', 'Sauces & Condiments', 'Water & Soft Drinks',
       'Milk & Dairy', 'Biscuits & Crackers', 'Household Electrical', 'Stationery'
     ) then
    raise exception 'Invalid category review decision' using errcode = '22023';
  end if;
  select * into v_product from public.products_base
    where id = p_product_id and organization_id = p_organization_id for update;
  if not found or v_product.sector_id <> 'grocery' or not v_product.active then
    raise exception 'Product not found or unavailable' using errcode = '42501';
  end if;
  if v_product.category is distinct from p_expected_category then
    raise exception 'Category changed since review. Refresh and try again.' using errcode = '40001';
  end if;
  if v_product.category is not distinct from p_suggested_category then
    raise exception 'Category already matches' using errcode = '22023';
  end if;
  if p_decision = 'reject' then
    insert into public.grocery_product_category_audit
      (organization_id, product_id, previous_category, next_category, event_type, actor_id)
    values (p_organization_id, p_product_id, p_expected_category, p_suggested_category, 'rejected', auth.uid())
    on conflict do nothing;
  else
    update public.products_base set category = p_suggested_category, updated_at = now()
      where id = p_product_id and organization_id = p_organization_id;
  end if;
end;
$$;
revoke all on function public.review_grocery_product_category(uuid, text, text, text, text) from public, anon;
grant execute on function public.review_grocery_product_category(uuid, text, text, text, text) to authenticated;
