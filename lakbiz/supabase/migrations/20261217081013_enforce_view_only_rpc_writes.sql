-- Enforce subscription expiry inside privileged write functions. Existing role
-- checks and transaction logic are retained. These functions are called by
-- authenticated clients and can bypass table RLS as SECURITY DEFINER.
-- Requires org_member_can_write() and the subscription-expiry migration.

create or replace function public.add_textile_import_roll(p_organization_id uuid,p_shipment_id uuid,p_roll_id uuid,p_supplier_value_lkr numeric)
returns void language plpgsql security definer set search_path=public as $$ declare v_roll public.textile_rolls%rowtype; begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if;
 if not public.org_member_role_in(p_organization_id,array['owner','manager']) then raise exception 'Permission denied for import allocation' using errcode='42501'; end if;
 select * into v_roll from public.textile_rolls where id=p_roll_id and organization_id=p_organization_id; if not found then raise exception 'Roll not found'; end if;
 insert into public.textile_import_rolls(organization_id,shipment_id,roll_id,supplier_value_lkr,weight_kg) values(p_organization_id,p_shipment_id,p_roll_id,p_supplier_value_lkr,coalesce(v_roll.weight_kg,0)); end $$;
revoke all on function public.add_textile_import_roll(uuid, uuid, uuid, numeric) from public, anon;
grant execute on function public.add_textile_import_roll(uuid, uuid, uuid, numeric) to authenticated;

create or replace function public.add_textile_supplier_price(p_organization_id uuid,p_supplier_id text,p_product_id text,p_currency text,p_unit_price numeric,p_fx_rate_lkr numeric,p_min_quantity numeric,p_lead_time_days integer,p_valid_until date,p_reference text)
returns uuid language plpgsql security definer set search_path=public as $$ declare v_id uuid; begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if;
 if not public.org_member_role_in(p_organization_id,array['owner','manager']) then raise exception 'Permission denied for supplier pricing' using errcode='42501'; end if;
 insert into public.textile_supplier_prices(organization_id,supplier_id,product_id,currency,unit_price,fx_rate_lkr,min_quantity,lead_time_days,valid_until,reference) values(p_organization_id,p_supplier_id,p_product_id,upper(btrim(p_currency)),p_unit_price,p_fx_rate_lkr,p_min_quantity,p_lead_time_days,p_valid_until,nullif(btrim(p_reference),'')) returning id into v_id; return v_id; end $$;
revoke all on function public.add_textile_supplier_price(uuid, text, text, text, numeric, numeric, numeric, integer, date, text) from public, anon;
grant execute on function public.add_textile_supplier_price(uuid, text, text, text, numeric, numeric, numeric, integer, date, text) to authenticated;

create or replace function public.allocate_textile_customer_payment(p_organization_id uuid,p_customer_payment_id text)
returns numeric language plpgsql security definer set search_path=public as $$
declare v_payment public.customer_payments%rowtype; v_rec public.textile_receivables%rowtype; v_remaining numeric; v_apply numeric; v_total numeric:=0; v_policy public.textile_commission_policies%rowtype; v_salesperson uuid;
begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if;
 if not public.org_member_role_in(p_organization_id,array['owner','manager']) then raise exception 'Permission denied for payment allocation' using errcode='42501'; end if;
 select * into v_payment from public.customer_payments where id=p_customer_payment_id and organization_id=p_organization_id for update;
 if not found then raise exception 'Customer payment not found'; end if;
 select v_payment.amount-coalesce(sum(amount),0) into v_remaining from public.textile_receivable_allocations where customer_payment_id=v_payment.id;
 for v_rec in select * from public.textile_receivables where organization_id=p_organization_id and customer_id=v_payment.customer_id and status in('open','part_paid') order by due_date,invoice_date for update loop
  exit when v_remaining<=0.005; v_apply:=least(v_remaining,v_rec.outstanding_amount);
  insert into public.textile_receivable_allocations(organization_id,receivable_id,customer_payment_id,amount) values(p_organization_id,v_rec.id,v_payment.id,v_apply) on conflict do nothing;
  if found then update public.textile_receivables set outstanding_amount=outstanding_amount-v_apply,status=case when outstanding_amount-v_apply<=0.005 then 'paid' else 'part_paid' end where id=v_rec.id; v_remaining:=v_remaining-v_apply;v_total:=v_total+v_apply;
   select created_by into v_salesperson from public.textile_sale_allocations where sale_id=v_rec.sale_id limit 1;
   select * into v_policy from public.textile_commission_policies where organization_id=p_organization_id and salesperson_user_id=v_salesperson and basis='collected_revenue' and active and effective_from<=v_payment.payment_date::date order by effective_from desc limit 1;
   if found then insert into public.textile_commission_entries(organization_id,policy_id,salesperson_user_id,sale_id,evidence_type,evidence_id,eligible_base,commission_amount) values(p_organization_id,v_policy.id,v_salesperson,v_rec.sale_id,'customer_payment',v_payment.id,v_apply,round(v_apply*v_policy.rate_percent/100,2)) on conflict do nothing; end if;
  end if;
 end loop; return v_total;
