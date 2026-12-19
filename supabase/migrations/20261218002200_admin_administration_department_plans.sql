begin;

do $$
begin
  if to_regclass('public.department_plans') is null
    or to_regclass('public.department_plan_items') is null
    or to_regclass('public.hod_department_plan_requests') is null
    or to_regclass('public.best_department_nominations') is null
    or to_regclass('public.staff_memberships') is null
    or to_regclass('public.connect_profiles') is null
    or to_regprocedure('eba_private.department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean,boolean)') is null
    or to_regprocedure('public.employee_department_plan_item_status(uuid,text)') is null
    or to_regprocedure('public.employee_project_list()') is null
    or to_regprocedure('public.employee_overview_open_tasks()') is null
    or to_regprocedure('public.best_department_nominate(date,text,text,text,text,text,text,text)') is null then
    raise exception 'Apply department plans, task completion, and recognition migrations before Administration plan support';
  end if;
  if (select relrowsecurity from pg_class where oid='public.department_plans'::regclass) is not true
    or (select relrowsecurity from pg_class where oid='public.department_plan_items'::regclass) is not true then
    raise exception 'Department plan RLS must remain enabled';
  end if;
  if not exists(select 1 from pg_policies where schemaname='public' and tablename='department_plans'
      and policyname='Active CEOs and Admins can read submitted plans' and cmd='SELECT') then
    raise exception 'CEO/Admin submitted-plan read policy is required';
  end if;
  if not exists (
    select 1 from pg_constraint c
    where c.conrelid='public.department_plans'::regclass
      and c.conname='department_plans_department_check' and c.contype='c'
      and pg_get_constraintdef(c.oid) ilike '%graphics%'
      and pg_get_constraintdef(c.oid) ilike '%marketing%'
      and pg_get_constraintdef(c.oid) not ilike '%administration%'
  ) then raise exception 'Expected current department_plans department check was not found'; end if;
  if not exists(select 1 from pg_indexes where schemaname='public' and indexname='department_plans_author_period_uidx') then
    raise exception 'Apply multi-author department plan support before this migration';
  end if;
  if (select count(*) from information_schema.columns where table_schema='public' and table_name='department_plan_items'
      and column_name in ('assignee_user_id','assigned_by','assigned_by_role','assigned_at','completed_at','completed_by'))<>6 then
    raise exception 'Department plan assignment provenance/completion columns are required';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='public.department_plans'::regclass
      and tgname='notify_department_plan_submission' and not tgisinternal) then
    raise exception 'Apply workflow event notifications before Administration plan submissions';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='public.department_plan_items'::regclass
      and tgname='capture_department_task_assigner' and not tgisinternal)
    or not exists(select 1 from pg_trigger where tgrelid='public.department_plan_items'::regclass
      and tgname='notify_department_item_assignment' and not tgisinternal) then
    raise exception 'Assignment provenance and task notifications must be installed first';
  end if;
  if to_regprocedure('eba_private.admin_department_plan_actor()') is not null
    or to_regprocedure('eba_private.admin_department_plan_account(uuid)') is not null
    or to_regprocedure('public.admin_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean)') is not null
    or exists(select 1 from pg_policies where schemaname='public' and tablename='department_plans'
      and policyname='Admins read their own Administration plan drafts') then
    raise exception 'Administration plan authorization objects already exist; inspect before proceeding';
  end if;
end $$;

alter table public.department_plans drop constraint department_plans_department_check;
alter table public.department_plans add constraint department_plans_department_check
  check (department in ('graphics','development','communications','events','marketing','administration'));

create function eba_private.admin_department_plan_actor()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=(select auth.uid()) and m.role='admin' and m.status='active'
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
  )
$$;
revoke all on function eba_private.admin_department_plan_actor() from public,anon;
grant execute on function eba_private.admin_department_plan_actor() to authenticated,service_role;

create function eba_private.admin_department_plan_account(p_person uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=p_person and m.role='admin' and m.status='active'
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
  )
$$;
revoke all on function eba_private.admin_department_plan_account(uuid) from public,anon,authenticated;
grant execute on function eba_private.admin_department_plan_account(uuid) to service_role;

create policy "Admins read their own Administration plan drafts"
  on public.department_plans for select to authenticated
  using (status='draft' and department='administration' and created_by=(select auth.uid())
    and eba_private.admin_department_plan_actor());

