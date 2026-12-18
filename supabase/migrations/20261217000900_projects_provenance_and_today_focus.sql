begin;

do $$ begin
  if to_regclass('public.employee_project_tasks') is null
    or to_regclass('public.department_plan_items') is null
    or to_regclass('public.department_plans') is null
    or to_regclass('public.department_plan_item_completion_events') is null
    or to_regclass('public.employee_project_task_requests') is null
    or to_regclass('public.staff_memberships') is null
    or to_regclass('public.staff_department_assignments') is null
    or to_regclass('public.connect_profiles') is null
    or to_regclass('auth.users') is null
    or to_regprocedure('eba_private.employee_project_actor(uuid)') is null
    or to_regprocedure('eba_private.employee_project_recipient(uuid)') is null
    or to_regprocedure('eba_private.employee_task_completion_access(uuid)') is null
    or to_regprocedure('eba_private.hod_in_department(uuid,text)') is null
    or to_regprocedure('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)') is null then
    raise exception 'Employee Projects prerequisites are missing; run the read-only preflight first';
  end if;
  if exists(select 1 from (values
    ('public','employee_project_tasks','id'),('public','employee_project_tasks','title'),('public','employee_project_tasks','due_date'),
    ('public','employee_project_tasks','status'),('public','employee_project_tasks','assigned_by'),('public','employee_project_tasks','assignee_user_id'),
    ('public','employee_project_tasks','assignment_version'),('public','employee_project_tasks','version'),
    ('public','employee_project_task_requests','actor_id'),('public','employee_project_task_requests','request_id'),
    ('public','employee_project_task_requests','request_hash'),('public','employee_project_task_requests','task_id'),
    ('public','department_plans','id'),('public','department_plans','status'),('public','department_plans','department'),
    ('public','department_plan_items','id'),('public','department_plan_items','plan_id'),('public','department_plan_items','title'),
    ('public','department_plan_items','due_date'),('public','department_plan_items','status'),('public','department_plan_items','assigned_by'),
    ('public','department_plan_items','assignee_user_id'),('public','department_plan_item_completion_events','item_id'),
    ('public','department_plan_item_completion_events','employee_id'),('public','department_plan_item_completion_events','reported_at'),
    ('public','staff_memberships','user_id'),('public','staff_memberships','role'),('public','staff_memberships','status'),
    ('public','staff_department_assignments','user_id'),('public','staff_department_assignments','department'),
    ('public','connect_profiles','user_id'),('public','connect_profiles','display_name'),
    ('auth','users','id'),('auth','users','email'),('auth','users','email_confirmed_at'),('auth','users','deleted_at'),('auth','users','banned_until')
  ) required(table_schema,table_name,column_name)
  where not exists(select 1 from information_schema.columns c where c.table_schema=required.table_schema
    and c.table_name=required.table_name and c.column_name=required.column_name)) then
    raise exception 'Employee Projects columns are missing; inspect projects_provenance_today_focus_preflight.sql';
  end if;
end $$;

-- Historical assigners and their roles are deliberately not inferred. New
-- assignment events capture the verified role present at assignment time.
alter table public.department_plan_items add column if not exists assigned_by_role text;
alter table public.employee_project_tasks add column if not exists assigned_by_role text;
do $$ begin
  if not exists(select 1 from pg_constraint where conrelid='public.department_plan_items'::regclass and conname='department_plan_items_assigned_by_role_valid') then
    alter table public.department_plan_items add constraint department_plan_items_assigned_by_role_valid
      check(assigned_by_role is null or assigned_by_role in('ceo','admin','hod','staff'));
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.employee_project_tasks'::regclass and conname='employee_project_tasks_assigned_by_role_valid') then
    alter table public.employee_project_tasks add constraint employee_project_tasks_assigned_by_role_valid
      check(assigned_by_role is null or assigned_by_role in('ceo','admin','hod','staff'));
  end if;
end $$;

create or replace function eba_private.capture_department_task_assigner()
returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); actor_role text;
begin
  if new.assignee_user_id is not null and (tg_op='INSERT' or new.assignee_user_id is distinct from old.assignee_user_id) then
    if actor is null then
      new.assigned_by:=null;
      new.assigned_by_role:=null;
    else
      select m.role::text into actor_role
      from public.staff_memberships m join auth.users u on u.id=m.user_id
      where m.user_id=actor and m.status='active' and m.role in('ceo','admin','hod','staff')
        and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
        and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp());
      new.assigned_by:=actor;
      new.assigned_by_role:=actor_role;
    end if;
  end if;
  return new;
