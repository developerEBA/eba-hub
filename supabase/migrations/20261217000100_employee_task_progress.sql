begin;

-- Fail closed when the assigned-plan schema or its existing authority helpers
-- are not installed. Run the read-only task-progress preflight first.
do $$ begin
  if to_regclass('public.department_plans') is null
    or to_regclass('public.department_plan_items') is null
    or to_regclass('public.staff_memberships') is null
    or to_regclass('public.staff_department_assignments') is null
    or to_regclass('auth.users') is null
    or to_regprocedure('eba_private.hod_dashboard_member(uuid)') is null
    or to_regprocedure('eba_private.hod_in_department(uuid,text)') is null
    or to_regprocedure('public.calendar_access()') is null then
    raise exception 'Employee task-progress prerequisites are missing; run the read-only preflight first';
  end if;
  if exists (
    select 1 from (values
      ('public','department_plans','id'),('public','department_plans','department'),('public','department_plans','status'),
      ('public','department_plan_items','id'),('public','department_plan_items','plan_id'),('public','department_plan_items','status'),
      ('public','department_plan_items','assignee_user_id'),('public','department_plan_items','completed_at'),('public','department_plan_items','completed_by'),
      ('public','staff_memberships','user_id'),('public','staff_memberships','role'),('public','staff_memberships','status'),
      ('public','staff_department_assignments','user_id'),('public','staff_department_assignments','department'),
      ('auth','users','id'),('auth','users','email'),('auth','users','email_confirmed_at'),('auth','users','deleted_at'),('auth','users','banned_until')
    ) required(table_schema,table_name,column_name)
    where not exists(select 1 from information_schema.columns c
      where c.table_schema=required.table_schema and c.table_name=required.table_name and c.column_name=required.column_name)
  ) then raise exception 'Employee task-progress required columns are missing; inspect the read-only preflight'; end if;
end $$;

-- Employee reports are append-only evidence separate from the HOD-authored
-- completion fields on department_plan_items.
create table public.department_plan_item_completion_events (
  id bigint generated always as identity primary key,
  item_id uuid not null references public.department_plan_items(id) on delete cascade,
  employee_id uuid not null references auth.users(id),
  reported_at timestamptz not null default statement_timestamp(),
  event_kind text not null check (event_kind = 'employee_reported')
);
create index department_plan_item_completion_events_item_employee_idx
  on public.department_plan_item_completion_events(item_id, employee_id, reported_at desc);
alter table public.department_plan_item_completion_events enable row level security;
revoke all on public.department_plan_item_completion_events from public, anon, authenticated;
grant select(item_id,employee_id,reported_at) on public.department_plan_item_completion_events to authenticated;

-- The Employee branch uses a SECURITY DEFINER predicate because Employees do
-- not have general SELECT access to plans/items. It returns no task data.
create or replace function eba_private.employee_task_completion_access(p_item uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.department_plan_items t
    join public.department_plans p on p.id=t.plan_id and p.status='submitted'
    join public.staff_memberships m on m.user_id=(select auth.uid()) and m.role='staff' and m.status='active'
    join auth.users u on u.id=m.user_id and u.email_confirmed_at is not null and u.deleted_at is null
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$'
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
    join public.staff_department_assignments a on a.user_id=m.user_id and a.department=p.department
    where t.id=p_item and t.assignee_user_id=m.user_id
  );
$$;
revoke all on function eba_private.employee_task_completion_access(uuid) from public, anon;
grant execute on function eba_private.employee_task_completion_access(uuid) to authenticated;

-- Column-limited SELECT plus row policies make the nested history relation
-- usable for current authorized plan readers without a broad table grant.
create policy "Read task completion history in current plan scope"
  on public.department_plan_item_completion_events for select to authenticated
  using (
    (employee_id=(select auth.uid()) and eba_private.employee_task_completion_access(item_id))
    or exists(
      select 1 from public.department_plan_items t
      join public.department_plans p on p.id=t.plan_id
      where t.id=item_id and p.status='submitted'
        and eba_private.hod_dashboard_member((select auth.uid()))
        and eba_private.hod_in_department((select auth.uid()),p.department)
    )
    or (
      (select public.calendar_access())
      and exists(select 1 from public.department_plan_items t
        join public.department_plans p on p.id=t.plan_id where t.id=item_id and p.status='submitted')
    )
  );

