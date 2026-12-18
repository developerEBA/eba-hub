-- Read-only preflight for 20261217000800_employee_announcements.sql
select to_regclass('public.announcements') as announcements,
 to_regclass('public.announcement_revisions') as revisions,
 to_regclass('public.announcement_acknowledgements') as acknowledgements,
 to_regprocedure('eba_private.announcement_active()') as manager_gate,
 to_regprocedure('eba_private.hod_dashboard_member(uuid)') as hod_gate,
 to_regprocedure('eba_private.announcement_recipient_access(uuid,integer)') as recipient_gate,
 to_regprocedure('public.announcement_next()') as next_rpc,
 to_regprocedure('public.announcement_history()') as history_rpc,
 to_regprocedure('public.announcement_acknowledge(uuid,integer)') as acknowledge_rpc;
-- The prepared Employee migration is required for staff access. A function
-- existing by itself is not proof that the Employee gate is installed.
select to_regprocedure('eba_private.employee_announcement_member()') is not null as employee_gate_installed,
 case when to_regprocedure('eba_private.announcement_recipient_access(uuid,integer)') is null then false
   else position('employee_announcement_member' in pg_get_functiondef('eba_private.announcement_recipient_access(uuid,integer)'::regprocedure))>0 end as recipient_helper_admits_employees,
 case when to_regprocedure('public.announcement_history()') is null then false
   else position('announcement_recipient_access' in pg_get_functiondef('public.announcement_history()'::regprocedure))>0 end as history_uses_recipient_scope,
 case when to_regprocedure('public.announcement_next()') is null then false
   else position('employee_announcement_member' in pg_get_functiondef('public.announcement_next()'::regprocedure))>0 end as next_rpc_admits_employees;
select policyname,cmd,permissive,qual,with_check from pg_policies where schemaname='public'
 and tablename in ('announcements','announcement_revisions','announcement_acknowledgements','announcement_audit') order by tablename,policyname;
select proname,pg_get_functiondef(oid) from pg_proc where oid in
 ('eba_private.announcement_recipient_access(uuid,integer)'::regprocedure,'public.announcement_next()'::regprocedure,
  'public.announcement_history()'::regprocedure,'public.announcement_acknowledge(uuid,integer)'::regprocedure,
  'public.announcement_manage(text,uuid,integer,jsonb,uuid)'::regprocedure) order by proname;
