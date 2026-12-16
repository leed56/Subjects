-- Additive identifier guard. Existing duplicate records are retained for review.
-- Only new or changed identifiers are checked, so unrelated edits remain possible.
create index products_base_org_normalized_sku_idx
  on public.products_base (organization_id, lower(btrim(sku)))
  where nullif(btrim(sku), '') is not null;
create index products_base_org_barcode_idx
  on public.products_base (organization_id, (btrim(custom_fields->>'barcode')))
  where nullif(btrim(custom_fields->>'barcode'), '') is not null;

create function public.guard_product_identifiers()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_sku text := nullif(lower(btrim(new.sku)), '');
  v_barcode text := nullif(btrim(new.custom_fields->>'barcode'), '');
  v_check_sku boolean := true;
  v_check_barcode boolean := true;
begin
  if tg_op = 'UPDATE' and old.organization_id = new.organization_id then
    v_check_sku := v_sku is distinct from nullif(lower(btrim(old.sku)), '');
    v_check_barcode := v_barcode is distinct from nullif(btrim(old.custom_fields->>'barcode'), '');
  end if;
  if v_check_sku and v_sku is not null then
    perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text || ':sku:' || v_sku, 0));
    if exists (select 1 from public.products_base p where p.organization_id = new.organization_id
      and p.id <> new.id and lower(btrim(p.sku)) = v_sku) then
      raise exception 'A product with this SKU already exists in this shop.' using errcode = '23505';
    end if;
  end if;
  if v_check_barcode and v_barcode is not null then
    perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text || ':barcode:' || v_barcode, 0));
    if exists (select 1 from public.products_base p where p.organization_id = new.organization_id
      and p.id <> new.id and btrim(p.custom_fields->>'barcode') = v_barcode) then
      raise exception 'A product with this barcode already exists in this shop.' using errcode = '23505';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_product_identifiers() from public, anon, authenticated;
create trigger guard_product_identifiers
  before insert or update of sku, custom_fields, organization_id on public.products_base
  for each row execute function public.guard_product_identifiers();