create or replace function public.employee_my_department_tasks()
returns table(item_id uuid,title text,due_date date,status text,department text,plan_title text,
  completed_at timestamptz,completed_by uuid,employee_reported_at timestamptz)
language sql stable security definer set search_path='' as $$
  select t.id,t.title,t.due_date,t.status,p.department,p.title,t.completed_at,t.completed_by,
    (select max(e.reported_at) from public.department_plan_item_completion_events e
      where e.item_id=t.id and e.employee_id=auth.uid())
  from public.department_plan_items t join public.department_plans p on p.id=t.plan_id
  join public.staff_memberships m on m.user_id=auth.uid() and m.role='staff' and m.status='active'
  join auth.users u on u.id=m.user_id and u.email_confirmed_at is not null and u.deleted_at is null
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and (u.banned_until is null or u.banned_until<=statement_timestamp())
  join public.staff_department_assignments a on a.user_id=m.user_id and a.department=p.department
  where t.assignee_user_id=auth.uid() and p.status='submitted'
  order by t.due_date nulls last,t.id
$$;
revoke all on function public.employee_my_department_tasks() from public,anon;
grant execute on function public.employee_my_department_tasks() to authenticated;

create or replace function public.employee_department_plan_item_status(p_item uuid, p_status text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  person uuid := auth.uid();
  item public.department_plan_items;
  plan public.department_plans;
  initial_plan uuid;
  eligible uuid;
  report_at timestamptz;
begin
  if person is null then raise insufficient_privilege using message='Active employee access required'; end if;
  if p_status is null or p_status not in ('not_started','in_progress','blocked','completed') then
    raise exception 'Choose a supported task status';
  end if;

  -- Lock in the same plan -> item order as the HOD plan-save workflow, then
  -- recheck the assignee after waiting for concurrent reassignment/deletion.
  select t.plan_id into initial_plan from public.department_plan_items t where t.id=p_item;
  if not found then raise insufficient_privilege using message='Task is unavailable'; end if;
  select p.* into plan from public.department_plans p where p.id=initial_plan for share;
  if not found or plan.status<>'submitted' then raise insufficient_privilege using message='Task is unavailable'; end if;
  select t.* into item from public.department_plan_items t where t.id=p_item for update;
  if not found or item.plan_id is distinct from initial_plan or item.assignee_user_id is distinct from person then
    raise insufficient_privilege using message='This task is not assigned to you';
  end if;

  -- Share locks serialize membership deactivation and department removal with
  -- this narrow operation. Whichever transaction obtains the lock first wins.
  select m.user_id into eligible from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=person and m.role='staff' and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
  for share of m,u;
  if not found then raise insufficient_privilege using message='Active employee access required'; end if;
  select a.user_id into eligible from public.staff_department_assignments a
    where a.user_id=person and a.department=plan.department for share;
  if not found then raise insufficient_privilege using message='Current department assignment required'; end if;

  select max(e.reported_at) into report_at from public.department_plan_item_completion_events e
    where e.item_id=p_item and e.employee_id=person;
  -- A retry or simultaneous duplicate is a no-op and returns the existing
  -- employee report timestamp. The task row lock prevents duplicate events.
  if item.status=p_status then
    return jsonb_build_object('item_id',p_item,'status',item.status,'employee_reported_at',report_at,'changed',false);
  end if;

  -- Never assign completed_at/completed_by here: those remain HOD workflow evidence.
  update public.department_plan_items set status=p_status where id=p_item;
  if p_status='completed' then
    insert into public.department_plan_item_completion_events(item_id,employee_id,reported_at)
      values(p_item,person,clock_timestamp()) returning reported_at into report_at;
  end if;
  return jsonb_build_object('item_id',p_item,'status',p_status,'employee_reported_at',report_at,'changed',true);
end $$;
revoke all on function public.employee_department_plan_item_status(uuid,text) from public,anon;
grant execute on function public.employee_department_plan_item_status(uuid,text) to authenticated;

notify pgrst,'reload schema';
commit;
