begin read only;
with changes(signature,old_fragment,new_fragment) as (values
    ($f$public.employee_project_list()$f$, $old$where (t.assignee_user_id=person and eba_private.employee_project_recipient(person)) or t.assigned_by=person$old$, $new$where t.deleted_at is null and ((t.assignee_user_id=person and eba_private.employee_project_recipient(person)) or t.assigned_by=person)$new$),
    ($f$public.employee_project_list()$f$, $old$t.assignee_user_id=person and (actor_role in('ceo','admin') or (actor_role='hod' and eba_private.hod_in_department(person,p.department))
        or (actor_role='staff' and eba_private.employee_task_completion_access(t.id))),false$old$, $new$t.status<>'completed' and t.assignee_user_id=person and (actor_role in('ceo','admin') or (actor_role='hod' and eba_private.hod_in_department(person,p.department))
        or (actor_role='staff' and eba_private.employee_task_completion_access(t.id))),false$new$),
    ($f$public.employee_project_list()$f$, $old$t.assignee_user_id=person and eba_private.employee_project_recipient(person),
      t.assigned_by=person and (actor_role<>'staff' or t.assignee_user_id=person)$old$, $new$t.status<>'completed' and t.assignee_user_id=person and eba_private.employee_project_recipient(person),
      t.status<>'completed' and t.assigned_by=person and (actor_role<>'staff' or t.assignee_user_id=person)$new$),
    ($f$public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)$f$, $old$if task.version is distinct from p_expected_version then$old$, $new$if task.deleted_at is not null or task.status='completed' then
      raise exception 'Completed or deleted tasks cannot be edited';
    end if;
    if task.version is distinct from p_expected_version then$new$),
    ($f$public.employee_project_task_status(uuid,text)$f$, $old$if not found then raise insufficient_privilege using message='Task is unavailable'; end if;$old$, $new$if not found or task.deleted_at is not null then raise insufficient_privilege using message='Task is unavailable'; end if;$new$),
    ($f$public.employee_project_task_status(uuid,text)$f$, $old$if task.assignee_user_id is distinct from person and can_reopen is not true then raise insufficient_privilege using message='This task is not assigned to you'; end if;$old$, $new$if task.assignee_user_id is distinct from person and can_reopen is not true then raise insufficient_privilege using message='This task is not assigned to you'; end if;
  if task.status='completed' and p_status<>'completed' then raise insufficient_privilege using message='Completed tasks are read-only'; end if;$new$),
    ($f$public.employee_department_plan_item_status(uuid,text)$f$, $old$select max(e.reported_at) into report_at from public.department_plan_item_completion_events e where e.item_id=p_item and e.employee_id=item.assignee_user_id;$old$, $new$if item.status='completed' and p_status<>'completed' then raise insufficient_privilege using message='Completed tasks are read-only'; end if;
  select max(e.reported_at) into report_at from public.department_plan_item_completion_events e where e.item_id=p_item and e.employee_id=item.assignee_user_id;$new$),
    ($f$public.employee_overview_open_tasks()$f$, $old$from public.employee_project_tasks t left join public.connect_profiles a on a.user_id=t.assigned_by
    left join auth.users au on au.id=t.assigned_by
    where t.assignee_user_id=person$old$, $new$from public.employee_project_tasks t left join public.connect_profiles a on a.user_id=t.assigned_by
    left join auth.users au on au.id=t.assigned_by
    where t.deleted_at is null and t.assignee_user_id=person$new$),
    ($f$eba_private.task_deadline_recipient_eligible(text,uuid,integer,uuid,date)$f$, $old$where t.id=p_task and t.assignee_user_id=p_recipient and t.status<>'completed'$old$, $new$where t.deleted_at is null and t.id=p_task and t.assignee_user_id=p_recipient and t.status<>'completed'$new$),
    ($f$eba_private.workflow_event_recipient_current(bigint,uuid)$f$, $old$where t.id=e.record_id and t.assignee_user_id=p_person and t.assignment_version=e.revision$old$, $new$where t.deleted_at is null and t.id=e.record_id and t.assignee_user_id=p_person and t.assignment_version=e.revision$new$),
    ($f$eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)$f$, $old$select 1 from public.employee_project_task_completion_events e where e.id=n.employee_task_completion_event_id and e.employee_id<>p_person$old$, $new$select 1 from public.employee_project_task_completion_events e join public.employee_project_tasks t on t.id=e.task_id and t.deleted_at is null where e.id=n.employee_task_completion_event_id and e.employee_id<>p_person$new$),
    ($f$public.staff_access_deactivate(uuid,jsonb)$f$, $old$from public.employee_project_tasks t where t.assignee_user_id=v_target and t.status<>'completed'$old$, $new$from public.employee_project_tasks t where t.deleted_at is null and t.assignee_user_id=v_target and t.status<>'completed'$new$),
    ($f$public.staff_access_deactivation_impact(uuid,uuid)$f$, $old$from public.employee_project_tasks t
      where (t.assignee_user_id=p_target or t.assigned_by=p_target) and t.status<>'completed'$old$, $new$from public.employee_project_tasks t
      where t.deleted_at is null and (t.assignee_user_id=p_target or t.assigned_by=p_target) and t.status<>'completed'$new$),
    ($f$public.staff_access_deactivation_impact(uuid,uuid)$f$, $old$from public.employee_project_tasks t where (t.assignee_user_id=p_target or t.assigned_by=p_target)$old$, $new$from public.employee_project_tasks t where t.deleted_at is null and (t.assignee_user_id=p_target or t.assigned_by=p_target)$new$),
    ($f$public.notification_task_completion_targets(bigint[])$f$, $old$format('/dashboard/projects?tab=%s#task-%s',case when t.assigned_by=person then 'my-tasks' else 'assigned-to-me' end,t.id)$old$, $new$case when t.deleted_at is not null then '/dashboard/projects' else format('/dashboard/projects?tab=%s#task-%s',case when t.assigned_by=person then 'my-tasks' else 'assigned-to-me' end,t.id) end$new$)
), definitions as (
 select signature,old_fragment,replace(replace(pg_get_functiondef(to_regprocedure(signature)),E'\r\n',E'\n'),E'\r',E'\n') src from changes
)
select signature, (length(src)-length(replace(src,old_fragment,'')))/length(old_fragment)=1 as exact_fragment_match
from definitions;
select to_regprocedure('public.employee_project_task_delete(uuid,integer)') is null as delete_rpc_absent,
  not exists(select 1 from information_schema.columns where table_schema='public' and table_name='employee_project_tasks' and column_name in ('deleted_at','deleted_by')) as tombstone_absent,
  not has_table_privilege('authenticated','public.employee_project_tasks','SELECT,INSERT,UPDATE,DELETE') as direct_task_access_absent,
  has_schema_privilege('authenticated','eba_private','USAGE') as private_schema_usage;
rollback;