create function public.admin_department_plan_save(
  p_request uuid,p_department text,p_period_kind text,p_period_start date,p_plan_id uuid,
  p_expected_version integer,p_title text,p_summary text,p_items jsonb,p_submit boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  person uuid:=(select auth.uid()); plan public.department_plans; item jsonb; item_id uuid;
  task_title text; task_owner uuid; task_due date; task_status text;
  v_hash text; prior public.hod_department_plan_requests; result jsonb;
begin
  if person is null or not eba_private.admin_department_plan_actor() then
    raise insufficient_privilege using message='Active verified Admin access required';
  end if;
  if p_department is distinct from 'administration' then
    raise insufficient_privilege using message='Admins may manage only the Administration department plan';
  end if;
  if p_request is null then raise exception 'Request ID required'; end if;
  v_hash:=md5(jsonb_build_object('department',p_department,'period_kind',p_period_kind,'period_start',p_period_start,'plan_id',p_plan_id,
    'expected_version',p_expected_version,'title',p_title,'summary',p_summary,'items',p_items,'submit',p_submit,'author_role','admin')::text);
  perform pg_advisory_xact_lock(hashtextextended(person::text||p_request::text,0));
  select * into prior from public.hod_department_plan_requests where actor_id=person and request_id=p_request;
  if found then
    if prior.request_hash<>v_hash then raise exception 'Request ID was already used for another change'; end if;
    return prior.response;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(person::text||p_department||p_period_kind||p_period_start::text,1));
  if p_period_kind is null or p_period_kind not in('week','month','year') or p_period_start is null
    or (p_period_kind='week' and extract(isodow from p_period_start)<>1)
    or (p_period_kind='month' and extract(day from p_period_start)<>1)
    or (p_period_kind='year' and extract(doy from p_period_start)<>1) then raise exception 'Choose a valid plan period'; end if;
  if length(btrim(coalesce(p_title,''))) not between 1 and 160 or length(coalesce(p_summary,''))>4000
    or p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)>50 then
    raise exception 'Complete the plan title, summary and valid work items';
  end if;
  if p_plan_id is null then
    if p_expected_version is not null then raise exception 'Refresh before creating the plan'; end if;
    insert into public.department_plans(department,period_kind,period_start,title,summary,status,created_by)
      values(p_department,p_period_kind,p_period_start,btrim(p_title),btrim(coalesce(p_summary,'')),'draft',person)
      returning * into plan;
  else
    if p_expected_version is null or p_expected_version<1 then raise exception 'A valid current plan version is required'; end if;
    select * into plan from public.department_plans where id=p_plan_id and department=p_department
      and period_kind=p_period_kind and period_start=p_period_start for update;
    if not found or plan.status<>'draft' or plan.created_by is distinct from person then
      raise insufficient_privilege using message='This draft is unavailable or read-only';
    end if;
    if plan.version is distinct from p_expected_version then raise exception 'Plan changed; refresh before saving'; end if;
    update public.department_plans set title=btrim(p_title),summary=btrim(coalesce(p_summary,'')),version=version+1
      where id=plan.id returning * into plan;
  end if;
  delete from public.department_plan_items t where t.plan_id=plan.id and not exists(
    select 1 from jsonb_array_elements(p_items) value where nullif(value->>'id','')::uuid=t.id);
  for item in select value from jsonb_array_elements(p_items) loop
    task_title:=btrim(item->>'title'); task_owner:=nullif(item->>'assignee_user_id','')::uuid;
    task_due:=nullif(item->>'due_date','')::date; task_status:=coalesce(nullif(item->>'status',''),'not_started');
    if length(coalesce(task_title,'')) not between 1 and 160 or task_owner is null
      or task_status not in('not_started','in_progress','blocked','completed')
      or not eba_private.admin_department_plan_account(task_owner) then
      raise insufficient_privilege using message='Assign Administration work only to an active verified Admin';
    end if;
    item_id:=nullif(item->>'id','')::uuid;
    if item_id is null then
      insert into public.department_plan_items(plan_id,title,owner,due_date,status,assignee_user_id,assigned_at,completed_at,completed_by)
      select plan.id,task_title,p.display_name,task_due,task_status,task_owner,statement_timestamp(),
        case when task_status='completed' then statement_timestamp() else null end,
        case when task_status='completed' then person else null end
      from public.connect_profiles p where p.user_id=task_owner;
      if not found then raise exception 'Assigned Admin profile is unavailable'; end if;
    else
      update public.department_plan_items t set title=task_title,owner=p.display_name,due_date=task_due,status=task_status,
        assigned_at=case when t.assignee_user_id is distinct from task_owner then statement_timestamp() else t.assigned_at end,
        completed_at=case when task_status='completed' and t.status<>'completed' then statement_timestamp() when task_status<>'completed' then null else t.completed_at end,
        completed_by=case when task_status='completed' and t.status<>'completed' then person when task_status<>'completed' then null else t.completed_by end,
        assignee_user_id=task_owner from public.connect_profiles p
      where t.id=item_id and t.plan_id=plan.id and p.user_id=task_owner;
      if not found then raise exception 'Work item is unavailable'; end if;
    end if;
  end loop;
  if p_submit then
    update public.department_plans set status='submitted',submitted_by=person,submitted_at=statement_timestamp(),version=version+1
      where id=plan.id returning * into plan;
  end if;
  result:=jsonb_build_object('id',plan.id,'version',plan.version,'status',plan.status);
  insert into public.hod_department_plan_requests(actor_id,request_id,request_hash,response)
    values(person,p_request,v_hash,result);
  return result;
