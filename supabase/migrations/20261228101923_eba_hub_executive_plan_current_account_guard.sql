-- Require current Auth eligibility for CEO/Admin reads of submitted department plans.
-- Preserve the existing JWT company-domain and active executive membership checks.
set local lock_timeout = '2s';
do $preflight$
begin
  if not exists (
    select 1
    from pg_policy p
    where p.polrelid = 'public.department_plans'::regclass
      and p.polname = 'Active CEOs and Admins can read submitted plans'
      and p.polcmd = 'r'
      and p.polpermissive
      and p.polroles = array[(select oid from pg_roles where rolname = 'authenticated')]
      and pg_get_expr(p.polqual,p.polrelid) ilike '%auth.jwt%'
      and pg_get_expr(p.polqual,p.polrelid) ilike '%staff_memberships%'
      and pg_get_expr(p.polqual,p.polrelid) not ilike '%hub_is_active%'
  ) then
    raise exception 'Executive submitted-plan policy baseline has changed; stop';
  end if;
  if not has_function_privilege('authenticated','eba_private.hub_is_active()','EXECUTE') then
    raise exception 'Current-account guard unavailable for authenticated callers';
  end if;
end
$preflight$;

alter policy "Active CEOs and Admins can read submitted plans"
on public.department_plans
using (
  status = 'submitted'
  and (select eba_private.hub_is_active())
  and lower((select auth.jwt())->>'email') ~ '^[^@]+@enibrand[.]com$'
  and exists (
    select 1
    from public.staff_memberships member
    where member.user_id = (select auth.uid())
      and member.role in ('ceo','admin')
      and member.status = 'active'
  )
);
