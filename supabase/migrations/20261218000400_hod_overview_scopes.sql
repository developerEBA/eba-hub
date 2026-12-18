begin;

do $$ begin
  if to_regclass('public.approval_requests') is null or to_regclass('public.hub_notifications') is null
    or to_regclass('public.staff_department_assignments') is null
    or to_regprocedure('eba_private.hod_dashboard_member(uuid)') is null
    or to_regprocedure('eba_private.hod_in_department(uuid,text)') is null
    or to_regprocedure('eba_private.employee_request_member(uuid,text)') is null
    or to_regprocedure('eba_private.employee_project_recipient(uuid)') is null
    or to_regprocedure('public.employee_project_people()') is null
    or to_regprocedure('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)') is null
    or to_regprocedure('public.employee_overview_open_tasks()') is null
    or to_regprocedure('eba_private.web_push_approval_visible(uuid,uuid)') is null
    or to_regclass('public.period_employee_month_ballots') is null
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='connect_profiles' and column_name='display_name')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='staff_department_assignments' and column_name in('user_id','department') group by table_schema,table_name having count(*)=2)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name in('recipient_id','approval_id','read_at') group by table_schema,table_name having count(*)=3)
    or not exists(select 1 from pg_constraint where conrelid='public.hub_notifications'::regclass and contype='u' and pg_get_constraintdef(oid) ilike '%recipient_id, approval_id%') then
    raise exception 'HOD Overview prerequisites are missing; inspect the read-only HOD Overview preflight first';
  end if;
end $$;

alter table public.approval_requests
  add column if not exists assigned_reviewer_id uuid references auth.users(id);
create index if not exists approval_requests_assigned_reviewer_status_idx
  on public.approval_requests(assigned_reviewer_id,status,submitted_at desc) where assigned_reviewer_id is not null;
grant insert (assigned_reviewer_id) on public.approval_requests to authenticated;

create or replace function eba_private.approval_hod_reviewer_allowed(person uuid, department_id text, reviewer uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select person=auth.uid() and reviewer is not null and reviewer is distinct from person
    and eba_private.employee_request_member(person,department_id)
    and exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
      join public.staff_department_assignments a on a.user_id=m.user_id and a.department=department_id
      where m.user_id=reviewer and m.role='hod' and m.status='active'
        and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
        and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()))
$$;
revoke all on function eba_private.approval_hod_reviewer_allowed(uuid,text,uuid) from public,anon;
grant execute on function eba_private.approval_hod_reviewer_allowed(uuid,text,uuid) to authenticated;

create or replace function public.approval_hod_reviewers(p_department text)
returns table(user_id uuid,display_name text)
language sql stable security definer set search_path='' as $$
  select m.user_id,coalesce(nullif(btrim(p.display_name),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),split_part(u.email,'@',1))
  from public.staff_memberships m join auth.users u on u.id=m.user_id
  join public.staff_department_assignments a on a.user_id=m.user_id and a.department=p_department
  left join public.connect_profiles p on p.user_id=m.user_id
  where eba_private.employee_request_member(auth.uid(),p_department)
    and m.role='hod' and m.status='active' and lower(u.email) ~ '^[^@]+@enibrand[.]com$'
    and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp())
  order by 2,1
$$;
revoke all on function public.approval_hod_reviewers(text) from public,anon;
grant execute on function public.approval_hod_reviewers(text) to authenticated;