end $$;
revoke all on function public.admin_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean) from public,anon,service_role;
grant execute on function public.admin_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean) to authenticated;

create or replace function public.best_department_nominate(
  p_quarter_start date,p_department text,p_deliverables text,p_task_completion text,p_deadlines text,
  p_quality text,p_quarterly_report text,p_evidence_url text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare person uuid:=(select auth.uid()); member_role text; current_quarter date:=date_trunc('quarter',statement_timestamp() at time zone 'Africa/Lagos')::date;
  existing public.best_department_nominations%rowtype; created uuid;
begin
  if not eba_private.best_department_member() then raise insufficient_privilege; end if;
  if p_quarter_start is distinct from current_quarter or p_department is null or length(btrim(p_department)) not between 1 and 80
    or p_deliverables is null or length(btrim(p_deliverables)) not between 1 and 2000
    or p_task_completion is null or length(btrim(p_task_completion)) not between 1 and 2000
    or p_deadlines is null or length(btrim(p_deadlines)) not between 1 and 2000
    or p_quality is null or length(btrim(p_quality)) not between 1 and 2000
    or p_quarterly_report is null or length(btrim(p_quarterly_report)) not between 1 and 2000
    or p_evidence_url is null or length(p_evidence_url)>2048 or p_evidence_url !~ '^https://[^[:space:]]+$'
    or split_part(split_part(p_evidence_url,'://',2),'/',1) ~ '@' then raise invalid_parameter_value; end if;
  perform pg_advisory_xact_lock(hashtextextended('best_department:'||p_quarter_start::text,0));
  if not eba_private.best_department_member() then raise insufficient_privilege; end if;
  select m.role into member_role from public.staff_memberships m where m.user_id=person and m.status='active';
  if member_role not in ('ceo','admin') and not exists(select 1 from public.staff_department_assignments a where a.user_id=person and a.department=btrim(p_department)) then
    raise insufficient_privilege using message='Nominate only a department assigned to your active account';
  end if;
  if not exists(select 1 from public.staff_department_assignments a join public.staff_memberships m on m.user_id=a.user_id and m.status='active' where a.department=btrim(p_department))
    and not (btrim(p_department)='administration' and exists(select 1 from public.staff_memberships m where m.user_id=person and m.status='active' and m.role in('ceo','admin'))) then
    raise invalid_parameter_value using message='Department is unavailable';
  end if;
  select * into existing from public.best_department_nominations n where n.quarter_start=p_quarter_start and n.department=btrim(p_department) and n.nominated_by=person for update;
  if found then
    if existing.deliverables=btrim(p_deliverables) and existing.task_completion=btrim(p_task_completion)
      and existing.deadlines=btrim(p_deadlines) and existing.quality=btrim(p_quality)
      and existing.quarterly_report=btrim(p_quarterly_report) and existing.evidence_url=p_evidence_url then return existing.id; end if;
    raise unique_violation using message='A nomination for this department and quarter already exists';
  end if;
  insert into public.best_department_nominations(quarter_start,department,nominated_by,deliverables,task_completion,deadlines,quality,quarterly_report,evidence_url)
  values(p_quarter_start,btrim(p_department),person,btrim(p_deliverables),btrim(p_task_completion),btrim(p_deadlines),btrim(p_quality),btrim(p_quarterly_report),p_evidence_url)
  returning id into created;
  return created;
end $$;

notify pgrst,'reload schema';
commit;
