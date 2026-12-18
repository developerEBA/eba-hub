-- Read-only prerequisite probe for 20261217001500_employee_announcement_access_probe.sql.
begin read only;
select to_regprocedure('eba_private.employee_announcement_member()') as employee_gate,
 to_regprocedure('eba_private.announcement_recipient_access(uuid,integer)') as recipient_gate,
 to_regprocedure('public.announcement_history()') as history_rpc,
 to_regprocedure('public.announcement_employee_access()') as access_probe;
select routine_name,grantee,privilege_type from information_schema.routine_privileges
where routine_name in('announcement_employee_access','announcement_history') order by routine_name,grantee;
rollback;
