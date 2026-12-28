-- Phase 2B: keep existing RPC signatures/ACLs, tighten current account and product scopes.
-- No records or historical awards are deleted. Approval required before applying.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $preflight$
BEGIN
  IF md5(pg_get_functiondef('eba_private.best_department_member()'::regprocedure)) IS DISTINCT FROM '3a9ea91f074c9a8238ea28c19f417ebe' THEN RAISE EXCEPTION 'Reviewed function changed: %', 'eba_private.best_department_member()'; END IF;
  IF md5(pg_get_functiondef('eba_private.employee_project_actor(uuid)'::regprocedure)) IS DISTINCT FROM '1bd8786ace56c80ee690b90c929b7930' THEN RAISE EXCEPTION 'Reviewed function changed: %', 'eba_private.employee_project_actor(uuid)'; END IF;
  IF md5(pg_get_functiondef('eba_private.recognition_employee_name(uuid)'::regprocedure)) IS DISTINCT FROM 'caef803f70829512637479c2d6f14087' THEN RAISE EXCEPTION 'Reviewed function changed: %', 'eba_private.recognition_employee_name(uuid)'; END IF;
  IF md5(pg_get_functiondef('employee_overview_open_tasks()'::regprocedure)) IS DISTINCT FROM 'eb1e655c1f17aa4f461fd9b7320675a1' THEN RAISE EXCEPTION 'Reviewed function changed: %', 'employee_overview_open_tasks()'; END IF;
  IF md5(pg_get_functiondef('employee_project_task_save(uuid,uuid,integer,text,date,uuid)'::regprocedure)) IS DISTINCT FROM '7d669c34e88c5eb9831f882678ada024' THEN RAISE EXCEPTION 'Reviewed function changed: %', 'employee_project_task_save(uuid,uuid,integer,text,date,uuid)'; END IF;
  IF md5(pg_get_functiondef('employee_project_task_status(uuid,text)'::regprocedure)) IS DISTINCT FROM '62e444b9e0c74ad7ce541c66bca090c7' THEN RAISE EXCEPTION 'Reviewed function changed: %', 'employee_project_task_status(uuid,text)'; END IF;
  IF md5(pg_get_functiondef('period_recognition_candidates()'::regprocedure)) IS DISTINCT FROM '4f95e395be3db6dd90003922f04e4f2c' THEN RAISE EXCEPTION 'Reviewed function changed: %', 'period_recognition_candidates()'; END IF;
  IF md5(pg_get_functiondef('period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text,date,date,text,text)'::regprocedure)) IS DISTINCT FROM '58cfc6c837d631cf52c426c2eb521ff0' THEN RAISE EXCEPTION 'Reviewed function changed: %', 'period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text,date,date,text,text)'; END IF;
  IF md5(pg_get_functiondef('period_recognition_publish(text,date,uuid,text)'::regprocedure)) IS DISTINCT FROM '09d7bab0c08c55fe719d8c2044f557ea' THEN RAISE EXCEPTION 'Reviewed function changed: %', 'period_recognition_publish(text,date,uuid,text)'; END IF;
  IF md5(pg_get_functiondef('period_recognition_review(text,date,uuid,text,text,text)'::regprocedure)) IS DISTINCT FROM '9e2b8ca9cf1507dcd7b998e01dd5711d' THEN RAISE EXCEPTION 'Reviewed function changed: %', 'period_recognition_review(text,date,uuid,text,text,text)'; END IF;
  IF EXISTS(SELECT 1 FROM public.period_recognition_nominations n WHERE n.award_type <> 'employee_month' AND NOT EXISTS(SELECT 1 FROM public.period_recognition_results r WHERE r.award_type=n.award_type AND r.period_start=n.period_start)) THEN
    RAISE EXCEPTION 'Unpublished retired award nominations now exist; review before restricting writes';
  END IF;
END $preflight$;

