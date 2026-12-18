begin;

do $$
declare period_unique text;
begin
  if to_regclass('public.department_plans') is null
    or to_regclass('public.department_plan_items') is null
    or to_regclass('public.department_plan_item_completion_events') is null
    or to_regclass('public.hod_department_plan_requests') is null
    or to_regprocedure('eba_private.hod_in_department(uuid,text)') is null
    or to_regprocedure('eba_private.employee_project_recipient(uuid)') is null then
    raise exception 'Apply department plans, HOD dashboard, and Employee Projects migrations first';
  end if;
  if (select count(*) from information_schema.columns where table_schema='public'
      and table_name='connect_profiles' and column_name in ('user_id','display_name'))<>2 then
    raise exception 'connect_profiles.user_id and display_name are required for plan item owners';
  end if;
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='department_plans' and column_name='created_by') then
    raise exception 'department_plans.created_by is required for author-scoped plans';
  end if;
  if (select count(*) from information_schema.columns where table_schema='public'
      and table_name='department_plan_item_completion_events'
      and column_name in ('item_id','employee_id','reported_at'))<>3 then
    raise exception 'Employee department-plan completion report columns are required';
  end if;
  select lower(regexp_replace(pg_get_constraintdef(c.oid), '[[:space:]]', '', 'g'))
    into period_unique from pg_constraint c
    where c.conrelid='public.department_plans'::regclass
      and c.conname='department_plans_department_period_kind_period_start_key'
      and c.contype='u';
  if period_unique is distinct from 'unique(department,period_kind,period_start)' then
    raise exception 'Expected installed department/period uniqueness constraint is missing or differs; inspect preflight before replacing it';
  end if;
end $$;

-- One author may manage one plan per period; different members can submit
-- separate plans for the same department and period. Legacy rows keep a
-- single null-author slot.
alter table public.department_plans
  drop constraint department_plans_department_period_kind_period_start_key;
create unique index if not exists department_plans_author_period_uidx
  on public.department_plans(department,period_kind,period_start,created_by) where created_by is not null;
create unique index if not exists department_plans_legacy_period_uidx
  on public.department_plans(department,period_kind,period_start) where created_by is null;

create or replace function eba_private.employee_plan_in_department(person uuid,department_id text)
returns boolean language sql stable security definer set search_path='' as $$
  select person=auth.uid() and eba_private.employee_project_recipient(person)
    and exists(select 1 from public.staff_memberships m where m.user_id=person and m.role='staff' and m.status='active')
    and exists(select 1 from public.staff_department_assignments a where a.user_id=person and a.department=department_id)
$$;
revoke all on function eba_private.employee_plan_in_department(uuid,text) from public,anon;
grant execute on function eba_private.employee_plan_in_department(uuid,text) to authenticated,service_role;

create policy "Employees read only their department plan drafts and submissions"
  on public.department_plans for select to authenticated
  using (created_by=auth.uid() and eba_private.employee_plan_in_department(auth.uid(),department));

