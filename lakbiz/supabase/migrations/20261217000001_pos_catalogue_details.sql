-- POS catalogue edits must never carry a stale stock quantity.
-- This function only changes the two explicitly requested catalogue fields.
create function public.update_pos_catalogue_details(
  p_organization_id uuid, p_product_id text, p_expected_name text,
  p_expected_price numeric, p_name text, p_price numeric
) returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_product public.products_base%rowtype;
begin
  if auth.uid() is null
     or not public.org_member_can_write_module(p_organization_id, 'stock')
     or not public.org_member_role_in(p_organization_id, array['owner','manager']) then
    raise exception 'Permission denied' using errcode = '42501';
  end if;
  if nullif(btrim(p_name), '') is null or p_price is null
     or p_price::text in ('NaN', 'Infinity', '-Infinity') or p_price <= 0 then
    raise exception 'A name and positive selling price are required' using errcode = '22023';
  end if;
  select * into v_product from public.products_base
    where organization_id = p_organization_id and id = p_product_id for update;
  if not found then raise exception 'Product not found' using errcode = 'P0002'; end if;
  if v_product.name is distinct from p_expected_name
     or v_product.sell_price is distinct from p_expected_price then
    raise exception 'Product details changed. Refresh Stock and try again.' using errcode = '40001';
  end if;
  update public.products_base set name = btrim(p_name), sell_price = round(p_price, 2), updated_at = now()
    where organization_id = p_organization_id and id = p_product_id;
end;
$$;
revoke all on function public.update_pos_catalogue_details(uuid,text,text,numeric,text,numeric) from public, anon;
grant execute on function public.update_pos_catalogue_details(uuid,text,text,numeric,text,numeric) to authenticated;

-- Grocery cashiers may use the published retail or company price. Owners and
-- managers may override it. The check runs inside the sale transaction.
create function public.guard_grocery_sale_line_price()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_product public.products_base%rowtype;
  v_customer_id text;
  v_expected numeric;
begin
  select * into v_product from public.products_base
    where organization_id = new.organization_id and id = new.product_id;
  if not found or v_product.sector_id is distinct from 'grocery' then return new; end if;
  if new.unit_price is null or new.unit_price::text in ('NaN', 'Infinity', '-Infinity') or new.unit_price <= 0 then
    raise exception 'A positive selling price is required' using errcode = '22023';
  end if;
  if auth.role() = 'service_role' then return new; end if;
  if auth.uid() is null then raise exception 'Permission denied' using errcode = '42501'; end if;
  if public.org_member_role_in(new.organization_id, array['owner','manager']) then return new; end if;
  select customer_id into v_customer_id from public.sales_base
    where organization_id = new.organization_id and id = new.sale_id;
  select cp.price into v_expected from public.customer_product_prices cp
    join public.customers c on c.id = cp.customer_id and c.organization_id = cp.organization_id
    where cp.organization_id = new.organization_id and cp.product_id = new.product_id
      and cp.customer_id = v_customer_id and c.contact_type = 'company';
  v_expected := coalesce(v_expected, v_product.sell_price);
  if round(new.unit_price, 2) is distinct from round(v_expected, 2) then
    raise exception 'Selling price changed or override is not permitted. Refresh the bill.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_grocery_sale_line_price() from public, anon, authenticated;
create trigger guard_grocery_sale_line_price
  before insert or update of unit_price, product_id, sale_id on public.sale_lines_base
  for each row execute function public.guard_grocery_sale_line_price();