CREATE OR REPLACE FUNCTION eba_private.best_department_member()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select eba_private.hub_is_active() and exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=(select auth.uid()) and m.role in ('ceo','admin','hod','staff') and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())) $function$;

CREATE OR REPLACE FUNCTION eba_private.employee_project_actor(p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists(
    select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=p_user and m.status='active' and m.role in('ceo','admin','hod','staff')
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and (m.role<>'hod' or exists(select 1 from public.staff_department_assignments a where a.user_id=m.user_id))
  )
$function$;

CREATE OR REPLACE FUNCTION eba_private.recognition_employee_name(person uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select left(coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(u.raw_user_meta_data ->> 'name'), ''), split_part(u.email, '@', 1)), 120)
  from public.staff_memberships m join auth.users u on u.id = m.user_id
  where m.user_id = person and m.role = 'staff' and m.status = 'active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp());
$function$;

CREATE OR REPLACE FUNCTION public.employee_overview_open_tasks()
 RETURNS TABLE(task_id uuid, record_type text, title text, due_date date, status text, assigned_by_user_id uuid, assigned_by_name text, assigned_by_role text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare person uuid:=auth.uid(); actor_role text;
begin
  select m.role::text into actor_role from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=person and m.status='active' and m.role in('ceo','admin','hod','staff')
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp());
  if not found or not eba_private.employee_project_actor(person) then raise insufficient_privilege using message='Active verified company membership required'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.employee_project_task_save(p_request uuid, p_task uuid, p_expected_version integer, p_title text, p_due_date date, p_assignee uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  person uuid := auth.uid();
  actor_role text;
  task public.employee_project_tasks;
  prior public.employee_project_task_requests;
  request_hash text;
  eligible uuid;
begin
  if person is null
    or p_request is null
    or length(btrim(coalesce(p_title, ''))) not between 1 and 160
    or p_assignee is null
  then
    raise exception 'Provide a valid title, assignee and request ID';
  end if;

  select m.role::text
  into actor_role
  from public.staff_memberships m
  join auth.users u on u.id = m.user_id
  where m.user_id = person
    and m.status = 'active'
    and m.role in ('ceo', 'admin', 'hod', 'staff')
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$'
    and u.email_confirmed_at is not null
    and u.deleted_at is null
    and (
      u.banned_until is null
      or u.banned_until <= statement_timestamp()
    )
  for share of m, u;

  if not found or not eba_private.employee_project_actor(person) then
    raise insufficient_privilege
      using message = 'Active verified company membership required';
  end if;

  if p_task is null then
    if p_expected_version is not null then
      raise exception 'Refresh before creating this task';
    end if;

    if p_assignee <> person and actor_role = 'staff' then
      raise insufficient_privilege
        using message = 'Employees cannot assign work to another person';
    end if;
  else
    if p_expected_version is null or p_expected_version < 1 then
      raise exception 'A current task version is required';
    end if;

    select *
    into task
    from public.employee_project_tasks
    where id = p_task
      and assigned_by = person
    for update;

    if not found then
      raise insufficient_privilege
        using message = 'Only the task assigner can edit it';
    end if;

    if task.version is distinct from p_expected_version then
      raise exception 'Task changed; refresh before saving';
    end if;

    if actor_role = 'staff'
      and (
        task.assignee_user_id is distinct from person
        or p_assignee is distinct from person
      )
    then
      raise insufficient_privilege
        using message =
          'Employees may edit only their personal tasks and cannot reassign a task';
    end if;
  end if;

  select m.user_id
  into eligible
  from public.staff_memberships m
  join auth.users u on u.id = m.user_id
  where m.user_id = p_assignee
    and m.status = 'active'
    and (
      (p_assignee = person and m.role::text = actor_role)
      or (
        p_assignee <> person
        and actor_role in ('ceo', 'admin')
        and m.role in ('staff', 'hod', 'admin')
      )
      or (
        p_assignee <> person
        and actor_role = 'hod'
        and m.role = 'staff'
      )
      or (
        p_assignee <> person
        and actor_role = 'hod'
        and m.role = 'hod'
        and exists (
          select 1
          from public.staff_department_assignments own
          join public.staff_department_assignments peer
            on peer.department = own.department
          where own.user_id = person
            and peer.user_id = m.user_id
        )
      )
    )
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$'
    and u.email_confirmed_at is not null
    and u.deleted_at is null
    and (
      u.banned_until is null
      or u.banned_until <= statement_timestamp()
    )
  for share of m, u;

  if not found or not eba_private.employee_project_recipient(p_assignee) then
    raise exception 'Choose yourself or a recipient allowed by your role';
  end if;

  if p_task is null then
    request_hash := md5(
      jsonb_build_object(
        'title', btrim(p_title),
        'due_date', p_due_date,
        'assignee', p_assignee
      )::text
    );

    perform pg_advisory_xact_lock(
      hashtextextended(person::text || p_request::text, 0)
    );

    select *
    into prior
    from public.employee_project_task_requests
    where actor_id = person
      and request_id = p_request;

    if found then
      if prior.request_hash is distinct from request_hash then
        raise exception 'Request ID was already used for another task';
      end if;

      return jsonb_build_object(
        'task_id', prior.task_id,
        'created', false
      );
    end if;

    insert into public.employee_project_tasks(
      title, due_date, assigned_by, assignee_user_id
    )
    values(
      btrim(p_title), p_due_date, person, p_assignee
    )
    returning * into task;

    insert into public.employee_project_task_requests(
      actor_id, request_id, request_hash, task_id
    )
    values(
      person, p_request, request_hash, task.id
    );

    return jsonb_build_object(
      'task_id', task.id,
      'version', task.version,
      'created', true
    );
  end if;

  update public.employee_project_tasks
  set
    title = btrim(p_title),
    due_date = p_due_date,
    status = case
      when assignee_user_id is distinct from p_assignee
        then 'not_started'
      else status
    end,
    assignment_version = case
      when assignee_user_id is distinct from p_assignee
        then assignment_version + 1
      else assignment_version
    end,
    assignee_user_id = p_assignee,
    version = version + 1,
    updated_at = statement_timestamp()
  where id = task.id
  returning * into task;

  return jsonb_build_object(
    'task_id', task.id,
    'version', task.version,
    'created', false
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.employee_project_task_status(p_task uuid, p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare person uuid:=auth.uid(); task public.employee_project_tasks; event_at timestamptz; eligible_role text; can_reopen boolean:=false;
begin
  if p_status is null or p_status not in('not_started','in_progress','blocked','completed') then raise exception 'Choose a supported task status'; end if;
  select m.role::text into eligible_role from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=person and m.role in('ceo','admin','hod','staff') and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp()) for share of m,u;
  if not found or not eba_private.employee_project_actor(person) then raise insufficient_privilege using message='Active verified company membership required'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.period_recognition_candidates()
 RETURNS TABLE(user_id uuid, display_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.user_id, left(coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'),''),
    nullif(btrim(u.raw_user_meta_data ->> 'name'),''),split_part(u.email,'@',1)),120)
  from public.staff_memberships m join auth.users u on u.id=m.user_id
  where eba_private.period_recognition_management_member() and m.role='staff' and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
  order by 2,1;
$function$;

CREATE OR REPLACE FUNCTION public.period_recognition_nominate(p_award_type text, p_period_start date, p_evidence_date date, p_contributor_ids uuid[], p_what text, p_collaboration text, p_beneficiaries text, p_results text, p_evidence_url text, p_before_date date DEFAULT NULL::date, p_after_date date DEFAULT NULL::date, p_before_evidence text DEFAULT NULL::text, p_after_evidence text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare caller uuid := auth.uid(); normalized_ids uuid[]; expected_start date; period_end date; new_id uuid;
begin
  if not eba_private.period_recognition_management_member() then raise insufficient_privilege; end if;
  if p_award_type IS DISTINCT FROM 'employee_month' or p_period_start is null then return null; end if;
  expected_start := date_trunc('month',(now() at time zone 'Africa/Lagos'))::date;
  if extract(day from p_period_start)<>1 or p_period_start>=expected_start then return null; end if;
  period_end := (p_period_start + interval '1 month')::date;
  if p_evidence_date is null or p_evidence_date<p_period_start or p_evidence_date>=period_end
    or p_contributor_ids is null or cardinality(p_contributor_ids) not between 1 and 50
    or cardinality(p_contributor_ids)<>(select count(distinct user_id) from unnest(p_contributor_ids) as ids(user_id))
    or (p_award_type='teamwork_month' and cardinality(p_contributor_ids)<2)
    or (p_award_type in ('employee_month','most_improved_month') and cardinality(p_contributor_ids)<>1)
    or coalesce(length(btrim(p_what)),0) not between 1 and 1500 or coalesce(length(btrim(p_collaboration)),0) not between 1 and 1500
    or coalesce(length(btrim(p_beneficiaries)),0) not between 1 and 1500 or coalesce(length(btrim(p_results)),0) not between 1 and 1500
    or p_evidence_url is null or p_evidence_url !~ '^https://[^[:space:]]+$' or length(p_evidence_url)>2048 then return null; end if;
  if p_award_type='most_improved_month' and (p_before_date is null or p_after_date is null or p_before_date>=p_after_date
    or p_after_date<p_period_start or p_after_date>=period_end
    or coalesce(length(btrim(p_before_evidence)),0) not between 1 and 1200
    or coalesce(length(btrim(p_after_evidence)),0) not between 1 and 1200) then return null; end if;
  select array_agg(user_id order by user_id) into normalized_ids from unnest(p_contributor_ids) as ids(user_id);
  if (select count(*) from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=any(normalized_ids) and m.role='staff' and m.status='active'
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()))<>cardinality(normalized_ids) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_award_type||p_period_start::text,0));
  if not eba_private.period_recognition_management_member() then raise insufficient_privilege; end if;
  if exists(select 1 from public.period_recognition_results where award_type=p_award_type and period_start=p_period_start) then return null; end if;
  insert into public.period_recognition_nominations(award_type,period_start,contributor_ids,what_they_did,collaboration,who_benefited,what_changed,evidence_date,evidence_url,submitted_by,before_date,after_date,before_evidence,after_evidence)
  values(p_award_type,p_period_start,normalized_ids,btrim(p_what),btrim(p_collaboration),btrim(p_beneficiaries),btrim(p_results),p_evidence_date,p_evidence_url,caller,p_before_date,p_after_date,nullif(btrim(p_before_evidence),''),nullif(btrim(p_after_evidence),''))
  on conflict (award_type,period_start,contributor_ids) do nothing returning id into new_id;
  return new_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.period_recognition_publish(p_award_type text, p_period_start date, p_nomination_id uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare label text; result_kind text; period_limit date; caller uuid:=auth.uid();
begin
  if not eba_private.hub_is_active() or not exists(select 1 from public.staff_memberships m where m.user_id=caller and m.role in ('ceo','admin') and m.status='active') then raise insufficient_privilege using message='Only an active CEO can publish recognition'; end if;
  if p_award_type IS DISTINCT FROM 'employee_month' or p_period_start is null or coalesce(length(btrim(p_reason)),0) not between 1 and 240 then return false; end if;
  period_limit:=date_trunc('month',(now() at time zone 'Africa/Lagos'))::date;
  if extract(day from p_period_start)<>1 or p_period_start>=period_limit then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_award_type||p_period_start::text,0));
  if not eba_private.hub_is_active() or not exists(select 1 from public.staff_memberships m where m.user_id=caller and m.role in ('ceo','admin') and m.status='active') then raise insufficient_privilege; end if;
  if (select count(*) from public.period_recognition_reviews where award_type=p_award_type and period_start=p_period_start)<>2
    or exists(select 1 from public.period_recognition_reviews a join public.period_recognition_reviews b on a.award_type=b.award_type and a.period_start=b.period_start where a.award_type=p_award_type and a.period_start=p_period_start and a.reviewer_role='ceo' and b.reviewer_role='admin' and a.nomination_id is distinct from b.nomination_id)
    or (select nomination_id from public.period_recognition_reviews where award_type=p_award_type and period_start=p_period_start limit 1) is distinct from p_nomination_id then return false; end if;
  if p_nomination_id is null then label:='No award'; result_kind:='no_award';
  else
    if not exists(select 1 from public.period_recognition_nominations n where n.id=p_nomination_id and n.award_type=p_award_type and n.period_start=p_period_start and n.evidence_date>=p_period_start and n.evidence_date<(p_period_start+interval '1 month')::date
      and (select count(*) from public.staff_memberships m join auth.users u on u.id=m.user_id where m.user_id=any(n.contributor_ids) and m.role='staff' and m.status='active' and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()))=cardinality(n.contributor_ids)) then return false; end if;
    select string_agg(coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'),''),nullif(btrim(u.raw_user_meta_data->>'name'),''),split_part(u.email,'@',1)),', ' order by m.user_id) into label
    from public.period_recognition_nominations n cross join lateral unnest(n.contributor_ids) c(user_id) join public.staff_memberships m on m.user_id=c.user_id and m.status='active' and m.role='staff' join auth.users u on u.id=m.user_id where n.id=p_nomination_id and n.award_type=p_award_type and n.period_start=p_period_start and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp());
    if label is null then return false; end if; result_kind:='winner';
  end if;
  insert into public.period_recognition_results(award_type,period_start,outcome,nomination_id,result_label,public_reason,published_by) values(p_award_type,p_period_start,result_kind,p_nomination_id,label,btrim(p_reason),caller) on conflict(award_type,period_start) do nothing;
  return found;
