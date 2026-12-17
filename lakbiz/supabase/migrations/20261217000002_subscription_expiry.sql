-- Enforce the same expiry boundary on writes as the application.
-- Existing active accounts with no period end retain their current access.
create or replace function public.org_can_write(org_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.subscriptions s
    where s.organization_id = org_id
      and (
        (s.status = 'trialing' and s.trial_ends_at > now())
        or (s.status = 'active' and (s.current_period_end is null or s.current_period_end > now()))
      )
  );
$$;
