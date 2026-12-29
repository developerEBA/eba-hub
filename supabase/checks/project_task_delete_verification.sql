begin read only;
select has_function_privilege('authenticated','public.employee_project_task_delete(uuid,integer)','EXECUTE')
 and not has_function_privilege('anon','public.employee_project_task_delete(uuid,integer)','EXECUTE')
 and not has_function_privilege('service_role','public.employee_project_task_delete(uuid,integer)','EXECUTE') as delete_acl_ok,
 not has_table_privilege('authenticated','public.employee_project_tasks','SELECT,INSERT,UPDATE,DELETE') as direct_task_access_absent;
select count(*) filter(where deleted_at is not null and deleted_by is distinct from assigned_by)=0 as deletion_audit_valid,
 count(*) filter(where deleted_at is not null) as deleted_task_count from public.employee_project_tasks;
select count(*)=0 as no_scheduled_deleted_task_reminders
from public.task_deadline_reminders r join public.employee_project_tasks t on t.id=r.task_id
where r.task_kind='employee_task' and r.status='scheduled' and t.deleted_at is not null;
rollback;