end; $function$;

CREATE OR REPLACE FUNCTION public.period_recognition_review(p_award_type text, p_period_start date, p_nomination_id uuid, p_impact text, p_contribution text, p_evidence_strength text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare caller uuid:=auth.uid(); caller_role text; period_limit date;
begin
  if not eba_private.hub_is_active() then raise insufficient_privilege; end if;
  if p_award_type IS DISTINCT FROM 'employee_month' or p_period_start is null then return false; end if;
  select m.role into caller_role from public.staff_memberships m where m.user_id=caller and m.status='active' and m.role in ('ceo','admin');
  if caller_role is null then raise insufficient_privilege; end if;
  period_limit:=date_trunc('month',(now() at time zone 'Africa/Lagos'))::date;
  if extract(day from p_period_start)<>1 or p_period_start>=period_limit then return false; end if;
  if length(btrim(p_impact)) not between 1 and 500 or length(btrim(p_contribution)) not between 1 and 500 or length(btrim(p_evidence_strength)) not between 1 and 500 then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_award_type||p_period_start::text,0));
  if not eba_private.period_recognition_management_member() or not exists(select 1 from public.staff_memberships m where m.user_id=caller and m.status='active' and m.role::text=caller_role) then raise insufficient_privilege; end if;
  if exists(select 1 from public.period_recognition_results where award_type=p_award_type and period_start=p_period_start) then return false; end if;
  if p_nomination_id is not null and not exists(select 1 from public.period_recognition_nominations n where n.id=p_nomination_id and n.award_type=p_award_type and n.period_start=p_period_start
    and (select count(*) from public.staff_memberships m join auth.users u on u.id=m.user_id where m.user_id=any(n.contributor_ids) and m.role='staff' and m.status='active' and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()))=cardinality(n.contributor_ids)) then return false; end if;
  if exists(select 1 from public.period_recognition_reviews where award_type=p_award_type and period_start=p_period_start and reviewer_id=caller and reviewer_role<>caller_role) then return false; end if;
  insert into public.period_recognition_reviews as existing(award_type,period_start,reviewer_role,reviewer_id,nomination_id,impact,contribution,evidence_strength)
  values(p_award_type,p_period_start,caller_role,caller,p_nomination_id,btrim(p_impact),btrim(p_contribution),btrim(p_evidence_strength))
  on conflict(award_type,period_start,reviewer_role) do update set nomination_id=excluded.nomination_id,impact=excluded.impact,contribution=excluded.contribution,evidence_strength=excluded.evidence_strength,submitted_at=statement_timestamp()
  where existing.reviewer_id=caller and eba_private.period_recognition_both_reviews(p_award_type,p_period_start);
  return found;
