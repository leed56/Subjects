-- Keep existing owner and tenant policies in force while enforcing expiry on
-- writes that do not use the stock/sales module policies. Reads remain available.
drop policy if exists expenses_require_write_insert on public.expenses;
create policy expenses_require_write_insert on public.expenses as restrictive
  for insert to authenticated with check (public.org_can_write(organization_id));
drop policy if exists expenses_require_write_update on public.expenses;
create policy expenses_require_write_update on public.expenses as restrictive
  for update to authenticated using (public.org_can_write(organization_id))
  with check (public.org_can_write(organization_id));
drop policy if exists expenses_require_write_delete on public.expenses;
create policy expenses_require_write_delete on public.expenses as restrictive
  for delete to authenticated using (public.org_can_write(organization_id));

drop policy if exists organizations_require_write_update on public.organizations;
create policy organizations_require_write_update on public.organizations as restrictive
  for update to authenticated using (public.org_can_write(id))
  with check (public.org_can_write(id));

-- These views contain tenant data and are intended for signed-in members.
-- They retain their existing financial masking and membership predicates.
revoke all privileges on public.job_items, public.sale_lines, public.sales,
  public.products, public.contractors, public.vehicles, public.ac_jobs,
  public.technicians from anon, public;
