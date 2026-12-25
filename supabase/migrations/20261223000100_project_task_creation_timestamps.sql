begin;

alter table public.department_plan_items
  add column if not exists created_at timestamptz;

-- Existing plan items have no item-level creation timestamp. Use the plan's
-- first available submitted_at value as the best historic approximation.
update public.department_plan_items i
set created_at = coalesce(p.submitted_at, statement_timestamp())
from public.department_plans p
where p.id = i.plan_id
  and i.created_at is null;

update public.department_plan_items set created_at=statement_timestamp() where created_at is null;
alter table public.department_plan_items alter column created_at set default statement_timestamp();
alter table public.department_plan_items alter column created_at set not null;

drop function public.employee_project_list();
create function public.employee_project_list()
returns table(task_id uuid,record_type text,title text,due_date date,status text,version integer,
  assignee_user_id uuid,assignee_name text,assignee_available boolean,assigned_by_user_id uuid,assigned_by_name text,
  is_assignee boolean,is_assigner boolean,can_update boolean,can_edit boolean,
  employee_reported_at timestamptz,hod_completed_at timestamptz,hod_completed_by uuid,created_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
declare person uuid:=auth.uid(); actor_role text;
begin
  if not eba_private.employee_project_actor(person) then raise insufficient_privilege using message='Active verified company membership required'; end if;
  select m.role::text into actor_role from public.staff_memberships m where m.user_id=person and m.status='active';
  return query
    select t.id,'department_plan'::text,t.title,t.due_date,t.status,1,t.assignee_user_id,
      coalesce(nullif(btrim(ap.display_name),''),nullif(btrim(au.raw_user_meta_data->>'full_name'),''),split_part(au.email,'@',1),'Former Employee'),true,
      t.assigned_by,coalesce(nullif(btrim(bp.display_name),''),nullif(btrim(bu.raw_user_meta_data->>'full_name'),''),split_part(bu.email,'@',1)),
      t.assignee_user_id=person,t.assigned_by=person,
      t.assignee_user_id=person and (actor_role in('ceo','admin') or (actor_role='hod' and eba_private.hod_in_department(person,p.department))
        or (actor_role='staff' and eba_private.employee_task_completion_access(t.id))),false,
      (select max(e.reported_at) from public.department_plan_item_completion_events e where e.item_id=t.id and e.employee_id=person),t.completed_at,t.completed_by,t.created_at
    from public.department_plan_items t join public.department_plans p on p.id=t.plan_id and p.status='submitted'
    left join public.connect_profiles ap on ap.user_id=t.assignee_user_id left join auth.users au on au.id=t.assignee_user_id
    left join public.connect_profiles bp on bp.user_id=t.assigned_by left join auth.users bu on bu.id=t.assigned_by
    where (t.assignee_user_id=person and (actor_role in('ceo','admin') or (actor_role='hod' and eba_private.hod_in_department(person,p.department))
      or (actor_role='staff' and eba_private.employee_task_completion_access(t.id)))) or t.assigned_by=person
    union all
    select t.id,'employee_task'::text,t.title,t.due_date,t.status,t.version,t.assignee_user_id,
      coalesce(nullif(btrim(ap.display_name),''),nullif(btrim(au.raw_user_meta_data->>'full_name'),''),split_part(au.email,'@',1),'Former Employee'),
      eba_private.employee_project_recipient(t.assignee_user_id),t.assigned_by,
      coalesce(nullif(btrim(bp.display_name),''),nullif(btrim(bu.raw_user_meta_data->>'full_name'),''),split_part(bu.email,'@',1)),
      t.assignee_user_id=person,t.assigned_by=person,t.assignee_user_id=person and eba_private.employee_project_recipient(person),
      t.assigned_by=person and (actor_role<>'staff' or t.assignee_user_id=person),
      (select max(e.reported_at) from public.employee_project_task_completion_events e where e.task_id=t.id and e.employee_id=t.assignee_user_id and e.assignment_version=t.assignment_version),
      null::timestamptz,null::uuid,t.created_at
    from public.employee_project_tasks t left join public.connect_profiles ap on ap.user_id=t.assignee_user_id left join auth.users au on au.id=t.assignee_user_id
    left join public.connect_profiles bp on bp.user_id=t.assigned_by left join auth.users bu on bu.id=t.assigned_by
    where (t.assignee_user_id=person and eba_private.employee_project_recipient(person)) or t.assigned_by=person
    order by 4 nulls last,3,1;
end $$;
alter function public.employee_project_list() owner to postgres;
revoke all on function public.employee_project_list() from public,anon;
grant execute on function public.employee_project_list() to authenticated;
grant execute on function public.employee_project_list() to service_role;

notify pgrst, 'reload schema';

commit;