end; $function$;

DO $verify$
BEGIN
  IF has_function_privilege('authenticated','eba_private.best_department_member()','EXECUTE') IS DISTINCT FROM true OR has_function_privilege('anon','eba_private.best_department_member()','EXECUTE') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Function ACL changed: %', 'eba_private.best_department_member()'; END IF;
  IF has_function_privilege('authenticated','eba_private.employee_project_actor(uuid)','EXECUTE') IS DISTINCT FROM false OR has_function_privilege('anon','eba_private.employee_project_actor(uuid)','EXECUTE') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Function ACL changed: %', 'eba_private.employee_project_actor(uuid)'; END IF;
  IF has_function_privilege('authenticated','eba_private.recognition_employee_name(uuid)','EXECUTE') IS DISTINCT FROM false OR has_function_privilege('anon','eba_private.recognition_employee_name(uuid)','EXECUTE') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Function ACL changed: %', 'eba_private.recognition_employee_name(uuid)'; END IF;
  IF has_function_privilege('authenticated','employee_overview_open_tasks()','EXECUTE') IS DISTINCT FROM true OR has_function_privilege('anon','employee_overview_open_tasks()','EXECUTE') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Function ACL changed: %', 'employee_overview_open_tasks()'; END IF;
  IF has_function_privilege('authenticated','employee_project_task_save(uuid,uuid,integer,text,date,uuid)','EXECUTE') IS DISTINCT FROM true OR has_function_privilege('anon','employee_project_task_save(uuid,uuid,integer,text,date,uuid)','EXECUTE') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Function ACL changed: %', 'employee_project_task_save(uuid,uuid,integer,text,date,uuid)'; END IF;
  IF has_function_privilege('authenticated','employee_project_task_status(uuid,text)','EXECUTE') IS DISTINCT FROM true OR has_function_privilege('anon','employee_project_task_status(uuid,text)','EXECUTE') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Function ACL changed: %', 'employee_project_task_status(uuid,text)'; END IF;
  IF has_function_privilege('authenticated','period_recognition_candidates()','EXECUTE') IS DISTINCT FROM true OR has_function_privilege('anon','period_recognition_candidates()','EXECUTE') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Function ACL changed: %', 'period_recognition_candidates()'; END IF;
  IF has_function_privilege('authenticated','period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text,date,date,text,text)','EXECUTE') IS DISTINCT FROM true OR has_function_privilege('anon','period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text,date,date,text,text)','EXECUTE') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Function ACL changed: %', 'period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text,date,date,text,text)'; END IF;
  IF has_function_privilege('authenticated','period_recognition_publish(text,date,uuid,text)','EXECUTE') IS DISTINCT FROM true OR has_function_privilege('anon','period_recognition_publish(text,date,uuid,text)','EXECUTE') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Function ACL changed: %', 'period_recognition_publish(text,date,uuid,text)'; END IF;
  IF has_function_privilege('authenticated','period_recognition_review(text,date,uuid,text,text,text)','EXECUTE') IS DISTINCT FROM true OR has_function_privilege('anon','period_recognition_review(text,date,uuid,text,text,text)','EXECUTE') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Function ACL changed: %', 'period_recognition_review(text,date,uuid,text,text,text)'; END IF;
  IF has_function_privilege('authenticated','public.period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Legacy nomination overload must remain disabled';
  END IF;
END $verify$;
COMMIT;
