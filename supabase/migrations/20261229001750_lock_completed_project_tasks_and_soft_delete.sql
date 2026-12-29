begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

-- A tombstone retains ownership, original status, request idempotency and
-- completion evidence, but removes the task from operational lists/workers.
alter table public.employee_project_tasks
  add column deleted_at timestamptz,
  add column deleted_by uuid references auth.users(id),
  add constraint employee_project_task_deletion_record check (
    (deleted_at is null and deleted_by is null) or
    (deleted_at is not null and deleted_by=assigned_by and deleted_by is not null)
  );

-- Exact, single-occurrence source edits: retain all unrelated live guards and ACLs.
do $patch$
declare r record; src text; occurrences integer;
begin
  for r in select * from (values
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
  ) as changes(signature, old_fragment, new_fragment) loop
    select replace(replace(pg_get_functiondef(to_regprocedure(r.signature)),E'\r\n',E'\n'),E'\r',E'\n') into src;
    occurrences := (length(src)-length(replace(src,r.old_fragment,'')))/length(r.old_fragment);
    if occurrences is distinct from 1 then
      raise exception 'Unexpected reviewed definition: % (matches %)',r.signature,occurrences;
    end if;
    execute replace(src,r.old_fragment,r.new_fragment);
  end loop;
end $patch$;

-- Both roles and assignment are checked against live records. Employees
-- can delete only tasks they created for themselves; managers may cancel
-- their own assignments, including those of former staff, but no one
-- gains deletion rights over tasks assigned by another person.
create function eba_private.employee_project_task_delete(p_task uuid,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid(); actor_role text; task public.employee_project_tasks;
begin
  if p_task is null or p_expected_version is null or p_expected_version<1 then
    raise exception 'Current task version required';
  end if;
  select m.role::text into actor_role from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=person and m.status='active' and m.role in('ceo','admin','hod','staff')
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
    for share of m,u;
  if not found or not eba_private.employee_project_actor(person) then
    raise insufficient_privilege using message='Active verified company membership required';
  end if;
  select * into task from public.employee_project_tasks where id=p_task and assigned_by=person for update;
  if not found or (actor_role='staff' and task.assignee_user_id is distinct from person) then
    raise insufficient_privilege using message='Only the authorized task assigner can delete this task';
  end if;
  if task.deleted_at is not null and task.version=p_expected_version+1 then
    return jsonb_build_object('task_id',task.id,'deleted',true);
  end if;
  if task.version is distinct from p_expected_version or task.deleted_at is not null then
    raise serialization_failure using message='Task changed; refresh before deleting';
  end if;
  update public.employee_project_tasks set deleted_at=clock_timestamp(),deleted_by=person,
    version=version+1,updated_at=statement_timestamp(),deadline_reminder_revision=deadline_reminder_revision+1
    where id=task.id;
  -- Already sent reminders are retained but no longer eligible; queued
  -- workers also recheck recipient eligibility before dispatch.
  update public.task_deadline_reminders set status='cancelled',invalidated_at=clock_timestamp()
    where task_kind='employee_task' and task_id=task.id and status='scheduled';
  return jsonb_build_object('task_id',task.id,'deleted',true);
end $$;
revoke all on function eba_private.employee_project_task_delete(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function eba_private.employee_project_task_delete(uuid,integer) to authenticated;

create function public.employee_project_task_delete(p_task uuid,p_expected_version integer)
returns jsonb language sql security invoker set search_path='' as $$
  select eba_private.employee_project_task_delete(p_task,p_expected_version)
$$;
revoke all on function public.employee_project_task_delete(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.employee_project_task_delete(uuid,integer) to authenticated;

notify pgrst,'reload schema';
commit;