end $$;
revoke all on function eba_private.capture_department_task_assigner() from public,anon,authenticated;
drop trigger if exists capture_department_task_assigner on public.department_plan_items;
create trigger capture_department_task_assigner before insert or update of assignee_user_id
  on public.department_plan_items for each row execute function eba_private.capture_department_task_assigner();

create or replace function eba_private.capture_employee_project_assigner()
returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); actor_role text;
begin
  if tg_op='INSERT' or new.assignee_user_id is distinct from old.assignee_user_id then
    if actor is null then
      new.assigned_by_role:=null;
    else
      select m.role::text into actor_role
      from public.staff_memberships m join auth.users u on u.id=m.user_id
      where m.user_id=actor and m.status='active' and m.role in('ceo','admin','hod','staff')
        and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
        and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp());
      if actor_role is null then raise insufficient_privilege using message='Active verified company membership required'; end if;
      new.assigned_by:=actor;
      new.assigned_by_role:=actor_role;
    end if;
  end if;
  return new;
end $$;
revoke all on function eba_private.capture_employee_project_assigner() from public,anon,authenticated;
drop trigger if exists capture_employee_project_assigner on public.employee_project_tasks;
create trigger capture_employee_project_assigner before insert or update of assignee_user_id
  on public.employee_project_tasks for each row execute function eba_private.capture_employee_project_assigner();

create or replace function public.employee_project_list()
returns table(task_id uuid,record_type text,title text,due_date date,status text,version integer,
  assignee_user_id uuid,assignee_name text,assignee_available boolean,assigned_by_user_id uuid,assigned_by_name text,
  is_assignee boolean,is_assigner boolean,can_update boolean,can_edit boolean,
  employee_reported_at timestamptz,hod_completed_at timestamptz,hod_completed_by uuid)
language plpgsql stable security definer set search_path='' as $$
declare person uuid:=auth.uid(); actor_role text;
begin
  if not eba_private.employee_project_actor(person) then raise insufficient_privilege using message='Active verified company membership required'; end if;
  select m.role::text into actor_role from public.staff_memberships m where m.user_id=person and m.status='active';
  return query
    select t.id,'department_plan'::text,t.title,t.due_date,t.status,1,t.assignee_user_id,
      coalesce(nullif(btrim(assignee.display_name),''),nullif(btrim(assignee_user.raw_user_meta_data->>'full_name'),''),split_part(assignee_user.email,'@',1),'Former Employee'),
      true,t.assigned_by,coalesce(nullif(btrim(assigner.display_name),''),nullif(btrim(assigner_user.raw_user_meta_data->>'full_name'),''),split_part(assigner_user.email,'@',1)),
      t.assignee_user_id=person,t.assigned_by=person,
      t.assignee_user_id=person and m.role='staff' and eba_private.employee_task_completion_access(t.id),false,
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
      eba_private.employee_project_recipient(t.assignee_user_id),t.assigned_by,
      coalesce(nullif(btrim(assigner.display_name),''),nullif(btrim(assigner_user.raw_user_meta_data->>'full_name'),''),split_part(assigner_user.email,'@',1)),
      t.assignee_user_id=person,t.assigned_by=person,
      t.assignee_user_id=person and (eba_private.employee_project_recipient(person) or t.assigned_by=person),
      t.assigned_by=person and (actor_role<>'staff' or t.assignee_user_id=person),
      (select max(e.reported_at) from public.employee_project_task_completion_events e
        where e.task_id=t.id and e.employee_id=t.assignee_user_id and e.assignment_version=t.assignment_version),
      null::timestamptz,null::uuid
    from public.employee_project_tasks t
    left join public.connect_profiles assignee on assignee.user_id=t.assignee_user_id
    left join auth.users assignee_user on assignee_user.id=t.assignee_user_id
    left join public.connect_profiles assigner on assigner.user_id=t.assigned_by
    left join auth.users assigner_user on assigner_user.id=t.assigned_by
    where (t.assignee_user_id=person and eba_private.employee_project_recipient(person)) or t.assigned_by=person
    order by 4 nulls last,3,1;
end $$;
revoke all on function public.employee_project_list() from public,anon;
grant execute on function public.employee_project_list() to authenticated;

