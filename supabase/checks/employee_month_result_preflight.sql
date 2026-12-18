-- Read-only preflight for 20261217001100_employee_month_result_visibility.sql.
begin read only;
select to_regclass('public.period_recognition_results') as results,
       to_regclass('public.staff_memberships') as memberships,
       to_regclass('auth.users') as auth_users,
       to_regclass('public.period_recognition_nominations') as nominations,
       to_regclass('public.period_recognition_reviews') as reviews,
       to_regprocedure('public.period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text,date,date,text,text)') as nominate_rpc,
       to_regprocedure('eba_private.hod_dashboard_member(uuid)') as hod_gate,
       to_regprocedure('eba_private.employee_recognition_member()') as employee_gate;
select table_name,column_name,data_type from information_schema.columns
where (table_schema,table_name) in (('public','period_recognition_results'),('public','staff_memberships'),('auth','users'))
order by table_schema,table_name,ordinal_position;
select policyname,cmd,permissive,qual from pg_policies
where schemaname='public' and tablename in('period_recognition_results','period_recognition_nominations','period_recognition_reviews') order by tablename,policyname;
rollback;
