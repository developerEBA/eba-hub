begin;

-- Task notifications reference the immutable Employee completion event. HOD
-- plan completion evidence remains in department_plan_items and never triggers
-- this notification path.
alter table public.hub_notifications
  add column employee_task_completion_event_id bigint references public.employee_project_task_completion_events(id) on delete cascade,
  add column department_task_completion_event_id bigint references public.department_plan_item_completion_events(id) on delete cascade;
do $$ declare old_check text;
begin
  select pg_get_expr(conbin,conrelid) into old_check from pg_constraint
  where conrelid='public.hub_notifications'::regclass and conname='hub_notifications_check';
  if old_check is null then raise exception 'Notification payload constraint missing; inspect preflight'; end if;
  alter table public.hub_notifications drop constraint hub_notifications_check;
  execute format($constraint$alter table public.hub_notifications add constraint hub_notifications_check check (
    (employee_task_completion_event_id is null and department_task_completion_event_id is null and (%s))
    or (employee_task_completion_event_id is not null and department_task_completion_event_id is null
      and coalesce(to_jsonb(hub_notifications)->>'approval_id','')='' and coalesce(to_jsonb(hub_notifications)->>'message_id','')=''
      and coalesce(to_jsonb(hub_notifications)->>'conversation_id','')='' and coalesce(to_jsonb(hub_notifications)->>'client_message_id','')=''
      and coalesce(to_jsonb(hub_notifications)->>'calendar_occurrence_id','')='' and coalesce(to_jsonb(hub_notifications)->>'calendar_revision','')=''
      and coalesce(to_jsonb(hub_notifications)->>'calendar_lead_minutes','')='' and coalesce(to_jsonb(hub_notifications)->>'game_room_id','')=''
      and coalesce(to_jsonb(hub_notifications)->>'task_reminder_id','')='')
    or (department_task_completion_event_id is not null and employee_task_completion_event_id is null
      and coalesce(to_jsonb(hub_notifications)->>'approval_id','')='' and coalesce(to_jsonb(hub_notifications)->>'message_id','')=''
      and coalesce(to_jsonb(hub_notifications)->>'conversation_id','')='' and coalesce(to_jsonb(hub_notifications)->>'client_message_id','')=''
      and coalesce(to_jsonb(hub_notifications)->>'calendar_occurrence_id','')='' and coalesce(to_jsonb(hub_notifications)->>'calendar_revision','')=''
      and coalesce(to_jsonb(hub_notifications)->>'calendar_lead_minutes','')='' and coalesce(to_jsonb(hub_notifications)->>'game_room_id','')=''
      and coalesce(to_jsonb(hub_notifications)->>'task_reminder_id','')='')
  )$constraint$,old_check);
end $$;
create unique index hub_task_completion_notification_once
  on public.hub_notifications(recipient_id,employee_task_completion_event_id)
  where employee_task_completion_event_id is not null;
grant select(employee_task_completion_event_id) on public.hub_notifications to authenticated;
create unique index hub_department_task_completion_notification_once
  on public.hub_notifications(recipient_id,department_task_completion_event_id)
  where department_task_completion_event_id is not null;
grant select(department_task_completion_event_id) on public.hub_notifications to authenticated;
grant insert(recipient_id,employee_task_completion_event_id,created_at) on public.hub_notifications to service_role;
grant insert(recipient_id,department_task_completion_event_id,created_at) on public.hub_notifications to service_role;

create or replace function eba_private.notify_employee_task_completion()
returns trigger language plpgsql security definer set search_path='' as $$
declare recipient uuid;
begin
  select t.assigned_by into recipient from public.employee_project_tasks t
  where t.id=new.task_id and t.assignee_user_id=new.employee_id
    and t.assigned_by is distinct from new.employee_id
    and exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
      where m.user_id=t.assigned_by and m.status='active' and m.role in('ceo','admin','hod','staff')
        and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
        and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()));
  if recipient is not null then
    insert into public.hub_notifications(recipient_id,employee_task_completion_event_id)
    values(recipient,new.id) on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function eba_private.notify_employee_task_completion() from public,anon,authenticated,service_role;
create trigger notify_employee_task_completion after insert on public.employee_project_task_completion_events
for each row execute function eba_private.notify_employee_task_completion();

create function eba_private.notify_department_task_completion()
returns trigger language plpgsql security definer set search_path='' as $$
declare recipient uuid;
begin
  select t.assigned_by into recipient from public.department_plan_items t
  where t.id=new.item_id and t.assignee_user_id=new.employee_id and t.assigned_by is distinct from new.employee_id
    and exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
      where m.user_id=t.assigned_by and m.status='active' and m.role in('ceo','admin','hod','staff')
        and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
        and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()));
  if recipient is not null then
    insert into public.hub_notifications(recipient_id,department_task_completion_event_id)
    values(recipient,new.id) on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function eba_private.notify_department_task_completion() from public,anon,authenticated,service_role;