create or replace function public.employee_project_task_save(
  p_request uuid,p_task uuid,p_expected_version integer,p_title text,p_due_date date,p_assignee uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid(); actor_role text; task public.employee_project_tasks; prior public.employee_project_task_requests;
  request_hash text; eligible uuid;
begin
  if person is null or p_request is null or length(btrim(coalesce(p_title,''))) not between 1 and 160 or p_assignee is null then
    raise exception 'Provide a valid title, assignee and request ID';
  end if;
  select m.role::text into actor_role from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=person and m.status='active' and m.role in('ceo','admin','hod','staff')
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of m,u;
  if not found then raise insufficient_privilege using message='Active verified company membership required'; end if;

  if p_task is null then
    if p_expected_version is not null then raise exception 'Refresh before creating this task'; end if;
    if actor_role='staff' and p_assignee is distinct from person then
      raise insufficient_privilege using message='Employees can create standalone tasks only for themselves';
    end if;
  else
    if p_expected_version is null or p_expected_version<1 then raise exception 'A current task version is required'; end if;
    select * into task from public.employee_project_tasks where id=p_task and assigned_by=person for update;
    if not found then raise insufficient_privilege using message='Only the task assigner can edit it'; end if;
    if task.version is distinct from p_expected_version then raise exception 'Task changed; refresh before saving'; end if;
    if actor_role='staff' and (task.assignee_user_id is distinct from person or task.assignee_user_id is distinct from p_assignee) then
      raise insufficient_privilege using message='Employees may edit only their personal tasks and cannot reassign a task';
    end if;
  end if;

  select m.user_id into eligible from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=p_assignee and m.status='active'
    and ((p_assignee=person and m.role::text=actor_role)
      or (p_assignee<>person and actor_role in('ceo','admin','hod') and m.role='staff'))
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of m,u;
  if not found then raise exception 'Choose yourself or an active verified Employee recipient'; end if;

  if p_task is null then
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

  update public.employee_project_tasks set title=btrim(p_title),due_date=p_due_date,
    status=case when assignee_user_id is distinct from p_assignee then 'not_started' else status end,
    assignment_version=case when assignee_user_id is distinct from p_assignee then assignment_version+1 else assignment_version end,
    assignee_user_id=p_assignee,version=version+1,updated_at=statement_timestamp()
    where id=task.id returning * into task;
  return jsonb_build_object('task_id',task.id,'version',task.version,'created',false);
end $$;
revoke all on function public.employee_project_task_save(uuid,uuid,integer,text,date,uuid) from public,anon;
grant execute on function public.employee_project_task_save(uuid,uuid,integer,text,date,uuid) to authenticated;

create or replace function public.employee_overview_open_tasks()
returns table(task_id uuid,record_type text,title text,due_date date,status text,
  assigned_by_user_id uuid,assigned_by_name text,assigned_by_role text)
language plpgsql stable security definer set search_path='' as $$
declare person uuid:=auth.uid(); actor_role text;
begin
  select m.role::text into actor_role from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=person and m.status='active' and m.role in('ceo','admin','hod','staff')
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp());
  if not found then raise insufficient_privilege using message='Active verified company membership required'; end if;
  return query
    select t.id,'department_plan'::text,t.title,t.due_date,t.status,t.assigned_by,
      coalesce(nullif(btrim(assigner.display_name),''),nullif(btrim(assigner_user.raw_user_meta_data->>'full_name'),''),split_part(assigner_user.email,'@',1)),
      t.assigned_by_role
    from public.department_plan_items t join public.department_plans p on p.id=t.plan_id and p.status='submitted'
    left join public.connect_profiles assigner on assigner.user_id=t.assigned_by
    left join auth.users assigner_user on assigner_user.id=t.assigned_by
    where t.assignee_user_id=person and t.status<>'completed'
      and ((actor_role in('ceo','admin'))
        or (actor_role='hod' and eba_private.hod_in_department(person,p.department))
        or (actor_role='staff' and eba_private.employee_task_completion_access(t.id)))
    union all
    select t.id,'employee_task'::text,t.title,t.due_date,t.status,t.assigned_by,
      coalesce(nullif(btrim(assigner.display_name),''),nullif(btrim(assigner_user.raw_user_meta_data->>'full_name'),''),split_part(assigner_user.email,'@',1)),
      t.assigned_by_role
    from public.employee_project_tasks t
    left join public.connect_profiles assigner on assigner.user_id=t.assigned_by
    left join auth.users assigner_user on assigner_user.id=t.assigned_by
    where t.assignee_user_id=person and t.status<>'completed'
      and ((actor_role='staff' and eba_private.employee_project_recipient(person))
        or (actor_role in('ceo','admin','hod') and t.assigned_by=person));
end $$;
revoke all on function public.employee_overview_open_tasks() from public,anon;
grant execute on function public.employee_overview_open_tasks() to authenticated;

notify pgrst,'reload schema';
commit;