end $$;
revoke all on function public.allocate_textile_customer_payment(uuid, text) from public, anon;
grant execute on function public.allocate_textile_customer_payment(uuid, text) to authenticated;

create or replace function public.apply_sale_return_exchange(
  p_organization_id uuid,
  p_return_id uuid,
  p_settlement_id uuid,
  p_replacement_sale_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_return record;
  v_note record;
  v_original record;
  v_replacement record;
  v_customer record;
  v_existing record;
  v_before numeric(14,2);
  v_total numeric(14,2);
  v_remaining numeric(14,2);
  v_amount numeric(14,2);
  v_status text;
  v_all_exchange boolean;
begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if;
  if p_organization_id is null
     or p_return_id is null
     or p_settlement_id is null
     or nullif(btrim(coalesce(p_replacement_sale_id, '')), '') is null then
    raise exception 'organization, return, settlement and replacement sale are required'
      using errcode = '22023';
  end if;

  if not public.can_see_org_financials(p_organization_id) then
    raise exception 'owner approval is required for exchange credit'
      using errcode = '42501';
  end if;

  -- Network retry / double-click idempotency.
  select * into v_existing
  from public.sale_return_settlements s
  where s.id = p_settlement_id
    and s.organization_id = p_organization_id
    and s.return_id = p_return_id;

  if found then
    if v_existing.settlement_type <> 'exchange'
       or v_existing.replacement_sale_id is distinct from p_replacement_sale_id then
      raise exception 'settlement id already belongs to a different operation'
        using errcode = '23505';
    end if;

    select r.settlement_status into v_status
    from public.sale_returns r
    where r.id = p_return_id and r.organization_id = p_organization_id;

    select coalesce(sum(s.amount), 0) into v_total
    from public.sale_return_settlements s
    where s.organization_id = p_organization_id and s.return_id = p_return_id;

    select greatest(0, n.gross_credit - v_total) into v_remaining
    from public.sale_credit_notes n
    where n.organization_id = p_organization_id and n.return_id = p_return_id;

    return jsonb_build_object(
      'ok', true,
      'replayed', true,
      'settlement_id', v_existing.id,
      'settlement_status', v_status,
      'applied_amount', v_existing.amount,
      'remaining_return_credit', coalesce(v_remaining, 0),
      'replacement_sale_id', v_existing.replacement_sale_id
    );
  end if;

  -- Lock the return first so exchange and normal refund settlement cannot race.
  select r.* into v_return
  from public.sale_returns r
  where r.id = p_return_id
    and r.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'return not found' using errcode = 'P0002';
  end if;

  select n.* into v_note
  from public.sale_credit_notes n
  where n.organization_id = p_organization_id
    and n.return_id = p_return_id;
  if not found then
    raise exception 'issue the credit note before creating an exchange'
      using errcode = '23514';
  end if;

  select s.id, s.customer_id, s.customer_name, s.sale_date
  into v_original
  from public.sales_base s
  where s.id = v_return.sale_id
    and s.organization_id = p_organization_id;
  if not found then
    raise exception 'original sale not found' using errcode = 'P0002';
  end if;

  if v_original.customer_id is null then
    raise exception 'safe exchange requires a customer account on the original sale'
      using errcode = '23514';
  end if;

  if p_replacement_sale_id = v_original.id then
    raise exception 'replacement sale must be a new invoice'
      using errcode = '23514';
  end if;

  select
    s.id, s.bill_no, s.customer_id, s.customer_name, s.sale_date,
    s.payment_method, s.total, s.credit_amount
  into v_replacement
  from public.sales_base s
  where s.id = p_replacement_sale_id
    and s.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'replacement sale not found' using errcode = 'P0002';
  end if;

  if v_replacement.customer_id is distinct from v_original.customer_id then
    raise exception 'replacement sale must belong to the same customer account'
      using errcode = '23514';
  end if;

  if v_replacement.payment_method <> 'credit' or coalesce(v_replacement.credit_amount, 0) <= 0 then
    raise exception 'replacement sale must be recorded as a credit sale before applying exchange credit'
      using errcode = '23514';
  end if;

  -- Do not allow an unrelated historical credit invoice to be relabelled as an
  -- exchange. The replacement sale must be issued after the credit note exists.
  if v_replacement.sale_date < v_note.issued_at then
    raise exception 'replacement sale must be created after the return credit note'
      using errcode = '23514';
  end if;

  if exists (
    select 1
    from public.sale_return_settlements s
    where s.organization_id = p_organization_id
      and s.settlement_type = 'exchange'
      and s.replacement_sale_id = p_replacement_sale_id
  ) then
    raise exception 'replacement sale already has return credit applied'
      using errcode = '23505';
  end if;

  select coalesce(sum(s.amount), 0) into v_before
  from public.sale_return_settlements s
  where s.organization_id = p_organization_id
    and s.return_id = p_return_id;

  v_remaining := round(v_note.gross_credit - v_before, 2);
  if v_remaining <= 0.005 then
    raise exception 'return credit is already fully settled'
      using errcode = '23514';
  end if;

  -- Automatically apply only what both sides can legitimately absorb:
  -- cheaper replacement -> leaves return credit open;
  -- equal replacement -> settles return exactly;
  -- dearer replacement -> leaves the price difference as normal receivable.
  v_amount := round(least(v_remaining, v_replacement.credit_amount), 2);
  if v_amount <= 0 then
    raise exception 'no exchange credit can be applied to this replacement sale'
      using errcode = '23514';
  end if;

  select c.* into v_customer
  from public.customers c
  where c.id = v_original.customer_id
    and c.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'customer account not found' using errcode = 'P0002';
  end if;

  -- The new CREDIT sale must still have enough receivable outstanding to absorb
  -- the exchange. This also stops negative/global customer balances.
  if v_amount > v_customer.credit_balance + 0.005 then
    raise exception 'customer outstanding balance is lower than the exchange credit; reconcile recent payments first'
      using errcode = '23514';
  end if;

  update public.customers
  set credit_balance = greatest(0, credit_balance - v_amount),
      updated_at = now()
  where id = v_customer.id and organization_id = p_organization_id;

  insert into public.sale_return_settlements (
    id, organization_id, return_id, credit_note_id,
    settlement_type, amount, replacement_sale_id, note, created_by
  ) values (
    p_settlement_id, p_organization_id, p_return_id, v_note.id,
    'exchange', v_amount, p_replacement_sale_id,
    'Exchange credit applied to replacement bill ' || coalesce(v_replacement.bill_no, v_replacement.id),
    auth.uid()
  );

  select
    coalesce(sum(s.amount), 0),
    coalesce(bool_and(s.settlement_type = 'exchange'), false)
  into v_total, v_all_exchange
  from public.sale_return_settlements s
  where s.organization_id = p_organization_id
    and s.return_id = p_return_id;

  v_remaining := greatest(0, round(v_note.gross_credit - v_total, 2));
  if v_remaining > 0.005 then
    v_status := 'partial';
  elsif v_all_exchange then
    v_status := 'exchange';
  else
    v_status := 'settled_mixed';
  end if;

  update public.sale_returns
  set settlement_status = v_status,
      settled_at = case when v_remaining <= 0.005 then now() else null end
  where id = p_return_id and organization_id = p_organization_id;

  -- Exchange changes the AppData-backed customer receivable. Force other
  -- devices to pull the authoritative snapshot before any older push.
  update public.organizations
  set sync_generation = sync_generation + 1
  where id = p_organization_id;

  return jsonb_build_object(
    'ok', true,
    'replayed', false,
    'settlement_id', p_settlement_id,
    'settlement_status', v_status,
    'applied_amount', v_amount,
    'remaining_return_credit', v_remaining,
    'replacement_sale_id', p_replacement_sale_id,
    'replacement_bill_no', v_replacement.bill_no,
    'replacement_credit_difference', greatest(0, round(v_replacement.credit_amount - v_amount, 2))
  );
end;
$$;
revoke all on function public.apply_sale_return_exchange(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.apply_sale_return_exchange(uuid, uuid, uuid, text) to authenticated;

create or replace function public.approve_textile_margin_commission(p_organization_id uuid,p_sale_id text,p_approved_margin numeric)
returns void language plpgsql security definer set search_path=public as $$ declare v_user uuid;v_policy public.textile_commission_policies%rowtype; begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if;
 if not public.org_member_role_in(p_organization_id,array['owner']) then raise exception 'Owner approval required' using errcode='42501'; end if;
 select created_by into v_user from public.textile_sale_allocations where organization_id=p_organization_id and sale_id=p_sale_id limit 1; if v_user is null then raise exception 'Textile sale not found'; end if;
 select * into v_policy from public.textile_commission_policies where organization_id=p_organization_id and salesperson_user_id=v_user and basis='approved_margin' and active order by effective_from desc limit 1; if not found then raise exception 'No active approved-margin policy'; end if;
 insert into public.textile_commission_entries(organization_id,policy_id,salesperson_user_id,sale_id,evidence_type,evidence_id,eligible_base,commission_amount,status,approved_by) values(p_organization_id,v_policy.id,v_user,p_sale_id,'owner_margin_approval',p_sale_id,p_approved_margin,round(p_approved_margin*v_policy.rate_percent/100,2),'approved',auth.uid()) on conflict do nothing; end $$;
revoke all on function public.approve_textile_margin_commission(uuid, text, numeric) from public, anon;
grant execute on function public.approve_textile_margin_commission(uuid, text, numeric) to authenticated;

create or replace function public.capture_textile_audit_snapshot(p_organization_id uuid,p_from date,p_to date)
returns uuid language plpgsql security definer set search_path=public as $$declare v_id uuid;v_payload jsonb;begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if;
 if not public.org_member_role_in(p_organization_id,array['owner']) then raise exception 'Owner access required' using errcode='42501';end if;
 v_payload:=public.get_textile_owner_intelligence(p_organization_id,p_from,p_to);
 insert into public.textile_audit_snapshots(organization_id,period_from,period_to,payload)values(p_organization_id,p_from,p_to,v_payload)returning id into v_id;return v_id;end$$;
revoke all on function public.capture_textile_audit_snapshot(uuid, date, date) from public, anon;
grant execute on function public.capture_textile_audit_snapshot(uuid, date, date) to authenticated;

create or replace function public.configure_pos_bank_route(
  p_organization_id uuid,
  p_bank_account_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if;
  if p_organization_id is null
     or nullif(btrim(coalesce(p_bank_account_id, '')), '') is null then
    raise exception 'organization and bank account are required' using errcode = '22023';
  end if;

  if not public.can_see_org_financials(p_organization_id) then
    raise exception 'owner approval is required to configure POS banking' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.bank_accounts b
    where b.id = p_bank_account_id
      and b.organization_id = p_organization_id
  ) then
    raise exception 'bank account not found for organization' using errcode = 'P0002';
  end if;

  insert into public.pos_payment_routes (
    organization_id, bank_account_id, updated_by, updated_at
  ) values (
    p_organization_id, p_bank_account_id, auth.uid(), now()
  )
  on conflict (organization_id) do update set
    bank_account_id = excluded.bank_account_id,
    updated_by = excluded.updated_by,
    updated_at = now();

  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.configure_pos_bank_route(uuid, text) from public, anon;
grant execute on function public.configure_pos_bank_route(uuid, text) to authenticated;

create or replace function public.create_textile_import_shipment(p_organization_id uuid,p_shipment_id uuid,p_shipment_no text,p_container_no text,p_supplier_id text,p_origin_country text,p_currency text,p_fx_rate numeric,p_freight numeric,p_duty numeric,p_insurance numeric,p_port numeric,p_handling numeric,p_eta date)
returns void language plpgsql security definer set search_path=public as $$ begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if;
 if not public.org_member_role_in(p_organization_id,array['owner','manager']) then raise exception 'Permission denied for imports' using errcode='42501'; end if;
 insert into public.textile_import_shipments(id,organization_id,shipment_no,container_no,supplier_id,origin_country,currency,fx_rate_lkr,freight_lkr,duty_lkr,insurance_lkr,port_lkr,handling_lkr,eta) values(p_shipment_id,p_organization_id,btrim(p_shipment_no),nullif(btrim(p_container_no),''),p_supplier_id,nullif(btrim(p_origin_country),''),upper(btrim(p_currency)),p_fx_rate,p_freight,p_duty,p_insurance,p_port,p_handling,p_eta); end $$;
revoke all on function public.create_textile_import_shipment(uuid, uuid, text, text, text, text, text, numeric, numeric, numeric, numeric, numeric, numeric, date) from public, anon;
grant execute on function public.create_textile_import_shipment(uuid, uuid, text, text, text, text, text, numeric, numeric, numeric, numeric, numeric, numeric, date) to authenticated;

create or replace function public.finalize_textile_import_cost(p_organization_id uuid,p_shipment_id uuid)
returns numeric language plpgsql security definer set search_path=public as $$
declare v_ship public.textile_import_shipments%rowtype; v_line public.textile_import_rolls%rowtype; v_value_total numeric;v_weight_total numeric;v_qty_total numeric;v_qty numeric;v_extra numeric;v_total numeric:=0;
begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if;
 if not public.org_member_role_in(p_organization_id,array['owner']) then raise exception 'Owner approval required for landed cost' using errcode='42501'; end if;
 select * into v_ship from public.textile_import_shipments where id=p_shipment_id and organization_id=p_organization_id for update; if not found or v_ship.status in('costed','cancelled') then raise exception 'Shipment unavailable for costing'; end if;
 select coalesce(sum(i.supplier_value_lkr),0),coalesce(sum(i.weight_kg),0),coalesce(sum(r.received_length),0) into v_value_total,v_weight_total,v_qty_total from public.textile_import_rolls i join public.textile_rolls r on r.id=i.roll_id where i.shipment_id=p_shipment_id;
 if v_value_total<=0 or v_qty_total<=0 then raise exception 'Import rolls and supplier values are required'; end if;
 for v_line in select * from public.textile_import_rolls where shipment_id=p_shipment_id for update loop
  select received_length into v_qty from public.textile_rolls where id=v_line.roll_id;
  v_extra:=round((v_ship.duty_lkr+v_ship.insurance_lkr)*(v_line.supplier_value_lkr/v_value_total)+v_ship.freight_lkr*(case when v_weight_total>0 then v_line.weight_kg/v_weight_total else v_qty/v_qty_total end)+(v_ship.port_lkr+v_ship.handling_lkr)*(v_qty/v_qty_total),2);
  update public.textile_import_rolls set allocated_landed_cost=v_extra where id=v_line.id;
  insert into public.textile_roll_costs(roll_id,organization_id,unit_cost,landed_unit_cost) values(v_line.roll_id,p_organization_id,round(v_line.supplier_value_lkr/v_qty,4),round((v_line.supplier_value_lkr+v_extra)/v_qty,4)) on conflict(roll_id) do update set unit_cost=excluded.unit_cost,landed_unit_cost=excluded.landed_unit_cost,updated_at=now(); v_total:=v_total+v_extra;
 end loop; update public.textile_import_shipments set status='costed',costed_at=now() where id=p_shipment_id; return v_total;
end $$;
revoke all on function public.finalize_textile_import_cost(uuid, uuid) from public, anon;
grant execute on function public.finalize_textile_import_cost(uuid, uuid) to authenticated;

create or replace function public.issue_sale_return_credit_note(
  p_organization_id uuid,
  p_return_id uuid,
  p_credit_note_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_return record;
  v_existing record;
  v_note_no text;
  v_net numeric(14,2);
begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if;
  if p_organization_id is null or p_return_id is null or p_credit_note_id is null then
    raise exception 'organization, return and credit note id are required' using errcode = '22023';
  end if;

  if not public.can_see_org_financials(p_organization_id) then
    raise exception 'owner approval is required for credit notes' using errcode = '42501';
  end if;

  -- Idempotency by the business object: a return may have only one note.
  select * into v_existing
  from public.sale_credit_notes n
  where n.organization_id = p_organization_id
    and n.return_id = p_return_id;
  if found then
    return jsonb_build_object(
      'ok', true,
      'replayed', true,
      'credit_note_id', v_existing.id,
      'credit_note_no', v_existing.credit_note_no,
      'gross_credit', v_existing.gross_credit,
      'output_vat_reversal', v_existing.output_vat_reversal,
      'net_revenue_reversal', v_existing.net_revenue_reversal,
      'issued_at', v_existing.issued_at
    );
  end if;

  select r.* into v_return
  from public.sale_returns r
  where r.id = p_return_id
    and r.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'return not found' using errcode = 'P0002';
  end if;

  if v_return.merchandise_value <= 0 then
    raise exception 'return has no financial value' using errcode = '23514';
  end if;

  v_net := greatest(0, round(v_return.merchandise_value - v_return.output_vat_reversal, 2));
  v_note_no := 'CRN-' || upper(substr(replace(p_credit_note_id::text, '-', ''), 1, 8));

  insert into public.sale_credit_notes (
    id, organization_id, credit_note_no, return_id, sale_id,
    gross_credit, output_vat_reversal, net_revenue_reversal, created_by
  ) values (
    p_credit_note_id, p_organization_id, v_note_no, p_return_id, v_return.sale_id,
    v_return.merchandise_value, v_return.output_vat_reversal, v_net, auth.uid()
  );

  return jsonb_build_object(
    'ok', true,
    'replayed', false,
    'credit_note_id', p_credit_note_id,
    'credit_note_no', v_note_no,
    'gross_credit', v_return.merchandise_value,
    'output_vat_reversal', v_return.output_vat_reversal,
    'net_revenue_reversal', v_net,
    'issued_at', now()
  );
end;
$$;
revoke all on function public.issue_sale_return_credit_note(uuid, uuid, uuid) from public, anon;
grant execute on function public.issue_sale_return_credit_note(uuid, uuid, uuid) to authenticated;

create or replace function public.record_textile_collection_action(p_organization_id uuid,p_customer_id text,p_action_type text,p_note text,p_promise_date date default null,p_promise_amount numeric default null)
returns uuid language plpgsql security definer set search_path=public as $$ declare v_id uuid;
begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if; if not public.org_member_role_in(p_organization_id,array['owner','manager']) or nullif(btrim(p_note),'') is null then raise exception 'Permission and note are required' using errcode='42501'; end if;
 insert into public.textile_collection_actions(organization_id,customer_id,action_type,note,promise_date,promise_amount) values(p_organization_id,p_customer_id,p_action_type,btrim(p_note),p_promise_date,p_promise_amount) returning id into v_id; return v_id; end $$;
revoke all on function public.record_textile_collection_action(uuid, text, text, text, date, numeric) from public, anon;
grant execute on function public.record_textile_collection_action(uuid, text, text, text, date, numeric) to authenticated;

create or replace function public.set_textile_commission_policy(p_organization_id uuid,p_salesperson_user_id uuid,p_basis text,p_rate numeric,p_effective_from date)
returns uuid language plpgsql security definer set search_path=public as $$ declare v_id uuid; begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if;
 if not public.org_member_role_in(p_organization_id,array['owner']) then raise exception 'Owner approval required for commission policy' using errcode='42501'; end if;
 if p_basis not in('collected_revenue','approved_margin') or p_rate<0 or p_rate>100 then raise exception 'Invalid commission policy'; end if;
 update public.textile_commission_policies set active=false where organization_id=p_organization_id and salesperson_user_id=p_salesperson_user_id and basis=p_basis and active;
 insert into public.textile_commission_policies(organization_id,salesperson_user_id,basis,rate_percent,effective_from) values(p_organization_id,p_salesperson_user_id,p_basis,p_rate,p_effective_from) returning id into v_id; return v_id; end $$;
revoke all on function public.set_textile_commission_policy(uuid, uuid, text, numeric, date) from public, anon;
grant execute on function public.set_textile_commission_policy(uuid, uuid, text, numeric, date) to authenticated;

create or replace function public.settle_sale_return_credit(
  p_organization_id uuid,
  p_return_id uuid,
  p_settlement_id uuid,
  p_settlement_type text,
  p_amount numeric,
  p_bank_account_id text default null,
  p_external_method text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_return record;
  v_note record;
  v_sale record;
  v_existing record;
  v_customer record;
  v_bank record;
  v_amount numeric(14,2);
  v_before numeric(14,2);
  v_total numeric(14,2);
  v_gross_credit numeric(14,2);
  v_remaining numeric(14,2);
  v_status text;
  v_all_receivable boolean;
  v_all_refund boolean;
begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if;
  if p_organization_id is null or p_return_id is null or p_settlement_id is null then
    raise exception 'organization, return and settlement id are required' using errcode = '22023';
  end if;
  if not public.can_see_org_financials(p_organization_id) then
    raise exception 'owner approval is required for return settlement' using errcode = '42501';
  end if;
  if p_settlement_type is null
     or p_settlement_type not in ('receivable_reduction', 'bank_refund', 'external_refund') then
    raise exception 'invalid settlement type' using errcode = '22023';
  end if;

  v_amount := round(coalesce(p_amount, 0), 2);
  if v_amount <= 0 then
    raise exception 'settlement amount must be positive' using errcode = '22023';
  end if;

  select * into v_existing
  from public.sale_return_settlements s
  where s.id = p_settlement_id
    and s.organization_id = p_organization_id
    and s.return_id = p_return_id;
  if found then
    select r.settlement_status into v_status
    from public.sale_returns r
    where r.id = p_return_id and r.organization_id = p_organization_id;

    select coalesce(sum(s.amount), 0) into v_total
    from public.sale_return_settlements s
    where s.organization_id = p_organization_id and s.return_id = p_return_id;

    select n.gross_credit into v_gross_credit
    from public.sale_credit_notes n
    where n.organization_id = p_organization_id and n.return_id = p_return_id;

    return jsonb_build_object(
      'ok', true,
      'replayed', true,
      'settlement_id', v_existing.id,
      'settlement_status', v_status,
      'settled_total', v_total,
      'remaining', greatest(0, coalesce(v_gross_credit, 0) - v_total)
    );
  end if;

  select r.* into v_return
  from public.sale_returns r
  where r.id = p_return_id
    and r.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'return not found' using errcode = 'P0002';
  end if;

  select n.* into v_note
  from public.sale_credit_notes n
  where n.organization_id = p_organization_id
    and n.return_id = p_return_id;
  if not found then
    raise exception 'issue the credit note before settlement' using errcode = '23514';
  end if;

  select s.id, s.customer_id, s.customer_name into v_sale
  from public.sales_base s
  where s.id = v_return.sale_id
    and s.organization_id = p_organization_id;
  if not found then
    raise exception 'original sale not found' using errcode = 'P0002';
  end if;

  select coalesce(sum(s.amount), 0) into v_before
  from public.sale_return_settlements s
  where s.organization_id = p_organization_id
    and s.return_id = p_return_id;

  v_remaining := round(v_note.gross_credit - v_before, 2);
  if v_remaining <= 0 then
    raise exception 'return credit is already fully settled' using errcode = '23514';
  end if;
  if v_amount > v_remaining + 0.005 then
    raise exception 'settlement amount exceeds remaining return credit (%)', v_remaining using errcode = '23514';
  end if;

  if p_settlement_type = 'receivable_reduction' then
    if v_sale.customer_id is null then
      raise exception 'this sale has no customer account to reduce' using errcode = '23514';
    end if;

    select c.* into v_customer
    from public.customers c
    where c.id = v_sale.customer_id
      and c.organization_id = p_organization_id
    for update;
    if not found then
      raise exception 'customer account not found' using errcode = 'P0002';
    end if;
    if v_amount > v_customer.credit_balance + 0.005 then
      raise exception 'customer outstanding balance is only %', v_customer.credit_balance using errcode = '23514';
    end if;

    update public.customers
    set credit_balance = greatest(0, credit_balance - v_amount),
        updated_at = now()
    where id = v_customer.id and organization_id = p_organization_id;

  elsif p_settlement_type = 'bank_refund' then
    if nullif(btrim(coalesce(p_bank_account_id, '')), '') is null then
      raise exception 'bank account is required for bank refund' using errcode = '22023';
    end if;

    select b.* into v_bank
    from public.bank_accounts b
    where b.id = p_bank_account_id
      and b.organization_id = p_organization_id
    for update;
    if not found then
      raise exception 'bank account not found' using errcode = 'P0002';
    end if;

    update public.bank_accounts
    set balance = balance - v_amount,
        updated_at = now()
    where id = v_bank.id and organization_id = p_organization_id;

    insert into public.bank_transactions (
      id, organization_id, account_id, type, amount,
      description, reference, txn_date
    ) values (
      'return:' || p_settlement_id::text,
      p_organization_id,
      v_bank.id,
      'withdrawal',
      v_amount,
      'Customer return refund ' || v_return.return_no,
      v_note.credit_note_no,
      current_date
    );

  elsif p_settlement_type = 'external_refund' then
    if p_external_method is null
       or p_external_method not in ('cash', 'card', 'cheque', 'other') then
      raise exception 'external refund method is required' using errcode = '22023';
    end if;
  end if;

  insert into public.sale_return_settlements (
    id, organization_id, return_id, credit_note_id,
    settlement_type, amount, bank_account_id, external_method, note, created_by
  ) values (
    p_settlement_id, p_organization_id, p_return_id, v_note.id,
    p_settlement_type, v_amount,
    case when p_settlement_type = 'bank_refund' then p_bank_account_id else null end,
    case when p_settlement_type = 'external_refund' then p_external_method else null end,
    nullif(btrim(coalesce(p_note, '')), ''), auth.uid()
  );

  select
    coalesce(sum(s.amount), 0),
    coalesce(bool_and(s.settlement_type = 'receivable_reduction'), false),
    coalesce(bool_and(s.settlement_type in ('bank_refund', 'external_refund')), false)
  into v_total, v_all_receivable, v_all_refund
  from public.sale_return_settlements s
  where s.organization_id = p_organization_id
    and s.return_id = p_return_id;

  v_remaining := greatest(0, round(v_note.gross_credit - v_total, 2));
  if v_remaining > 0.005 then
    v_status := 'partial';
  elsif v_all_receivable then
    v_status := 'reduced_credit';
  elsif v_all_refund then
    v_status := 'settled_external';
  else
    v_status := 'settled_mixed';
  end if;

  update public.sale_returns
  set settlement_status = v_status,
      settled_at = case when v_remaining <= 0.005 then now() else null end
  where id = p_return_id and organization_id = p_organization_id;

  if p_settlement_type in ('receivable_reduction', 'bank_refund') then
    update public.organizations
    set sync_generation = sync_generation + 1
    where id = p_organization_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'replayed', false,
    'settlement_id', p_settlement_id,
    'settlement_status', v_status,
    'settled_total', v_total,
    'remaining', v_remaining
  );
end;
$$;
revoke all on function public.settle_sale_return_credit(uuid, uuid, uuid, text, numeric, text, text, text) from public, anon;
grant execute on function public.settle_sale_return_credit(uuid, uuid, uuid, text, numeric, text, text, text) to authenticated;

create or replace function public.transition_textile_cheque(p_organization_id uuid,p_cheque_id text,p_next_status text)
returns void language plpgsql security definer set search_path=public as $$
declare v_cheque public.cheques%rowtype; v_sale public.sales_base%rowtype;
begin
  if not public.org_member_can_write(p_organization_id) then
    raise exception 'Shop write access required' using errcode = '42501';
  end if;
 if not public.org_member_role_in(p_organization_id,array['owner','manager']) then raise exception 'Permission denied for cheque control' using errcode='42501'; end if;
 select * into v_cheque from public.cheques where id=p_cheque_id and organization_id=p_organization_id for update; if not found then raise exception 'Cheque not found'; end if;
 if not ((v_cheque.status='pending' and p_next_status in('deposited','bounced','returned')) or (v_cheque.status='deposited' and p_next_status in('cleared','bounced','returned'))) then raise exception 'Invalid cheque transition'; end if;
 update public.cheques set status=p_next_status,updated_at=now() where id=v_cheque.id;
 if p_next_status in('bounced','returned') and v_cheque.direction='received' and v_cheque.linked_sale_id is not null then
  select * into v_sale from public.sales_base where id=v_cheque.linked_sale_id and organization_id=p_organization_id;
  if v_sale.customer_id is null then raise exception 'Cannot create cheque recovery without a customer account'; end if;
  insert into public.textile_cheque_exceptions(organization_id,cheque_id,sale_id,customer_id,amount) values(p_organization_id,v_cheque.id,v_sale.id,v_sale.customer_id,v_cheque.amount) on conflict(cheque_id) do nothing;
  if found then update public.customers set credit_balance=credit_balance+v_cheque.amount where id=v_sale.customer_id and organization_id=p_organization_id;
   insert into public.textile_receivables(organization_id,sale_id,customer_id,original_amount,outstanding_amount,invoice_date,due_date,source) values(p_organization_id,v_sale.id,v_sale.customer_id,v_cheque.amount,v_cheque.amount,current_date,current_date,'cheque_exception') on conflict(sale_id) do update set original_amount=textile_receivables.original_amount+excluded.original_amount,outstanding_amount=textile_receivables.outstanding_amount+excluded.outstanding_amount,status='open';
  end if;
 end if;
end $$;
revoke all on function public.transition_textile_cheque(uuid, text, text) from public, anon;
grant execute on function public.transition_textile_cheque(uuid, text, text) to authenticated;
