-- Read-only prerequisite probe for 20261217001600_employee_connect_access_probe.sql.
begin read only;
select to_regclass('public.staff_memberships') as memberships,
 to_regprocedure('eba_private.connect_is_active(uuid)') as active_connect_gate,
 to_regprocedure('public.employee_connect_access()') as access_probe;
select policyname,cmd,qual,with_check from pg_policies where schemaname='public'
 and tablename in('connect_conversations','connect_messages','connect_message_reads','hub_notifications') order by tablename,policyname;
rollback;