create trigger notify_department_task_completion after insert on public.department_plan_item_completion_events
for each row execute function eba_private.notify_department_task_completion();

create or replace function eba_private.employee_project_recipient(p_user uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select eba_private.employee_project_actor(p_user) and exists(
    select 1 from public.staff_memberships m where m.user_id=p_user and m.status='active'
      and m.role in('ceo','admin','hod','staff'))
$$;
revoke all on function eba_private.employee_project_recipient(uuid) from public,anon,authenticated;

-- Worker-safe current access check for department-plan task alerts. Unlike the
-- Employee progress helper, this takes the recipient ID explicitly and does
-- not depend on auth.uid(), so inbox RLS and Web Push can share the same gate.
create or replace function eba_private.department_task_recipient_access(p_item uuid,p_person uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.department_plan_items i
    join public.department_plans p on p.id=i.plan_id and p.status='submitted'
    join public.staff_memberships m on m.user_id=p_person and m.status='active' and m.role in('ceo','admin','hod','staff')
    join auth.users u on u.id=m.user_id and lower(u.email) ~ '^[^@]+@enibrand[.]com$'
      and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
    where i.id=p_item and i.assignee_user_id=p_person
      and (m.role in('ceo','admin')
        or (m.role='hod' and eba_private.hod_in_department(p_person,p.department))
        or (m.role='staff' and exists(select 1 from public.staff_department_assignments a
          where a.user_id=p_person and a.department=p.department)))
  )
$$;
revoke all on function eba_private.department_task_recipient_access(uuid,uuid) from public,anon,authenticated;
grant execute on function eba_private.department_task_recipient_access(uuid,uuid) to service_role;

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
  return query select m.user_id,coalesce(nullif(btrim(p.display_name),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),split_part(u.email,'@',1))
  from public.staff_memberships m join auth.users u on u.id=m.user_id
  left join public.connect_profiles p on p.user_id=m.user_id
  where m.status='active' and m.role in('staff','hod','admin')
    and actor_role in('ceo','admin','hod')
    and (actor_role in('ceo','admin') or (actor_role='hod' and m.role='staff')
      or (actor_role='hod' and m.role='hod' and exists(
        select 1 from public.staff_department_assignments own
        join public.staff_department_assignments peer on peer.department=own.department
        where own.user_id=auth.uid() and peer.user_id=m.user_id)))
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
  order by 2,1;
end $$;
revoke all on function public.employee_project_people() from public,anon;
grant execute on function public.employee_project_people() to authenticated;

-- Assigned recipients of any supported role can report progress. HOD-authored
-- plan evidence remains independent from Employee reports.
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
  if not found or task.assignee_user_id is distinct from person then raise insufficient_privilege using message='This task is not assigned to you'; end if;
  select max(e.reported_at) into event_at from public.employee_project_task_completion_events e
    where e.task_id=p_task and e.employee_id=person and e.assignment_version=task.assignment_version;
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
    if actor_role='staff' and p_assignee is distinct from person then raise insufficient_privilege using message='Employees can create standalone tasks only for themselves'; end if;
  else
    if p_expected_version is null or p_expected_version<1 then raise exception 'A current task version is required'; end if;
    select * into task from public.employee_project_tasks where id=p_task and assigned_by=person for update;
    if not found then raise insufficient_privilege using message='Only the task assigner can edit it'; end if;
    if task.version is distinct from p_expected_version then raise exception 'Task changed; refresh before saving'; end if;
    if actor_role='staff' and (task.assignee_user_id is distinct from person or task.assignee_user_id is distinct from p_assignee) then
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
  if not found then raise exception 'Choose yourself or an eligible active company member'; end if;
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

create or replace function public.employee_overview_open_tasks()
returns table(task_id uuid,record_type text,title text,due_date date,status text,
  assigned_by_user_id uuid,assigned_by_name text,assigned_by_role text)
language plpgsql stable security definer set search_path='' as $$
declare person uuid:=auth.uid(); actor_role text;
begin
  select m.role::text into actor_role from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=person and m.status='active' and m.role in('ceo','admin','hod','staff')
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp());
  if not found then raise insufficient_privilege using message='Active verified company membership required'; end if;
  return query
    select t.id,'department_plan'::text,t.title,t.due_date,t.status,t.assigned_by,
      coalesce(nullif(btrim(a.display_name),''),nullif(btrim(au.raw_user_meta_data->>'full_name'),''),split_part(au.email,'@',1)),t.assigned_by_role
    from public.department_plan_items t join public.department_plans p on p.id=t.plan_id and p.status='submitted'
    left join public.connect_profiles a on a.user_id=t.assigned_by left join auth.users au on au.id=t.assigned_by
    where t.assignee_user_id=person and t.status<>'completed' and t.assigned_by is distinct from person
      and t.assigned_by_role in('ceo','admin','hod')
      and ((actor_role in('ceo','admin')) or (actor_role='hod' and eba_private.hod_in_department(person,p.department))
        or (actor_role='staff' and eba_private.employee_task_completion_access(t.id)))
    union all
    select t.id,'employee_task'::text,t.title,t.due_date,t.status,t.assigned_by,
      coalesce(nullif(btrim(a.display_name),''),nullif(btrim(au.raw_user_meta_data->>'full_name'),''),split_part(au.email,'@',1)),t.assigned_by_role
    from public.employee_project_tasks t left join public.connect_profiles a on a.user_id=t.assigned_by
    left join auth.users au on au.id=t.assigned_by
    where t.assignee_user_id=person and t.status<>'completed' and t.assigned_by is distinct from person
      and t.assigned_by_role in('ceo','admin','hod') and eba_private.employee_project_recipient(person);
