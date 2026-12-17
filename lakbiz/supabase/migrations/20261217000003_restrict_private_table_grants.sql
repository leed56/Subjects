-- Review against the target project before applying. No rows are changed.
-- These resources contain organization data and require a signed-in member.
-- Preserve authenticated DML and the existing tenant-filtered views until
-- the legacy synchronization paths have been migrated to scoped RPCs.
revoke all privileges on table
  public.products, public.sales, public.sale_lines, public.job_items,
  public.products_base, public.sales_base, public.sale_lines_base,
  public.org_members, public.organizations, public.subscriptions, public.stock_logs
from anon, public;

-- Browser clients never need table-level truncate, references or trigger rights.
revoke truncate, references, trigger on table
  public.products, public.sales, public.sale_lines, public.job_items,
  public.products_base, public.sales_base, public.sale_lines_base,
  public.org_members, public.organizations, public.subscriptions, public.stock_logs
from authenticated;
