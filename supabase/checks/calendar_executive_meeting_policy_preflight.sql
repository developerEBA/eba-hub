-- Read-only inspection before applying the executive meeting-policy repair.
begin transaction read only;

select
  to_regclass('public.calendar_occurrences') as calendar_occurrences,
  to_regclass('public.staff_memberships') as staff_memberships,
  to_regprocedure('public.calendar_access()') as calendar_access,
  to_regprocedure('public.calendar_hod_create(uuid,uuid,jsonb)') as calendar_hod_create,
  to_regprocedure('public.calendar_hod_create_v1(uuid,uuid,jsonb)') as calendar_hod_create_v1;

select policyname, permissive, roles, cmd, qual
from pg_policies
where schemaname='public' and tablename='calendar_occurrences'
order by policyname;

select p.proname, pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('calendar_access','calendar_hod_create','calendar_hod_create_v1')
order by p.proname;

rollback;