end $$;
revoke all on function public.employee_overview_open_tasks() from public,anon;
grant execute on function public.employee_overview_open_tasks() to authenticated;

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
      coalesce(nullif(btrim(ap.display_name),''),nullif(btrim(au.raw_user_meta_data->>'full_name'),''),split_part(au.email,'@',1),'Former Employee'),true,
      t.assigned_by,coalesce(nullif(btrim(bp.display_name),''),nullif(btrim(bu.raw_user_meta_data->>'full_name'),''),split_part(bu.email,'@',1)),
      t.assignee_user_id=person,t.assigned_by=person,
      t.assignee_user_id=person and (actor_role in('ceo','admin') or (actor_role='hod' and eba_private.hod_in_department(person,p.department))
        or (actor_role='staff' and eba_private.employee_task_completion_access(t.id))),false,
      (select max(e.reported_at) from public.department_plan_item_completion_events e where e.item_id=t.id and e.employee_id=person),t.completed_at,t.completed_by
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
      null::timestamptz,null::uuid
    from public.employee_project_tasks t left join public.connect_profiles ap on ap.user_id=t.assignee_user_id left join auth.users au on au.id=t.assignee_user_id
    left join public.connect_profiles bp on bp.user_id=t.assigned_by left join auth.users bu on bu.id=t.assigned_by
    where (t.assignee_user_id=person and eba_private.employee_project_recipient(person)) or t.assigned_by=person
    order by 4 nulls last,3,1;
end $$;
revoke all on function public.employee_project_list() from public,anon;
grant execute on function public.employee_project_list() to authenticated;

