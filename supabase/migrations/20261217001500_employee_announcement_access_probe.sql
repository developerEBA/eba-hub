begin;
do $$ begin
 if to_regprocedure('eba_private.employee_announcement_member()') is null
   or to_regprocedure('eba_private.announcement_recipient_access(uuid,integer)') is null
   or to_regprocedure('public.announcement_history()') is null
 then raise exception 'Employee announcement access prerequisites are missing; apply and verify Employee announcements first'; end if;
end $$;

create or replace function public.announcement_employee_access()
returns boolean language sql stable security invoker set search_path=''
as $$ select eba_private.employee_announcement_member() $$;
revoke all on function public.announcement_employee_access() from public,anon;
grant execute on function public.announcement_employee_access() to authenticated;
notify pgrst,'reload schema';
commit;
