begin;

-- Reopening is a narrowly-scoped recovery operation. Current assignees retain
-- their existing status permissions; active verified assigners may only reopen
  -- completed work they assigned. HOD department scope is rechecked live.
create or replace function public.employee_project_task_status(p_task uuid,p_status text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid(); task public.employee_project_tasks; event_at timestamptz; eligible_role text; can_reopen boolean:=false;
begin
  if p_status is null or p_status not in('not_started','in_progress','blocked','completed') then raise exception 'Choose a supported task status'; end if;
  select m.role::text into eligible_role from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=person and m.role in('ceo','admin','hod','staff') and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of m,u;
  if not found then raise insufficient_privilege using message='Active verified company membership required'; end if;
  select * into task from public.employee_project_tasks where id=p_task for update;
  if not found then raise insufficient_privilege using message='Task is unavailable'; end if;
  -- Keep this expression two-valued: historical rows may have no assigner.
  -- HODs may reopen a standalone task only while they and its current
  -- assignee share a current department assignment (Employee or HOD peer).
  can_reopen:=coalesce(
    task.status='completed' and p_status='not_started'
    and task.assigned_by is not distinct from person
    and eligible_role in('ceo','admin','hod')
    and (eligible_role<>'hod' or exists(
      select 1 from public.staff_department_assignments own
      join public.staff_department_assignments recipient on recipient.department=own.department
      where own.user_id=person and recipient.user_id=task.assignee_user_id)),
    false);
  if task.assignee_user_id is distinct from person and can_reopen is not true then raise insufficient_privilege using message='This task is not assigned to you'; end if;
  select max(e.reported_at) into event_at from public.employee_project_task_completion_events e
    where e.task_id=p_task and e.employee_id=task.assignee_user_id and e.assignment_version=task.assignment_version;
  if task.status=p_status then return jsonb_build_object('task_id',p_task,'status',task.status,'version',task.version,'employee_reported_at',event_at,'changed',false); end if;
  update public.employee_project_tasks set status=p_status,version=version+1,updated_at=statement_timestamp() where id=p_task returning * into task;
  if p_status='completed' then
    insert into public.employee_project_task_completion_events(task_id,employee_id,assignment_version)
    values(p_task,person,task.assignment_version) returning reported_at into event_at;
  end if;
  return jsonb_build_object('task_id',p_task,'status',task.status,'version',task.version,'employee_reported_at',event_at,'changed',true);
end $$;
revoke all on function public.employee_project_task_status(uuid,text) from public,anon;
grant execute on function public.employee_project_task_status(uuid,text) to authenticated;

create or replace function public.employee_department_plan_item_status(p_item uuid,p_status text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid(); item public.department_plan_items; plan public.department_plans; initial_plan uuid;
  actor_role text; report_at timestamptz; assigned_department text; can_reopen boolean:=false;
begin
  if p_status is null or p_status not in('not_started','in_progress','blocked','completed') then raise exception 'Choose a supported task status'; end if;
  select m.role::text into actor_role from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=person and m.role in('ceo','admin','hod','staff') and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of m,u;
  if not found then raise insufficient_privilege using message='Active verified company membership required'; end if;
  select t.plan_id into initial_plan from public.department_plan_items t where t.id=p_item;
  if not found then raise insufficient_privilege using message='Task is unavailable'; end if;
  select p.* into plan from public.department_plans p where p.id=initial_plan for share;
  if not found or plan.status<>'submitted' then raise insufficient_privilege using message='Task is unavailable'; end if;
  select t.* into item from public.department_plan_items t where t.id=p_item for update;
  if not found or item.plan_id is distinct from initial_plan then raise insufficient_privilege using message='Task is unavailable'; end if;
  -- IS NOT DISTINCT FROM makes the assigner comparison explicit; COALESCE
  -- guarantees can_reopen is never NULL for historical completion rows.
  can_reopen:=coalesce(item.status='completed' and p_status='not_started'
    and item.assigned_by is not distinct from person and actor_role in('ceo','admin','hod'),false);
  if item.assignee_user_id is distinct from person and can_reopen is not true then raise insufficient_privilege using message='This task is not assigned to you'; end if;
  if actor_role='staff' then
    select a.department into assigned_department from public.staff_department_assignments a where a.user_id=person and a.department=plan.department for share;
    if not found then raise insufficient_privilege using message='Current department assignment required'; end if;
  elsif actor_role='hod' and eba_private.hod_in_department(person,plan.department) is not true then
    raise insufficient_privilege using message='Current department assignment required';
  end if;
  select max(e.reported_at) into report_at from public.department_plan_item_completion_events e where e.item_id=p_item and e.employee_id=item.assignee_user_id;
  if item.status=p_status then return jsonb_build_object('item_id',p_item,'status',item.status,'employee_reported_at',report_at,'changed',false); end if;
  update public.department_plan_items set status=p_status where id=p_item;
  if p_status='completed' then
    insert into public.department_plan_item_completion_events(item_id,employee_id,reported_at) values(p_item,person,clock_timestamp()) returning reported_at into report_at;
  end if;
  return jsonb_build_object('item_id',p_item,'status',p_status,'employee_reported_at',report_at,'changed',true);
end $$;
revoke all on function public.employee_department_plan_item_status(uuid,text) from public,anon;
grant execute on function public.employee_department_plan_item_status(uuid,text) to authenticated;

notify pgrst,'reload schema';
commit;