create or replace function public.approval_hod_reviewer_allowed(p_department text,p_reviewer uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select eba_private.approval_hod_reviewer_allowed(auth.uid(),p_department,p_reviewer)
$$;
revoke all on function public.approval_hod_reviewer_allowed(text,uuid) from public,anon;
grant execute on function public.approval_hod_reviewer_allowed(text,uuid) to authenticated;

create or replace function eba_private.hod_approval_recipient_allowed(person uuid,request_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select person is not null and exists(
    select 1 from public.approval_requests r
    join public.staff_memberships m on m.user_id=person and m.role='hod' and m.status='active'
    join auth.users u on u.id=person and u.email_confirmed_at is not null
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
    join public.staff_department_assignments a on a.user_id=person and a.department=r.department
    where r.id=request_id and r.assigned_reviewer_id=person
      and r.request_type in('leave','sick','absence')
  )
$$;
revoke all on function eba_private.hod_approval_recipient_allowed(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function eba_private.hod_approval_recipient_allowed(uuid,uuid) to service_role;

create or replace function eba_private.hod_can_review_approval(person uuid,request_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and person=auth.uid()
    and eba_private.hod_approval_recipient_allowed(person,request_id)
$$;
revoke all on function eba_private.hod_can_review_approval(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function eba_private.hod_can_review_approval(uuid,uuid) to authenticated;

drop policy if exists "Active employees submit requests for themselves" on public.approval_requests;
create policy "Active employees submit requests for themselves" on public.approval_requests for insert to authenticated
  with check (requester_id=auth.uid() and reviewer_id is null and reviewer_email is null
    and decided_at is null and decision_note is null and status='pending'
    and (assigned_reviewer_id is null or (request_type in('leave','sick','absence')
      and eba_private.approval_hod_reviewer_allowed(auth.uid(),department,assigned_reviewer_id)))
    and eba_private.employee_request_member(auth.uid(),department));

drop policy if exists "HODs submit requests for themselves" on public.approval_requests;
create policy "HODs submit requests for themselves" on public.approval_requests for insert to authenticated
  with check (requester_id=auth.uid() and assigned_reviewer_id is null
    and reviewer_id is null and reviewer_email is null and decided_at is null
    and decision_note is null and status='pending' and eba_private.hod_in_department(auth.uid(),department));

do $$ declare unexpected text;
begin
  select string_agg(policyname,', ' order by policyname) into unexpected
  from pg_policies where schemaname='public' and tablename='approval_requests'
    and cmd in('INSERT','ALL') and permissive='PERMISSIVE'
    and policyname not in('Active employees submit requests for themselves','HODs submit requests for themselves');
  if unexpected is not null then
    raise exception 'Unexpected permissive approval_requests INSERT policies bypass reviewer routing: %',unexpected;
  end if;
end $$;

drop policy if exists "Assigned HODs read explicitly routed approval requests" on public.approval_requests;
create policy "Assigned HODs read explicitly routed approval requests" on public.approval_requests for select to authenticated
  using (eba_private.hod_can_review_approval(auth.uid(),id));

drop policy if exists "Assigned HODs read explicitly routed approval documents" on storage.objects;
create policy "Assigned HODs read explicitly routed approval documents" on storage.objects for select to authenticated
  using (bucket_id='approval-request-files' and exists(
    select 1 from public.approval_requests r where r.id::text=split_part(storage.objects.name,'/',1)
      and storage.objects.name=r.id::text||'/'||split_part(storage.objects.name,'/',2)
      and split_part(storage.objects.name,'/',2)=any(r.attachment_names)
      and eba_private.hod_can_review_approval(auth.uid(),r.id)
  ));

create or replace function eba_private.decide_approval(request_id uuid, decision text, note text)
returns text language plpgsql security definer set search_path='' as $$
declare
  clean_note text:=nullif(btrim(note,E' \t\r\n'),'');
  executive_reviewer boolean:=eba_private.can_review_approvals();
begin
  if not executive_reviewer and not eba_private.hod_can_review_approval(auth.uid(),request_id) then
    raise insufficient_privilege using message='Review access denied';
  end if;
  if decision is null or decision not in('approved','changes_requested','rejected')
    or (decision='changes_requested' and clean_note is null) or length(clean_note)>2000 then
    raise invalid_parameter_value using message='Invalid approval decision';
  end if;
  update public.approval_requests r set status=decision,reviewer_id=auth.uid(),reviewer_email=auth.jwt()->>'email',
    decided_at=statement_timestamp(),decision_note=case when decision='approved' then null else clean_note end
  where r.id=request_id and r.status='pending'
    and (executive_reviewer or eba_private.hod_can_review_approval(auth.uid(),r.id))
    and (r.request_type<>'leave' or exists(select 1 from storage.objects f where f.bucket_id='approval-request-files'
      and split_part(f.name,'/',2)=any(r.attachment_names) and f.name=r.id::text||'/'||split_part(f.name,'/',2)));
  if found then return 'saved'; end if;
  if exists(select 1 from public.approval_requests r where r.id=request_id
      and (executive_reviewer or eba_private.hod_can_review_approval(auth.uid(),r.id)) and r.status<>'pending') then return 'decided'; end if;
  return 'unavailable';
end $$;
revoke all on function eba_private.decide_approval(uuid,text,text) from public,anon,authenticated;
grant execute on function eba_private.decide_approval(uuid,text,text) to authenticated;

-- HOD reviewers receive a single idempotent inbox event on explicit routing.
create or replace function eba_private.notify_assigned_hod_reviewer()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status='pending' and new.assigned_reviewer_id is not null
    and new.request_type in('leave','sick','absence') then
    insert into public.hub_notifications(recipient_id,approval_id)
      values(new.assigned_reviewer_id,new.id) on conflict(recipient_id,approval_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function eba_private.notify_assigned_hod_reviewer() from public,anon,authenticated,service_role;
drop trigger if exists notify_assigned_hod_reviewer on public.approval_requests;
create trigger notify_assigned_hod_reviewer after insert on public.approval_requests
for each row execute function eba_private.notify_assigned_hod_reviewer();

drop policy if exists "HODs read assigned approval notifications" on public.hub_notifications;
create policy "HODs read assigned approval notifications" on public.hub_notifications for select to authenticated
  using (recipient_id=auth.uid() and approval_id is not null
    and eba_private.hod_can_review_approval(auth.uid(),approval_id));
drop policy if exists "HODs mark assigned approval notifications read" on public.hub_notifications;
create policy "HODs mark assigned approval notifications read" on public.hub_notifications for update to authenticated
  using (recipient_id=auth.uid() and approval_id is not null
    and eba_private.hod_can_review_approval(auth.uid(),approval_id))
  with check (recipient_id=auth.uid() and read_at is not null and approval_id is not null
    and eba_private.hod_can_review_approval(auth.uid(),approval_id));
drop policy if exists "HODs read own approval decision notifications" on public.hub_notifications;
create policy "HODs read own approval decision notifications" on public.hub_notifications for select to authenticated
  using (recipient_id=auth.uid() and approval_id is not null and exists(
    select 1 from public.approval_requests r where r.id=approval_id and r.requester_id=auth.uid()
      and r.status in('approved','rejected','changes_requested')
      and eba_private.hod_in_department(auth.uid(),r.department)));
drop policy if exists "HODs mark own approval decision notifications read" on public.hub_notifications;
create policy "HODs mark own approval decision notifications read" on public.hub_notifications for update to authenticated
  using (recipient_id=auth.uid() and approval_id is not null and exists(
    select 1 from public.approval_requests r where r.id=approval_id and r.requester_id=auth.uid()
      and r.status in('approved','rejected','changes_requested')
      and eba_private.hod_in_department(auth.uid(),r.department)))
  with check (recipient_id=auth.uid() and read_at is not null and approval_id is not null and exists(
    select 1 from public.approval_requests r where r.id=approval_id and r.requester_id=auth.uid()
      and r.status in('approved','rejected','changes_requested')
      and eba_private.hod_in_department(auth.uid(),r.department)));

-- The former department-wide summary now contains only requests explicitly
-- assigned to this HOD; it reveals no colleague request metadata.
create or replace function public.hod_department_approval_summary()
returns jsonb language sql stable security definer set search_path='' as $$
  with authorized as (select auth.uid() as user_id where eba_private.hod_dashboard_member(auth.uid())),
  pending as (
    select r.request_type,r.department,r.submitted_at,r.status
    from public.approval_requests r join authorized a on a.user_id=r.assigned_reviewer_id
    where r.status='pending' and r.request_type in('leave','sick','absence')
      and eba_private.hod_in_department(a.user_id,r.department)
  )
  select case when exists(select 1 from authorized) then jsonb_build_object(
    'pending_count',(select count(*) from pending),
    'items',coalesce((select jsonb_agg(to_jsonb(x) order by x.submitted_at desc)
      from (select request_type,department,submitted_at,status from pending order by submitted_at desc limit 5) x),'[]'::jsonb))
  else jsonb_build_object('pending_count',null,'items','[]'::jsonb) end
$$;
revoke all on function public.hod_department_approval_summary() from public,anon;
grant execute on function public.hod_department_approval_summary() to authenticated;

create or replace function eba_private.web_push_approval_visible(p_person uuid,p_approval uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.approval_requests r
    join public.staff_memberships m on m.user_id=p_person and m.status='active'
    join auth.users u on u.id=p_person and u.email_confirmed_at is not null
      and u.email ~* '^[^@]+@enibrand[.]com$' and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
    where r.id=p_approval and (
      m.role in('ceo','admin')
      or (to_jsonb(r)->>'requester_id'=p_person::text and m.role in('hod','staff')
        and exists(select 1 from public.staff_department_assignments a where a.user_id=p_person and a.department=r.department))
      or (m.role='hod' and eba_private.hod_approval_recipient_allowed(p_person,r.id))
    ))
$$;

create or replace function eba_private.hod_employee_month_voter()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=auth.uid() and m.role='hod' and m.status='active'
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and exists(select 1 from public.staff_department_assignments a where a.user_id=m.user_id))
$$;
revoke all on function eba_private.hod_employee_month_voter() from public,anon;
grant execute on function eba_private.hod_employee_month_voter() to authenticated,service_role;

create or replace function public.period_recognition_hod_employee_month_candidates()
returns table(user_id uuid,display_name text)
language sql stable security definer set search_path='' as $$
  select distinct m.user_id,left(coalesce(nullif(btrim(p.display_name),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),
    nullif(btrim(u.raw_user_meta_data->>'name'),''),split_part(u.email,'@',1)),120)
  from public.staff_memberships m join auth.users u on u.id=m.user_id
  join public.staff_department_assignments candidate_dept on candidate_dept.user_id=m.user_id
  join public.staff_department_assignments voter_dept on voter_dept.department=candidate_dept.department and voter_dept.user_id=auth.uid()
  left join public.connect_profiles p on p.user_id=m.user_id
  where eba_private.hod_employee_month_voter() and m.role='staff' and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp())
  order by 2,1
$$;

create or replace function public.period_recognition_hod_employee_month_submitted()
returns boolean language plpgsql stable security definer set search_path='' as $$
declare period date:=date_trunc('month',statement_timestamp() at time zone 'Africa/Lagos')::date;
begin
  if not eba_private.hod_employee_month_voter() then raise insufficient_privilege; end if;
  return exists(select 1 from public.period_employee_month_ballots b where b.period_start=period and b.voter_id=auth.uid());
end $$;

create or replace function public.period_recognition_hod_employee_month_vote(p_nominee uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid(); period date:=date_trunc('month',statement_timestamp() at time zone 'Africa/Lagos')::date;
begin
  if not eba_private.hod_employee_month_voter() then raise insufficient_privilege; end if;
  if p_nominee is null or not exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    join public.staff_department_assignments candidate_dept on candidate_dept.user_id=m.user_id
    join public.staff_department_assignments voter_dept on voter_dept.department=candidate_dept.department and voter_dept.user_id=person
    where m.user_id=p_nominee and m.role='staff' and m.status='active'
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())) then return false; end if;
  insert into public.period_employee_month_ballots(period_start,voter_id,nominee_id)
    values(period,person,p_nominee) on conflict(period_start,voter_id) do nothing;
  return found;
end $$;

revoke all on function public.period_recognition_hod_employee_month_candidates(),
  public.period_recognition_hod_employee_month_submitted(),public.period_recognition_hod_employee_month_vote(uuid) from public,anon;
grant execute on function public.period_recognition_hod_employee_month_candidates(),
  public.period_recognition_hod_employee_month_submitted(),public.period_recognition_hod_employee_month_vote(uuid) to authenticated;

notify pgrst,'reload schema';
commit;
