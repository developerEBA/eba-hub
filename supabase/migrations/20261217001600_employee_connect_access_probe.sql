begin;
do $$ begin
 if to_regclass('public.staff_memberships') is null
   or to_regprocedure('eba_private.connect_is_active(uuid)') is null
 then raise exception 'Employee Connect access prerequisites are missing; apply and verify Employee Connect first'; end if;
end $$;

create or replace function public.employee_connect_access()
returns boolean language sql stable security invoker set search_path=''
as $$ select eba_private.connect_is_active((select auth.uid())) and exists(
 select 1 from public.staff_memberships m where m.user_id=(select auth.uid()) and m.role='staff' and m.status='active') $$;
revoke all on function public.employee_connect_access() from public,anon;
grant execute on function public.employee_connect_access() to authenticated;
notify pgrst,'reload schema';
commit;
