-- Offline walk-in cash sales retain their occurrence time when posted.
-- Creation timestamps remain server timestamps for audit purposes.
create or replace function public.finalize_offline_cash_sale_v1(
  p_organization_id uuid,
  p_sale_id text,
  p_occurred_at timestamptz,
  p_discount numeric,
  p_lines jsonb,
  p_tenders jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
  v_bill_no text;
begin
  if p_organization_id is null or nullif(btrim(p_sale_id), '') is null then
    raise exception 'Organization and sale ID are required' using errcode = '22023';
  end if;
  if not public.org_member_can_write_module(p_organization_id, 'sales')
     or not public.org_member_role_in(p_organization_id, array['owner','manager','data_entry','cashier']) then
    raise exception 'Permission denied for sale finalization' using errcode = '42501';
  end if;

  -- This capability is specific to Pro grocery POS; the general offline module stays unchanged.
  if not exists (select 1 from public.subscriptions where organization_id = p_organization_id and plan_id = 'pro')
     or not exists (select 1 from public.organizations where id = p_organization_id and sector = 'grocery') then
    raise exception 'Offline grocery checkout is unavailable' using errcode = '42501';
  end if;

  -- Serialize retries of the same offline sale. Replays cannot alter an existing sale's date.
  perform pg_advisory_xact_lock(hashtextextended(p_sale_id, 0));
  if exists (select 1 from public.sales_base where id = p_sale_id) then
    return public.finalize_sale_with_private_tenders_v3(
      p_organization_id, p_sale_id, null, null, p_discount, p_lines, p_tenders
    );
  end if;

  if p_occurred_at is null or p_occurred_at > now() + interval '5 minutes'
     or p_occurred_at < now() - interval '7 days' then
    raise exception 'Offline sale time is outside the allowed seven-day window; review this bill' using errcode = '22023';
  end if;
  if jsonb_typeof(p_tenders) is distinct from 'array' or jsonb_array_length(p_tenders) <> 1
     or p_tenders->0->>'kind' is distinct from 'cash'
     or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) < 1 then
    raise exception 'Offline checkout supports walk-in cash sales only' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.product_inventory_profiles p
    where p.organization_id = p_organization_id
      and p.tracking_mode <> 'simple'
      and p.product_id in (select l->>'product_id' from jsonb_array_elements(p_lines) l)
  ) then
    raise exception 'Tracked inventory requires online checkout' using errcode = '23514';
  end if;

  v_result := public.finalize_sale_with_private_tenders_v3(
    p_organization_id, p_sale_id, null, null, p_discount, p_lines, p_tenders
  );
  if coalesce((v_result->>'ok')::boolean, false) and not coalesce((v_result->>'replayed')::boolean, false) then
    v_bill_no := v_result->>'bill_no';
    update public.sales_base set sale_date = p_occurred_at
      where organization_id = p_organization_id and id = p_sale_id;
    -- The original finalizer creates these logs in this transaction.
    update public.stock_logs set log_date = p_occurred_at
      where organization_id = p_organization_id and log_type = 'sale'
        and note = 'Bill ' || v_bill_no and created_at = transaction_timestamp();
  end if;
  return v_result;
end;
$$;

revoke all on function public.finalize_offline_cash_sale_v1(uuid, text, timestamptz, numeric, jsonb, jsonb) from public, anon;
grant execute on function public.finalize_offline_cash_sale_v1(uuid, text, timestamptz, numeric, jsonb, jsonb) to authenticated;
comment on function public.finalize_offline_cash_sale_v1(uuid, text, timestamptz, numeric, jsonb, jsonb) is
  'Posts a walk-in cash sale using the existing atomic finalizer, preserving its occurrence time and idempotent replay.';
