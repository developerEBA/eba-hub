begin;

-- Employee Projects reuses submitted department-plan items and stores only
-- standalone assignments that have no department-plan record.
do $$ begin
  if to_regclass('public.department_plans') is null
    or to_regclass('public.department_plan_items') is null
    or to_regclass('public.staff_department_assignments') is null
    or to_regclass('public.staff_memberships') is null
    or to_regclass('public.connect_profiles') is null
    or to_regclass('auth.users') is null
    or to_regprocedure('public.hod_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') is null
    or to_regprocedure('public.employee_department_plan_item_status(uuid,text)') is null
    or to_regprocedure('eba_private.employee_task_completion_access(uuid)') is null
    or to_regclass('public.department_plan_item_completion_events') is null then
    raise exception 'Employee Projects prerequisites are missing; run the read-only preflight first';
  end if;
  if exists (
    select 1 from (values
      ('public','department_plans','id'),('public','department_plans','status'),('public','department_plans','department'),
      ('public','department_plan_items','id'),('public','department_plan_items','plan_id'),('public','department_plan_items','title'),
      ('public','department_plan_items','due_date'),('public','department_plan_items','status'),('public','department_plan_items','assignee_user_id'),
      ('public','department_plan_items','completed_at'),('public','department_plan_items','completed_by'),
      ('public','staff_memberships','user_id'),('public','staff_memberships','role'),('public','staff_memberships','status'),
      ('public','connect_profiles','user_id'),('public','connect_profiles','display_name'),
      ('auth','users','id'),('auth','users','email'),('auth','users','email_confirmed_at'),('auth','users','deleted_at'),('auth','users','banned_until')
    ) required(table_schema,table_name,column_name)
    where not exists(select 1 from information_schema.columns c
      where c.table_schema=required.table_schema and c.table_name=required.table_name and c.column_name=required.column_name)
  ) then raise exception 'Employee Projects required columns are missing; inspect the read-only preflight'; end if;
end $$;

-- New assignment changes record the actor. Historical records remain NULL
-- because their actual assigner cannot be reliably inferred from plan authorship.
alter table public.department_plan_items add column if not exists assigned_by uuid references auth.users(id);
create or replace function eba_private.capture_department_task_assigner()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.assignee_user_id is not null and (
    tg_op='INSERT' or new.assignee_user_id is distinct from old.assignee_user_id
  ) then new.assigned_by:=auth.uid(); end if;
  return new;
end $$;
revoke all on function eba_private.capture_department_task_assigner() from public,anon,authenticated;
drop trigger if exists capture_department_task_assigner on public.department_plan_items;
create trigger capture_department_task_assigner before insert or update of assignee_user_id
  on public.department_plan_items for each row execute function eba_private.capture_department_task_assigner();

create table public.employee_project_tasks(
  id uuid primary key default gen_random_uuid(),
  title text not null check(length(btrim(title)) between 1 and 160),
  due_date date,
  status text not null default 'not_started' check(status in('not_started','in_progress','blocked','completed')),
  assigned_by uuid not null references auth.users(id),
  assignee_user_id uuid not null references auth.users(id),
  assignment_version integer not null default 1 check(assignment_version>0),
  version integer not null default 1 check(version>0),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp()
);
create index employee_project_tasks_assignee_idx on public.employee_project_tasks(assignee_user_id,updated_at desc);
create index employee_project_tasks_assigner_idx on public.employee_project_tasks(assigned_by,updated_at desc);
alter table public.employee_project_tasks enable row level security;
revoke all on public.employee_project_tasks from public,anon,authenticated;

create table public.employee_project_task_requests(
  actor_id uuid not null references auth.users(id),
  request_id uuid not null,
  request_hash text not null,
  task_id uuid not null references public.employee_project_tasks(id),
  created_at timestamptz not null default statement_timestamp(),
  primary key(actor_id,request_id)
);
alter table public.employee_project_task_requests enable row level security;
revoke all on public.employee_project_task_requests from public,anon,authenticated;

create table public.employee_project_task_completion_events(
  id bigint generated always as identity primary key,
  task_id uuid not null references public.employee_project_tasks(id) on delete restrict,
  employee_id uuid not null references auth.users(id),
  assignment_version integer not null check(assignment_version>0),
  reported_at timestamptz not null default clock_timestamp()
);
create index employee_project_task_completion_events_latest_idx
  on public.employee_project_task_completion_events(task_id,employee_id,assignment_version,reported_at desc);
alter table public.employee_project_task_completion_events enable row level security;
revoke all on public.employee_project_task_completion_events from public,anon,authenticated;

create or replace function eba_private.employee_project_actor(p_user uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=p_user and m.status='active' and m.role in('ceo','admin','hod','staff')
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
  )