create or replace function public.employee_department_plan_item_status(p_item uuid,p_status text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid(); item public.department_plan_items; plan public.department_plans; initial_plan uuid;
  actor_role text; report_at timestamptz; assigned_department text;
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
  if not found or item.plan_id is distinct from initial_plan or item.assignee_user_id is distinct from person then raise insufficient_privilege using message='This task is not assigned to you'; end if;
  if actor_role='staff' then
    select a.department into assigned_department from public.staff_department_assignments a where a.user_id=person and a.department=plan.department for share;
    if not found then raise insufficient_privilege using message='Current department assignment required'; end if;
  elsif actor_role='hod' and not eba_private.hod_in_department(person,plan.department) then
    raise insufficient_privilege using message='Current department assignment required';
  end if;
  select max(e.reported_at) into report_at from public.department_plan_item_completion_events e where e.item_id=p_item and e.employee_id=person;
  if item.status=p_status then return jsonb_build_object('item_id',p_item,'status',item.status,'employee_reported_at',report_at,'changed',false); end if;
  update public.department_plan_items set status=p_status where id=p_item;
  if p_status='completed' then
    insert into public.department_plan_item_completion_events(item_id,employee_id,reported_at) values(p_item,person,clock_timestamp()) returning reported_at into report_at;
  end if;
  return jsonb_build_object('item_id',p_item,'status',p_status,'employee_reported_at',report_at,'changed',true);
end $$;
revoke all on function public.employee_department_plan_item_status(uuid,text) from public,anon;
grant execute on function public.employee_department_plan_item_status(uuid,text) to authenticated;

-- Extend the already prepared Web Push validator and payload selector while
-- preserving its existing message, approval, game, reminder and Calendar checks.
do $$
declare validator text; claim_fn text; old text;
begin
  validator:=replace(replace(
    pg_get_functiondef('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'::regprocedure),
    E'\r\n',E'\n'),E'\r',E'\n');
  old:='v_game_room_id uuid; v_task_reminder_id bigint; v_calendar_occurrence_id uuid;';
  if position(old in validator)=0 then raise exception 'Expected Web Push validator declaration missing'; end if;
  validator:=replace(validator,old,'v_game_room_id uuid; v_task_reminder_id bigint; v_employee_task_completion_event_id bigint; v_department_task_completion_event_id bigint; v_calendar_occurrence_id uuid;');
  old:='''game_room_id'',''task_reminder_id'')) then return false; end if;';
  if position(old in validator)=0 then raise exception 'Expected Web Push field allowlist missing'; end if;
  validator:=replace(validator,old,'''game_room_id'',''task_reminder_id'',''employee_task_completion_event_id'',''department_task_completion_event_id'')) then return false; end if;');
  old:='if p_notification->>''task_reminder_id'' is not null then v_task_reminder_id:=eba_private.web_push_try_bigint(p_notification->>''task_reminder_id''); if v_task_reminder_id is null then return false; end if; v_type_count:=v_type_count+1; end if;';
  if position(old in validator)=0 then raise exception 'Expected Web Push task reminder parser missing'; end if;
  validator:=replace(validator,old,old||E'\n  if p_notification->>''employee_task_completion_event_id'' is not null then v_employee_task_completion_event_id:=eba_private.web_push_try_bigint(p_notification->>''employee_task_completion_event_id''); if v_employee_task_completion_event_id is null then return false; end if; v_type_count:=v_type_count+1; end if;\n  if p_notification->>''department_task_completion_event_id'' is not null then v_department_task_completion_event_id:=eba_private.web_push_try_bigint(p_notification->>''department_task_completion_event_id''); if v_department_task_completion_event_id is null then return false; end if; v_type_count:=v_type_count+1; end if;');
  old:=E'if not exists(select 1 from public.task_deadline_reminders tr where tr.id=v_task_reminder_id and tr.status=''sent''\n      and eba_private.task_deadline_recipient_eligible(tr.task_kind,tr.task_id,tr.task_revision,p_person,tr.due_date)) then return false; end if;\n  elsif v_calendar_occurrence_id is not null then';
  if position(old in validator)=0 then raise exception 'Expected Web Push task reminder authorization missing'; end if;
  validator:=replace(validator,old,E'if not exists(select 1 from public.task_deadline_reminders tr where tr.id=v_task_reminder_id and tr.status=''sent''\n      and eba_private.task_deadline_recipient_eligible(tr.task_kind,tr.task_id,tr.task_revision,p_person,tr.due_date)) then return false; end if;\n  elsif v_employee_task_completion_event_id is not null or v_department_task_completion_event_id is not null then\n    if not exists(select 1 from public.hub_notifications n where n.id=eba_private.web_push_try_bigint(p_notification->>''id'') and n.recipient_id=p_person\n      and ((n.employee_task_completion_event_id=v_employee_task_completion_event_id and exists(select 1 from public.employee_project_task_completion_events e where e.id=n.employee_task_completion_event_id and e.employee_id<>p_person))\n        or (n.department_task_completion_event_id=v_department_task_completion_event_id and exists(select 1 from public.department_plan_item_completion_events e where e.id=n.department_task_completion_event_id and e.employee_id<>p_person)))) then return false; end if;\n  elsif v_calendar_occurrence_id is not null then');
  execute validator;

  claim_fn:=replace(replace(
    pg_get_functiondef('public.web_push_claim_outbox(integer)'::regprocedure),
    E'\r\n',E'\n'),E'\r',E'\n');
  old:='when to_jsonb(n)->>''task_reminder_id'' is not null then ''task''';
  if position(old in claim_fn)=0 then raise exception 'Expected Web Push task type mapping missing'; end if;
  claim_fn:=replace(claim_fn,old,'when to_jsonb(n)->>''employee_task_completion_event_id'' is not null or to_jsonb(n)->>''department_task_completion_event_id'' is not null then ''task'' '||old);
  old:='when to_jsonb(n)->>''task_reminder_id'' is not null then ''A task deadline is approaching''';
  if position(old in claim_fn)=0 then raise exception 'Expected Web Push task title mapping missing'; end if;
  claim_fn:=replace(claim_fn,old,'when to_jsonb(n)->>''employee_task_completion_event_id'' is not null or to_jsonb(n)->>''department_task_completion_event_id'' is not null then ''An assigned task was completed'' '||old);
  old:='when to_jsonb(n)->>''task_reminder_id'' is not null then ''/dashboard/projects''';
  if position(old in claim_fn)=0 then raise exception 'Expected Web Push task link mapping missing'; end if;
  claim_fn:=replace(claim_fn,old,'when to_jsonb(n)->>''employee_task_completion_event_id'' is not null or to_jsonb(n)->>''department_task_completion_event_id'' is not null then ''/dashboard/projects'' '||old);
  execute claim_fn;
end $$;

notify pgrst,'reload schema';
commit;
