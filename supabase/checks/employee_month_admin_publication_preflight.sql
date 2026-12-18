-- Read-only preflight for 20261217001300_employee_month_admin_publication.sql.
begin read only;
select to_regprocedure('public.period_recognition_publish(text,date,uuid,text)') as publish_rpc,
       to_regprocedure('eba_private.hub_is_active()') as executive_gate,
       to_regclass('public.staff_memberships') as memberships;
select case when to_regprocedure('public.period_recognition_publish(text,date,uuid,text)') is null then null
 else pg_get_functiondef('public.period_recognition_publish(text,date,uuid,text)'::regprocedure) end as current_publish_definition;
rollback;