$$;
revoke all on function eba_private.employee_project_actor(uuid) from public,anon;

create or replace function eba_private.employee_project_recipient(p_user uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select eba_private.employee_project_actor(p_user) and exists(
    select 1 from public.staff_memberships m where m.user_id=p_user and m.role='staff' and m.status='active'
  )
$$;
revoke all on function eba_private.employee_project_recipient(uuid) from public,anon;

create or replace function public.employee_project_people()
returns table(user_id uuid,display_name text)
language sql stable security definer set search_path='' as $$
  select m.user_id,coalesce(nullif(btrim(p.display_name),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),split_part(u.email,'@',1))
  from public.staff_memberships m join auth.users u on u.id=m.user_id
  left join public.connect_profiles p on p.user_id=m.user_id
  where m.status='active' and m.role='staff'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
    and eba_private.employee_project_actor(auth.uid())
  order by 2,1
$$;
revoke all on function public.employee_project_people() from public,anon;
grant execute on function public.employee_project_people() to authenticated;

create or replace function public.employee_project_list()
returns table(task_id uuid,record_type text,title text,due_date date,status text,version integer,
  assignee_user_id uuid,assignee_name text,assignee_available boolean,assigned_by_user_id uuid,assigned_by_name text,
  is_assignee boolean,is_assigner boolean,can_update boolean,can_edit boolean,
  employee_reported_at timestamptz,hod_completed_at timestamptz,hod_completed_by uuid)
language plpgsql stable security definer set search_path='' as $$
declare person uuid:=auth.uid();
begin
  if not eba_private.employee_project_actor(person) then raise insufficient_privilege using message='Active verified company membership required'; end if;
  return query
    select t.id,'department_plan'::text,t.title,t.due_date,t.status,1,t.assignee_user_id,
      coalesce(nullif(btrim(assignee.display_name),''),nullif(btrim(assignee_user.raw_user_meta_data->>'full_name'),''),split_part(assignee_user.email,'@',1),'Former Employee'),
      true,
      t.assigned_by,coalesce(nullif(btrim(assigner.display_name),''),nullif(btrim(assigner_user.raw_user_meta_data->>'full_name'),''),split_part(assigner_user.email,'@',1)),
      t.assignee_user_id=person,t.assigned_by=person,
      t.assignee_user_id=person and m.role='staff' and eba_private.employee_task_completion_access(t.id),
      false,
      (select max(e.reported_at) from public.department_plan_item_completion_events e where e.item_id=t.id and e.employee_id=person),
      t.completed_at,t.completed_by
    from public.department_plan_items t join public.department_plans p on p.id=t.plan_id and p.status='submitted'
    join public.staff_memberships m on m.user_id=person and m.role='staff' and m.status='active'
    left join public.connect_profiles assignee on assignee.user_id=t.assignee_user_id
    left join auth.users assignee_user on assignee_user.id=t.assignee_user_id
    left join public.connect_profiles assigner on assigner.user_id=t.assigned_by
    left join auth.users assigner_user on assigner_user.id=t.assigned_by
    where (t.assignee_user_id=person and eba_private.employee_task_completion_access(t.id)) or t.assigned_by=person
    union all
    select t.id,'employee_task'::text,t.title,t.due_date,t.status,t.version,t.assignee_user_id,
      coalesce(nullif(btrim(assignee.display_name),''),nullif(btrim(assignee_user.raw_user_meta_data->>'full_name'),''),split_part(assignee_user.email,'@',1),'Former Employee'),
      eba_private.employee_project_recipient(t.assignee_user_id),
      t.assigned_by,coalesce(nullif(btrim(assigner.display_name),''),nullif(btrim(assigner_user.raw_user_meta_data->>'full_name'),''),split_part(assigner_user.email,'@',1)),
      t.assignee_user_id=person,t.assigned_by=person,
      t.assignee_user_id=person and (select m.role from public.staff_memberships m where m.user_id=person and m.status='active')='staff',
      t.assigned_by=person,
      (select max(e.reported_at) from public.employee_project_task_completion_events e
        where e.task_id=t.id and e.employee_id=t.assignee_user_id and e.assignment_version=t.assignment_version),
      null::timestamptz,null::uuid
    from public.employee_project_tasks t
    left join public.connect_profiles assignee on assignee.user_id=t.assignee_user_id
    left join auth.users assignee_user on assignee_user.id=t.assignee_user_id
    left join public.connect_profiles assigner on assigner.user_id=t.assigned_by
    left join auth.users assigner_user on assigner_user.id=t.assigned_by
    where (t.assignee_user_id=person and eba_private.employee_project_recipient(t.assignee_user_id))
      or t.assigned_by=person
    order by 4 nulls last,3,1;
end $$;
revoke all on function public.employee_project_list() from public,anon;
grant execute on function public.employee_project_list() to authenticated;

create or replace function public.employee_project_task_save(
  p_request uuid,p_task uuid,p_expected_version integer,p_title text,p_due_date date,p_assignee uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid(); task public.employee_project_tasks; prior public.employee_project_task_requests;
  request_hash text; eligible uuid;
begin
  if p_request is null or length(btrim(coalesce(p_title,''))) not between 1 and 160 or p_assignee is null then
    raise exception 'Provide a valid title and active verified Employee assignee';
  end if;
  select m.user_id into eligible from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=person and m.status='active' and m.role in('ceo','admin','hod','staff')
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of m,u;
  if not found then raise insufficient_privilege using message='Active verified company membership required'; end if;
  select m.user_id into eligible from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=p_assignee and m.status='active' and m.role='staff'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of m,u;
  if not found then raise exception 'Assignee must be an active verified Employee'; end if;
  if p_task is null then
    if p_expected_version is not null then raise exception 'Refresh before creating this task'; end if;
    request_hash:=md5(jsonb_build_object('title',btrim(p_title),'due_date',p_due_date,'assignee',p_assignee)::text);
    perform pg_advisory_xact_lock(hashtextextended(person::text||p_request::text,0));
    select * into prior from public.employee_project_task_requests where actor_id=person and request_id=p_request;
    if found then
      if prior.request_hash is distinct from request_hash then raise exception 'Request ID was already used for another task'; end if;
      return jsonb_build_object('task_id',prior.task_id,'created',false);
    end if;
    insert into public.employee_project_tasks(title,due_date,assigned_by,assignee_user_id)
      values(btrim(p_title),p_due_date,person,p_assignee) returning * into task;
    insert into public.employee_project_task_requests(actor_id,request_id,request_hash,task_id)
      values(person,p_request,request_hash,task.id);
    return jsonb_build_object('task_id',task.id,'version',task.version,'created',true);
  end if;
  if p_expected_version is null or p_expected_version<1 then raise exception 'A current task version is required'; end if;
  select * into task from public.employee_project_tasks where id=p_task and assigned_by=person for update;
  if not found then raise insufficient_privilege using message='Only the task assigner can edit or reassign it'; end if;
  if task.version is distinct from p_expected_version then raise exception 'Task changed; refresh before saving'; end if;
  update public.employee_project_tasks set title=btrim(p_title),due_date=p_due_date,
    status=case when assignee_user_id is distinct from p_assignee then 'not_started' else status end,
    assignment_version=case when assignee_user_id is distinct from p_assignee then assignment_version+1 else assignment_version end,
    assignee_user_id=p_assignee,version=version+1,updated_at=statement_timestamp()
    where id=task.id returning * into task;
  return jsonb_build_object('task_id',task.id,'version',task.version,'created',false);
end $$;
revoke all on function public.employee_project_task_save(uuid,uuid,integer,text,date,uuid) from public,anon;
grant execute on function public.employee_project_task_save(uuid,uuid,integer,text,date,uuid) to authenticated;

create or replace function public.employee_project_task_status(p_task uuid,p_status text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid(); task public.employee_project_tasks; event_at timestamptz; eligible uuid;
begin
  if p_status is null or p_status not in('not_started','in_progress','blocked','completed') then raise exception 'Choose a supported task status'; end if;
  select m.user_id into eligible from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=person and m.role='staff' and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of m,u;
  if not found then raise insufficient_privilege using message='Active Employee access required'; end if;
  select * into task from public.employee_project_tasks where id=p_task for update;
  if not found or task.assignee_user_id is distinct from person then raise insufficient_privilege using message='This task is not assigned to you'; end if;
  select max(e.reported_at) into event_at from public.employee_project_task_completion_events e
    where e.task_id=p_task and e.employee_id=person and e.assignment_version=task.assignment_version;
  if task.status=p_status then return jsonb_build_object('task_id',p_task,'status',task.status,'version',task.version,'employee_reported_at',event_at,'changed',false); end if;
  update public.employee_project_tasks set status=p_status,version=version+1,updated_at=statement_timestamp()
    where id=p_task returning * into task;
  if p_status='completed' then
    insert into public.employee_project_task_completion_events(task_id,employee_id,assignment_version)
      values(p_task,person,task.assignment_version) returning reported_at into event_at;
  end if;
  return jsonb_build_object('task_id',p_task,'status',p_status,'version',task.version,'employee_reported_at',event_at,'changed',true);
end $$;
revoke all on function public.employee_project_task_status(uuid,text) from public,anon;
grant execute on function public.employee_project_task_status(uuid,text) to authenticated;

notify pgrst,'reload schema';
commit;
