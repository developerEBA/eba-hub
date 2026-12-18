begin;

-- Forward correction for installations where 20261218000200 was already applied.
-- Personal tasks are available to every role. CEO/Admin may assign to verified
-- Employees, HODs and Admins; HODs may assign to Employees and HOD peers sharing
-- an assigned department. Employees cannot assign tasks to other people.
do $$ begin
  if to_regprocedure('eba_private.employee_project_actor(uuid)') is null
    or to_regclass('public.staff_memberships') is null
    or to_regclass('public.staff_department_assignments') is null
    or to_regclass('public.employee_project_tasks') is null
    or to_regclass('public.employee_project_task_requests') is null
    or to_regclass('public.connect_profiles') is null
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='employee_project_tasks'
      and column_name in('id','title','due_date','status','version','assignment_version','assigned_by','assignee_user_id','updated_at')
      group by table_schema,table_name having count(*)=9)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='employee_project_task_requests'
      and column_name in('actor_id','request_id','request_hash','task_id') group by table_schema,table_name having count(*)=4)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='connect_profiles'
      and column_name in('user_id','display_name') group by table_schema,table_name having count(*)=2)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='staff_department_assignments'
      and column_name in('user_id','department') group by table_schema,table_name having count(*)=2)
    or to_regprocedure('public.employee_project_people()') is null
    or to_regprocedure('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)') is null then
    raise exception 'Projects recipient-scope prerequisites are missing; inspect the read-only rollout preflight';
  end if;
end $$;

create or replace function public.employee_project_people()
returns table(user_id uuid,display_name text)
language plpgsql stable security definer set search_path='' as $$
declare actor_role text;
begin
  select m.role::text into actor_role from public.staff_memberships m
  where m.user_id=auth.uid() and m.status='active';
  if actor_role not in('ceo','admin','hod','staff') or not eba_private.employee_project_actor(auth.uid()) then
    raise insufficient_privilege using message='Active verified company membership required';
  end if;
  if actor_role='staff' then return; end if;
  return query
    select m.user_id,coalesce(nullif(btrim(p.display_name),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),split_part(u.email,'@',1))
    from public.staff_memberships m join auth.users u on u.id=m.user_id
    left join public.connect_profiles p on p.user_id=m.user_id
    where m.status='active' and m.user_id<>auth.uid()
      and (
        (actor_role in('ceo','admin') and m.role in('staff','hod','admin'))
        or (actor_role='hod' and m.role='staff')
        or (actor_role='hod' and m.role='hod' and exists(
          select 1 from public.staff_department_assignments own
          join public.staff_department_assignments peer on peer.department=own.department
          where own.user_id=auth.uid() and peer.user_id=m.user_id))
      )
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
    order by 2,1;
end $$;
revoke all on function public.employee_project_people() from public,anon;
grant execute on function public.employee_project_people() to authenticated;

create or replace function public.employee_project_task_save(
  p_request uuid,p_task uuid,p_expected_version integer,p_title text,p_due_date date,p_assignee uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid(); actor_role text; task public.employee_project_tasks; prior public.employee_project_task_requests;
  request_hash text; eligible uuid;
begin
  if person is null or p_request is null or length(btrim(coalesce(p_title,''))) not between 1 and 160 or p_assignee is null then
    raise exception 'Provide a valid title, assignee and request ID'; end if;
  select m.role::text into actor_role from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=person and m.status='active' and m.role in('ceo','admin','hod','staff')
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of m,u;
  if not found then raise insufficient_privilege using message='Active verified company membership required'; end if;
  if p_task is null then
    if p_expected_version is not null then raise exception 'Refresh before creating this task'; end if;
    if p_assignee<>person and actor_role='staff' then
      raise insufficient_privilege using message='Employees cannot assign work to another person'; end if;
  else
    if p_expected_version is null or p_expected_version<1 then raise exception 'A current task version is required'; end if;
    select * into task from public.employee_project_tasks where id=p_task and assigned_by=person for update;
    if not found then raise insufficient_privilege using message='Only the task assigner can edit it'; end if;
    if task.version is distinct from p_expected_version then raise exception 'Task changed; refresh before saving'; end if;
    if actor_role='staff' and (task.assignee_user_id is distinct from person or p_assignee is distinct from person) then
      raise insufficient_privilege using message='Employees may edit only their personal tasks and cannot reassign a task'; end if;
  end if;
  select m.user_id into eligible from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=p_assignee and m.status='active'
    and ((p_assignee=person and m.role::text=actor_role)
      or (p_assignee<>person and actor_role in('ceo','admin') and m.role in('staff','hod','admin'))
      or (p_assignee<>person and actor_role='hod' and m.role='staff')
      or (p_assignee<>person and actor_role='hod' and m.role='hod' and exists(
        select 1 from public.staff_department_assignments own
        join public.staff_department_assignments peer on peer.department=own.department
        where own.user_id=person and peer.user_id=m.user_id)))
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of m,u;
  if not found then raise exception 'Choose yourself or a recipient allowed by your role'; end if;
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
    insert into public.employee_project_task_requests(actor_id,request_id,request_hash,task_id) values(person,p_request,request_hash,task.id);
    return jsonb_build_object('task_id',task.id,'version',task.version,'created',true);
  end if;
  update public.employee_project_tasks set title=btrim(p_title),due_date=p_due_date,
    status=case when assignee_user_id is distinct from p_assignee then 'not_started' else status end,
    assignment_version=case when assignee_user_id is distinct from p_assignee then assignment_version+1 else assignment_version end,
    assignee_user_id=p_assignee,version=version+1,updated_at=statement_timestamp() where id=task.id returning * into task;
  return jsonb_build_object('task_id',task.id,'version',task.version,'created',false);
end $$;
revoke all on function public.employee_project_task_save(uuid,uuid,integer,text,date,uuid) from public,anon;
grant execute on function public.employee_project_task_save(uuid,uuid,integer,text,date,uuid) to authenticated;

notify pgrst,'reload schema';
commit;
