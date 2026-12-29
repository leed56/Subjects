-- =============================================================================
-- STAGED MIGRATION DRAFT — DO NOT APPLY TO PRODUCTION WITHOUT OWNER APPROVAL
-- Multi-Branch Organization Foundation (Backward-compatible with single-shop)
-- =============================================================================

create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  code text not null,
  name text not null,
  is_head_office boolean not null default false,
  address text,
  phone text,
  invoice_prefix text not null default 'INV',
  manager_user_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code)
);

alter table public.branches enable row level security;

create policy if not exists "branches_org_select"
  on public.branches for select
  using (organization_id in (select organization_id from public.organization_members where user_id = auth.uid()));

create policy if not exists "branches_owner_write"
  on public.branches for all
  using (
    exists (
      select 1 from public.organization_members
      where user_id = auth.uid()
        and organization_id = branches.organization_id
        and role in ('owner', 'manager')
    )
  );

-- Optional nullable branch_id columns preserve zero-config single-shop records:
alter table public.sales add column if not exists branch_id uuid references public.branches(id);
alter table public.expenses add column if not exists branch_id uuid references public.branches(id);
alter table public.organization_members add column if not exists assigned_branch_ids uuid[] not null default '{}';

create index if not exists idx_sales_org_branch on public.sales (organization_id, branch_id);
create index if not exists idx_expenses_org_branch on public.expenses (organization_id, branch_id);
