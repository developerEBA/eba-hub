begin;

-- Forward-only Projects update. The applied Employee Projects migration is
-- deliberately left unchanged. Legacy completion rows get generation 0 when
-- the generation marker did not exist, so they are retained but never shown
-- as evidence for a later assignment.
do $$ begin
  if to_regclass('public.employee_project_tasks') is null
    or to_regclass('public.employee_project_task_completion_events') is null
    or to_regclass('public.employee_project_task_requests') is null
    or to_regclass('public.department_plans') is null
    or to_regclass('public.department_plan_items') is null
    or to_regclass('public.department_plan_item_completion_events') is null
    or to_regclass('public.connect_profiles') is null
    or to_regclass('public.staff_memberships') is null
    or to_regclass('auth.users') is null
    or to_regprocedure('eba_private.employee_project_actor(uuid)') is null
    or to_regprocedure('eba_private.employee_task_completion_access(uuid)') is null
    or to_regprocedure('public.employee_project_list()') is null
    or to_regprocedure('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)') is null
    or to_regprocedure('public.employee_project_task_status(uuid,text)') is null then
    raise exception 'Employee Projects must be installed before this forward migration';
  end if;
  if exists (
    select 1 from (values
      ('public','employee_project_tasks','id'),('public','employee_project_tasks','title'),('public','employee_project_tasks','due_date'),
      ('public','employee_project_tasks','status'),('public','employee_project_tasks','assigned_by'),
      ('public','employee_project_tasks','assignee_user_id'),('public','employee_project_tasks','version'),('public','employee_project_tasks','updated_at'),
      ('public','employee_project_task_completion_events','task_id'),
      ('public','employee_project_task_completion_events','employee_id'),
      ('public','employee_project_task_completion_events','reported_at'),
      ('public','employee_project_task_requests','actor_id'),('public','employee_project_task_requests','request_id'),
      ('public','employee_project_task_requests','request_hash'),('public','employee_project_task_requests','task_id'),
      ('public','department_plans','id'),('public','department_plans','status'),('public','department_plans','department'),
      ('public','department_plan_items','id'),('public','department_plan_items','plan_id'),('public','department_plan_items','title'),
      ('public','department_plan_items','due_date'),('public','department_plan_items','status'),
      ('public','department_plan_items','assignee_user_id'),('public','department_plan_items','assigned_by'),
      ('public','department_plan_items','completed_at'),('public','department_plan_items','completed_by'),
      ('public','department_plan_item_completion_events','item_id'),
      ('public','department_plan_item_completion_events','employee_id'),('public','department_plan_item_completion_events','reported_at'),
      ('public','connect_profiles','user_id'),('public','connect_profiles','display_name'),
      ('public','staff_memberships','user_id'),('public','staff_memberships','role'),('public','staff_memberships','status'),
      ('public','staff_department_assignments','user_id'),('public','staff_department_assignments','department'),
      ('auth','users','id'),('auth','users','email'),('auth','users','email_confirmed_at'),
      ('auth','users','deleted_at'),('auth','users','banned_until')
    ) required(table_schema,table_name,column_name)
    where not exists(select 1 from information_schema.columns c
      where c.table_schema=required.table_schema and c.table_name=required.table_name and c.column_name=required.column_name)
  ) then raise exception 'Employee Projects columns are missing; run the read-only preflight first'; end if;
end $$;

-- Add generation markers safely if the applied baseline predates the local
-- correction. Unknown legacy events are retained as generation 0.
alter table public.employee_project_tasks add column if not exists assignment_version integer;
update public.employee_project_tasks set assignment_version=1 where assignment_version is null;
alter table public.employee_project_tasks alter column assignment_version set default 1;
alter table public.employee_project_tasks alter column assignment_version set not null;
alter table public.employee_project_task_completion_events add column if not exists assignment_version integer;
update public.employee_project_task_completion_events set assignment_version=0 where assignment_version is null;
alter table public.employee_project_task_completion_events alter column assignment_version set not null;
do $$ begin
  if not exists(select 1 from pg_constraint where conrelid='public.employee_project_tasks'::regclass and conname='employee_project_tasks_assignment_version_positive') then
    alter table public.employee_project_tasks add constraint employee_project_tasks_assignment_version_positive check(assignment_version>=1);
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.employee_project_task_completion_events'::regclass and conname='employee_project_task_completion_events_assignment_version_nonnegative') then
    alter table public.employee_project_task_completion_events add constraint employee_project_task_completion_events_assignment_version_nonnegative check(assignment_version>=0);
  end if;
end $$;
create index if not exists employee_project_task_completion_events_assignment_idx
  on public.employee_project_task_completion_events(task_id,employee_id,assignment_version,reported_at desc);

create or replace function eba_private.employee_project_recipient(p_user uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select eba_private.employee_project_actor(p_user) and exists(
    select 1 from public.staff_memberships m where m.user_id=p_user and m.role='staff' and m.status='active'
  )
$$;
revoke all on function eba_private.employee_project_recipient(uuid) from public,anon,authenticated;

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
      t.assignee_user_id=person and (eba_private.employee_project_recipient(person) or t.assigned_by=person),
      t.assigned_by=person,
      (select max(e.reported_at) from public.employee_project_task_completion_events e
        where e.task_id=t.id and e.employee_id=t.assignee_user_id and e.assignment_version=t.assignment_version),
      null::timestamptz,null::uuid
    from public.employee_project_tasks t
    left join public.connect_profiles assignee on assignee.user_id=t.assignee_user_id
    left join auth.users assignee_user on assignee_user.id=t.assignee_user_id
    left join public.connect_profiles assigner on assigner.user_id=t.assigned_by
    left join auth.users assigner_user on assigner_user.id=t.assigned_by
    where (t.assignee_user_id=person and eba_private.employee_project_recipient(person))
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
    raise exception 'Provide a valid title and eligible assignee';
  end if;
  select m.user_id into eligible from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=person and m.status='active' and m.role in('ceo','admin','hod','staff')
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of m,u;
  if not found then raise insufficient_privilege using message='Active verified company membership required'; end if;
  select m.user_id into eligible from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=p_assignee and m.status='active'
    and ((p_assignee=person and m.role in('ceo','admin','hod','staff')) or (p_assignee<>person and m.role='staff'))
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of m,u;
  if not found then raise exception 'Assign work to yourself or an active verified Employee'; end if;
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
declare person uuid:=auth.uid(); task public.employee_project_tasks; event_at timestamptz; eligible_role text;
begin
  if p_status is null or p_status not in('not_started','in_progress','blocked','completed') then raise exception 'Choose a supported task status'; end if;
  select m.role::text into eligible_role from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=person and m.role in('ceo','admin','hod','staff') and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of m,u;
  if not found then raise insufficient_privilege using message='Active verified company membership required'; end if;
  select * into task from public.employee_project_tasks where id=p_task for update;
  if not found or task.assignee_user_id is distinct from person
    or (eligible_role<>'staff' and task.assigned_by is distinct from person) then
    raise insufficient_privilege using message='This task is not assigned to you';
  end if;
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