create or replace function eba_private.department_plan_save(
  p_request uuid,p_department text,p_period_kind text,p_period_start date,p_plan_id uuid,
  p_expected_version integer,p_title text,p_summary text,p_items jsonb,p_submit boolean,p_employee boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  person uuid:=auth.uid(); plan public.department_plans; item jsonb; item_id uuid;
  task_title text; task_owner uuid; task_due date; task_status text;
  v_hash text; prior public.hod_department_plan_requests; result jsonb;
begin
  if person is null then raise insufficient_privilege using message='Sign in to manage a department plan'; end if;
  if p_employee then
    if not eba_private.employee_plan_in_department(person,p_department) then raise insufficient_privilege using message='Currently assigned Employee access required'; end if;
  elsif not eba_private.hod_in_department(person,p_department) then
    raise insufficient_privilege using message='Assigned HOD access required';
  end if;
  if p_request is null then raise exception 'Request ID required'; end if;
  if p_employee then
    v_hash:=md5(jsonb_build_object('department',p_department,'period_kind',p_period_kind,'period_start',p_period_start,'plan_id',p_plan_id,
      'expected_version',p_expected_version,'title',p_title,'summary',p_summary,'items',p_items,'submit',p_submit,'employee',true)::text);
  else
    -- Keep the existing HOD request fingerprint stable across this migration,
    -- including retries that were saved just before it was applied.
    v_hash:=md5(jsonb_build_object('department',p_department,'period_kind',p_period_kind,'period_start',p_period_start,'plan_id',p_plan_id,
      'expected_version',p_expected_version,'title',p_title,'summary',p_summary,'items',p_items,'submit',p_submit)::text);
  end if;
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
    or p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)>50 then raise exception 'Complete the plan title, summary and valid work items'; end if;
  if p_plan_id is null then
    if p_expected_version is not null then raise exception 'Refresh before creating the plan'; end if;
    insert into public.department_plans(department,period_kind,period_start,title,summary,status,created_by)
      values(p_department,p_period_kind,p_period_start,btrim(p_title),btrim(coalesce(p_summary,'')),'draft',person)
      returning * into plan;
  else
    if p_expected_version is null or p_expected_version<1 then
      raise exception 'A valid current plan version is required';
    end if;
    select * into plan from public.department_plans where id=p_plan_id and department=p_department
      and period_kind=p_period_kind and period_start=p_period_start for update;
    if not found or plan.status<>'draft' or plan.created_by is distinct from person then
      raise insufficient_privilege using message='This draft is unavailable or read-only';
    end if;
    if plan.version is distinct from p_expected_version then raise exception 'Plan changed; refresh before saving'; end if;
    update public.department_plans set title=btrim(p_title),summary=btrim(coalesce(p_summary,'')),version=version+1
      where id=plan.id returning * into plan;
  end if;

  -- Remove only prior rows the editor intentionally omitted. This must run
  -- before inserting new rows, which have no ID in the request JSON yet.
  delete from public.department_plan_items t where t.plan_id=plan.id and not exists(
    select 1 from jsonb_array_elements(p_items) value where nullif(value->>'id','')::uuid=t.id);
  for item in select value from jsonb_array_elements(p_items) loop
    task_title:=btrim(item->>'title'); task_owner:=nullif(item->>'assignee_user_id','')::uuid;
    task_due:=nullif(item->>'due_date','')::date; task_status:=coalesce(nullif(item->>'status',''),'not_started');
    if length(coalesce(task_title,'')) not between 1 and 160 or task_owner is null
      or task_status not in('not_started','in_progress','blocked','completed') then raise exception 'Complete each work item'; end if;
    if p_employee then
      if task_owner is distinct from person then raise insufficient_privilege using message='Employees may assign department-plan work only to themselves'; end if;
    elsif not eba_private.staff_assigned_account(task_owner,p_department) then
      raise exception 'Assign each work item to a current real department member';
    end if;
    item_id:=nullif(item->>'id','')::uuid;
    if item_id is null then
      insert into public.department_plan_items(plan_id,title,owner,due_date,status,assignee_user_id,assigned_at,completed_at,completed_by)
      select plan.id,task_title,p.display_name,task_due,task_status,task_owner,statement_timestamp(),
        case when task_status='completed' and not p_employee then statement_timestamp() else null end,
        case when task_status='completed' and not p_employee then person else null end
      from public.connect_profiles p where p.user_id=task_owner;
      if not found then raise exception 'Assigned member profile is unavailable'; end if;
    else
      update public.department_plan_items t set title=task_title,owner=p.display_name,due_date=task_due,status=task_status,
        assigned_at=case when t.assignee_user_id is distinct from task_owner then statement_timestamp() else t.assigned_at end,
        completed_at=case when p_employee then null when task_status='completed' and t.status<>'completed' then statement_timestamp() when task_status<>'completed' then null else t.completed_at end,
        completed_by=case when p_employee then null when task_status='completed' and t.status<>'completed' then person when task_status<>'completed' then null else t.completed_by end,
        assignee_user_id=task_owner from public.connect_profiles p
      where t.id=item_id and t.plan_id=plan.id and p.user_id=task_owner;
      if not found then raise exception 'Work item is unavailable'; end if;
    end if;
  end loop;
  if p_submit then
    update public.department_plans set status='submitted',submitted_by=person,submitted_at=statement_timestamp(),version=version+1
      where id=plan.id returning * into plan;
    -- Employee-authored completed items are reported through the dedicated
    -- Employee event history, never through HOD completion evidence columns.
    if p_employee then
      insert into public.department_plan_item_completion_events(item_id,employee_id,reported_at)
      select t.id,person,statement_timestamp() from public.department_plan_items t
      where t.plan_id=plan.id and t.assignee_user_id=person and t.status='completed'
        and not exists(select 1 from public.department_plan_item_completion_events e
          where e.item_id=t.id and e.employee_id=person);
    end if;
  end if;
  result:=jsonb_build_object('id',plan.id,'version',plan.version,'status',plan.status);
  insert into public.hod_department_plan_requests(actor_id,request_id,request_hash,response)
    values(person,p_request,v_hash,result);
  return result;
end $$;
revoke all on function eba_private.department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean,boolean) from public,anon,authenticated;

create or replace function public.hod_department_plan_save(
  p_request uuid,p_department text,p_period_kind text,p_period_start date,p_plan_id uuid,
  p_expected_version integer,p_title text,p_summary text,p_items jsonb,p_submit boolean
) returns jsonb language sql security definer set search_path='' as $$
  select eba_private.department_plan_save(p_request,p_department,p_period_kind,p_period_start,p_plan_id,p_expected_version,p_title,p_summary,p_items,p_submit,false)
$$;
create or replace function public.employee_department_plan_save(
  p_request uuid,p_department text,p_period_kind text,p_period_start date,p_plan_id uuid,
  p_expected_version integer,p_title text,p_summary text,p_items jsonb,p_submit boolean
) returns jsonb language sql security definer set search_path='' as $$
  select eba_private.department_plan_save(p_request,p_department,p_period_kind,p_period_start,p_plan_id,p_expected_version,p_title,p_summary,p_items,p_submit,true)
$$;
revoke all on function public.hod_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean) from public,anon;
revoke all on function public.employee_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean) from public,anon;
grant execute on function public.hod_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean) to authenticated;
grant execute on function public.employee_department_plan_save(uuid,text,text,date,uuid,integer,text,text,jsonb,boolean) to authenticated;

notify pgrst,'reload schema';
commit;
