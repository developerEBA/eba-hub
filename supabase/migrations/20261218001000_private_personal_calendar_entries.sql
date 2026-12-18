-- Pending EBA Hub rollout bundle. Preserves the installed baseline before 20261218001000.
-- Includes 01000 with the former 01100/01200 destination fixes, then 01300,
-- the portal lockout, and 01400 in dependency order. Apply this file once.
begin;
-- Consolidated forward migration: private personal Calendar entries plus
-- corrected inbox and Web Push destinations for task completion.
do $$ begin
  if to_regclass('public.staff_memberships') is null
    or to_regclass('public.staff_department_assignments') is null
    or to_regclass('auth.users') is null
    or to_regclass('public.hub_notifications') is null
    or to_regclass('public.employee_project_tasks') is null
    or to_regclass('public.employee_project_task_completion_events') is null
    or to_regclass('public.department_plans') is null
    or to_regclass('public.department_plan_items') is null
    or to_regclass('public.department_plan_item_completion_events') is null
    or to_regclass('public.workflow_notification_events') is null
    or to_regclass('public.approval_requests') is null
    or to_regprocedure('eba_private.employee_project_actor(uuid)') is null
    or to_regprocedure('eba_private.employee_project_recipient(uuid)') is null
    or to_regprocedure('eba_private.department_task_recipient_access(uuid,uuid)') is null
    or to_regprocedure('public.web_push_claim_outbox(integer)') is null then
    raise exception 'Combined Calendar/notification prerequisites are missing; run the consolidated read-only preflight first';
  end if;
  if exists(select 1 from (values
    ('public','staff_memberships','user_id'),('public','staff_memberships','role'),('public','staff_memberships','status'),
    ('public','staff_department_assignments','user_id'),('auth','users','id'),('auth','users','email'),
    ('auth','users','email_confirmed_at'),('auth','users','deleted_at'),('auth','users','banned_until'),
    ('public','hub_notifications','id'),('public','hub_notifications','recipient_id'),('public','hub_notifications','employee_task_completion_event_id'),
    ('public','hub_notifications','department_task_completion_event_id'),('public','hub_notifications','workflow_event_id'),('public','hub_notifications','approval_id'),
    ('public','employee_project_tasks','id'),('public','employee_project_tasks','assigned_by'),('public','employee_project_tasks','assignee_user_id'),
    ('public','employee_project_task_completion_events','id'),('public','employee_project_task_completion_events','task_id'),
    ('public','department_plans','id'),('public','department_plans','department'),('public','department_plans','period_kind'),('public','department_plans','period_start'),('public','department_plans','status'),
    ('public','department_plan_items','id'),('public','department_plan_items','plan_id'),('public','department_plan_items','assigned_by'),('public','department_plan_items','assignee_user_id'),
    ('public','department_plan_item_completion_events','id'),('public','department_plan_item_completion_events','item_id'),
    ('public','workflow_notification_events','id'),('public','workflow_notification_events','event_type'),
    ('public','approval_requests','id'),('public','approval_requests','status'),('public','approval_requests','assigned_reviewer_id')
  ) required(s,t,c) where not exists(select 1 from information_schema.columns x where x.table_schema=required.s and x.table_name=required.t and x.column_name=required.c)) then
    raise exception 'Combined migration required columns are missing; inspect the consolidated preflight';
  end if;
end $$;

create schema if not exists eba_private;

create or replace function eba_private.personal_calendar_owner_member(p_person uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select p_person=auth.uid() and exists(
    select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=p_person and m.status='active' and m.role in('hod','staff')
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and (m.role='staff' or exists(select 1 from public.staff_department_assignments a where a.user_id=p_person))
  )
$$;
revoke all on function eba_private.personal_calendar_owner_member(uuid) from public,anon;
grant execute on function eba_private.personal_calendar_owner_member(uuid) to authenticated;

-- Intentionally separate from company meetings: no attendees, organizer,
-- invitations, reminders, Google source, notification or join-link fields.
create table public.personal_calendar_entries(
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  title text not null check(length(btrim(title)) between 1 and 160),
  starts_at timestamptz not null,
  ends_at timestamptz not null check(ends_at>starts_at and ends_at-starts_at<=interval '24 hours'),
  timezone text not null default 'Africa/Lagos' check(timezone='Africa/Lagos'),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  unique(owner_id,request_id)
);
create index personal_calendar_entries_owner_start_idx on public.personal_calendar_entries(owner_id,starts_at);
alter table public.personal_calendar_entries enable row level security;
revoke all on public.personal_calendar_entries from public,anon;
grant select,insert,update,delete on public.personal_calendar_entries to authenticated;
create policy "People manage only their private Calendar entries" on public.personal_calendar_entries
for all to authenticated using(owner_id=auth.uid() and eba_private.personal_calendar_owner_member(auth.uid()))
with check(owner_id=auth.uid() and eba_private.personal_calendar_owner_member(auth.uid()));

-- The returned link is calculated only for a current inbox recipient and
-- selects the correct Projects tab plus the exact department plan period.
create or replace function public.notification_task_completion_targets(p_notification_ids bigint[])
returns table(notification_id bigint,task_id uuid,task_title text,record_type text,target_path text)
language plpgsql stable security definer set search_path='' as $$
declare person uuid:=auth.uid();
begin
  if person is null or coalesce(cardinality(p_notification_ids),0)>100 or not eba_private.employee_project_actor(person) then
    raise insufficient_privilege using message='Active Hub membership required';
  end if;
  return query
    select n.id,t.id,t.title,'employee_task'::text,
      format('/dashboard/projects?tab=%s#task-%s',case when t.assigned_by=person then 'my-tasks' else 'assigned-to-me' end,t.id)
    from public.hub_notifications n
      join public.employee_project_task_completion_events e on e.id=n.employee_task_completion_event_id
      join public.employee_project_tasks t on t.id=e.task_id
    where n.id=any(p_notification_ids) and n.recipient_id=person
      and (t.assigned_by=person or (t.assignee_user_id=person and eba_private.employee_project_recipient(person)))
    union all
    select n.id,i.id,i.title,'department_plan'::text,
      format('/dashboard/projects?tab=department-plans&department=%s&period=%s&date=%s&plan=%s#task-%s',p.department,p.period_kind,p.period_start,p.id,i.id)
    from public.hub_notifications n
      join public.department_plan_item_completion_events e on e.id=n.department_task_completion_event_id
      join public.department_plan_items i on i.id=e.item_id
      join public.department_plans p on p.id=i.plan_id and p.status='submitted'
    where n.id=any(p_notification_ids) and n.recipient_id=person
      and (i.assigned_by=person or (i.assignee_user_id=person and eba_private.department_task_recipient_access(i.id,person)));
end $$;
revoke all on function public.notification_task_completion_targets(bigint[]) from public,anon;
grant execute on function public.notification_task_completion_targets(bigint[]) to authenticated;

-- Normalize hosted function definitions first, then require every independent
-- exact replacement to occur exactly once. A changed/unknown definition fails closed.
do $$
declare
  src text;
  changed text;
  replacement record;
  occurrences integer;
begin
  select replace(replace(pg_get_functiondef('public.web_push_claim_outbox(integer)'::regprocedure),E'\r\n',E'\n'),E'\r',E'\n') into src;
  if src is null then raise exception 'Web Push claim function is unavailable'; end if;
  changed:=src;
  for replacement in
    select * from (values
      ('task completion label',
       $old$when to_jsonb(n)->>'employee_task_completion_event_id' is not null or to_jsonb(n)->>'department_task_completion_event_id' is not null then 'An assigned task was completed'$old$,
       $new$when to_jsonb(n)->>'employee_task_completion_event_id' is not null or to_jsonb(n)->>'department_task_completion_event_id' is not null then 'Task completed'$new$),
      ('task completion destination',
       $old$when to_jsonb(n)->>'employee_task_completion_event_id' is not null or to_jsonb(n)->>'department_task_completion_event_id' is not null then '/dashboard/projects'$old$,
       $new$when to_jsonb(n)->>'employee_task_completion_event_id' is not null then coalesce((select format('/dashboard/projects?tab=%s#task-%s',case when t.assigned_by=q.recipient_id then 'my-tasks' else 'assigned-to-me' end,t.id) from public.employee_project_task_completion_events e join public.employee_project_tasks t on t.id=e.task_id where e.id=(to_jsonb(n)->>'employee_task_completion_event_id')::bigint and (t.assigned_by=q.recipient_id or t.assignee_user_id=q.recipient_id)),'/dashboard/projects')
        when to_jsonb(n)->>'department_task_completion_event_id' is not null then coalesce((select format('/dashboard/projects?tab=department-plans&department=%s&period=%s&date=%s&plan=%s#task-%s',p.department,p.period_kind,p.period_start,p.id,i.id) from public.department_plan_item_completion_events e join public.department_plan_items i on i.id=e.item_id join public.department_plans p on p.id=i.plan_id where e.id=(to_jsonb(n)->>'department_task_completion_event_id')::bigint and (i.assigned_by=q.recipient_id or i.assignee_user_id=q.recipient_id)),'/dashboard/projects')$new$),
      ('workflow notification label',
       $old$when to_jsonb(n)->>'workflow_event_id' is not null then 'You have a new shared Hub update'$old$,
       $new$when to_jsonb(n)->>'workflow_event_id' is not null then coalesce((select case e.event_type when 'task_assigned' then 'New task assigned' when 'plan_submitted' then 'Department plan submitted' when 'announcement_published' then 'New announcement' when 'meeting_withdrawn' then 'Meeting invitation withdrawn' when 'meeting_changed' then 'Meeting invitation updated' when 'game_response' then 'Game challenge response' else 'Hub update' end from public.workflow_notification_events e where e.id=(to_jsonb(n)->>'workflow_event_id')::bigint),'Hub update')$new$),
      ('approval notification label',
       $old$when to_jsonb(n)->>'approval_id' is not null then 'An approval request needs your attention'$old$,
       $new$when to_jsonb(n)->>'approval_id' is not null then coalesce((select case r.status when 'approved' then 'Request approved' when 'rejected' then 'Request rejected' when 'changes_requested' then 'Changes requested' else 'New approval request' end from public.approval_requests r where r.id=(to_jsonb(n)->>'approval_id')::uuid),'Approval request update')$new$),
      ('approval notification destination',
       $old$when to_jsonb(n)->>'approval_id' is not null then '/dashboard/approvals'$old$,
       $new$when to_jsonb(n)->>'approval_id' is not null then case
        when exists(select 1 from public.staff_memberships m where m.user_id=q.recipient_id and m.role='staff' and m.status='active')
          then '/dashboard/requests?request='||(to_jsonb(n)->>'approval_id')
        else '/dashboard/approvals?'||case when exists(select 1 from public.approval_requests r where r.id=(to_jsonb(n)->>'approval_id')::uuid and r.assigned_reviewer_id=q.recipient_id) then 'view=review&' else '' end||'request='||(to_jsonb(n)->>'approval_id') end$new$)
    ) as replacements(label,old_text,new_text)
  loop
    occurrences:=(length(changed)-length(replace(changed,replacement.old_text,'')))/length(replacement.old_text);
    if occurrences<>1 then raise exception 'Web Push replacement % expected exactly one match; found %',replacement.label,occurrences; end if;
    changed:=replace(changed,replacement.old_text,replacement.new_text);
  end loop;
  if changed=src then raise exception 'No Web Push function changes were applied'; end if;
  execute changed;
end $$;


-- Begin former 20261218001300: announcement tracking and internal references.
do $$ begin
  if to_regclass('public.announcements') is null
    or to_regclass('public.announcement_revisions') is null
    or to_regclass('public.announcement_acknowledgements') is null
    or to_regclass('public.staff_memberships') is null
    or to_regclass('public.staff_department_assignments') is null
    or to_regclass('public.client_directory') is null
    or to_regclass('storage.objects') is null
    or not exists(select 1 from information_schema.columns where table_schema='storage' and table_name='objects' and column_name='bucket_id')
    or not exists(select 1 from information_schema.columns where table_schema='storage' and table_name='objects' and column_name='name')
    or not exists(select 1 from information_schema.columns where table_schema='storage' and table_name='objects' and column_name='owner_id')
    or to_regprocedure('eba_private.announcement_recipient_access(uuid,integer)') is null
    or to_regprocedure('eba_private.connect_is_active(uuid)') is null
    or to_regprocedure('eba_private.hub_is_active()') is null then
    raise exception 'Announcement tracking and client reference prerequisites are missing';
  end if;
end $$;

-- Published revision audience and first-action timestamps are immutable history.
create table public.announcement_recipient_tracking (
  announcement_id uuid not null,
  revision integer not null,
  recipient_id uuid not null references auth.users(id),
  recipient_name text not null,
  departments text[] not null default '{}',
  intended_at timestamptz,
  first_viewed_at timestamptz,
  acknowledged_at timestamptz,
  primary key (announcement_id,revision,recipient_id),
  foreign key (announcement_id,revision) references public.announcement_revisions(announcement_id,revision)
);
create index announcement_tracking_page_idx on public.announcement_recipient_tracking
  (announcement_id,revision,intended_at desc,recipient_name,recipient_id);
alter table public.announcement_recipient_tracking enable row level security;
revoke all on public.announcement_recipient_tracking from public,anon,authenticated;
grant select on public.announcement_recipient_tracking to authenticated;
create policy "Recipients and management read announcement tracking"
  on public.announcement_recipient_tracking for select to authenticated
  using ((recipient_id=(select auth.uid()) and eba_private.connect_is_active((select auth.uid())))
    or eba_private.announcement_active());

-- Existing acknowledgements are retained; unknown historical audiences/views remain unknown.
insert into public.announcement_recipient_tracking
  (announcement_id,revision,recipient_id,recipient_name,acknowledged_at)
select k.announcement_id,k.revision,k.user_id,
  coalesce(nullif(p.name,''),nullif(cp.display_name,''),'Former staff member'),k.acknowledged_at
from public.announcement_acknowledgements k
left join public.staff_access_profiles p on p.user_id=k.user_id
left join public.connect_profiles cp on cp.user_id=k.user_id
on conflict (announcement_id,revision,recipient_id) do nothing;

create function eba_private.announcement_snapshot_recipients()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if new.action<>'published' then return new; end if;
  insert into public.announcement_recipient_tracking
    (announcement_id,revision,recipient_id,recipient_name,departments,intended_at)
  select new.announcement_id,new.revision,m.user_id,
    coalesce(nullif(p.name,''),nullif(cp.display_name,''),'Staff member'),
    coalesce(d.departments,'{}'::text[]),new.created_at
  from public.staff_memberships m
  join auth.users u on u.id=m.user_id
  left join public.staff_access_profiles p on p.user_id=m.user_id
  left join public.connect_profiles cp on cp.user_id=m.user_id
  left join lateral (select array_agg(a.department order by a.department) departments
    from public.staff_department_assignments a where a.user_id=m.user_id) d on true
  join public.announcement_revisions r on r.announcement_id=new.announcement_id and r.revision=new.revision
  where m.status='active' and m.role in ('ceo','admin','hod','staff')
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=new.created_at)
    and (m.role not in ('hod','staff') or cardinality(coalesce(d.departments,'{}'::text[]))>0)
    and (r.audience_type='company' or coalesce(d.departments,'{}'::text[]) && r.departments)
  on conflict (announcement_id,revision,recipient_id) do nothing;
  return new;
end $$;
revoke all on function eba_private.announcement_snapshot_recipients() from public,anon,authenticated,service_role;
create trigger announcement_snapshot_recipients after insert on public.announcement_audit
  for each row execute function eba_private.announcement_snapshot_recipients();

create or replace function public.announcement_history()
returns table(id uuid,revision integer,title text,body text,audience_type text,departments text[],published_at timestamptz,expires_at timestamptz,acknowledged_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare person uuid:=(select auth.uid()); result record;
begin
  if not (eba_private.announcement_active() or eba_private.hod_dashboard_member(person)
    or eba_private.employee_announcement_member()) then raise exception 'Active workspace membership required'; end if;
  for result in
    select a.id,r.revision,r.title,r.body,r.audience_type,r.departments,r.published_at,r.expires_at,k.acknowledged_at
    from public.announcements a join public.announcement_revisions r
      on r.announcement_id=a.id and r.revision=a.current_revision
    left join public.announcement_acknowledgements k
      on k.announcement_id=a.id and k.revision=r.revision and k.user_id=person
    where eba_private.announcement_recipient_access(a.id,r.revision)
    order by r.published_at desc,a.id
  loop
    id:=result.id; revision:=result.revision; title:=result.title; body:=result.body;
    audience_type:=result.audience_type; departments:=result.departments; published_at:=result.published_at;
    expires_at:=result.expires_at; acknowledged_at:=result.acknowledged_at;
    return next;
  end loop;
end $$;

create function public.announcement_record_view(p_id uuid,p_revision integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare person uuid:=(select auth.uid()); viewed_at timestamptz:=clock_timestamp();
begin
  if not eba_private.announcement_recipient_access(p_id,p_revision) then raise exception 'Announcement unavailable'; end if;
  insert into public.announcement_recipient_tracking
    (announcement_id,revision,recipient_id,recipient_name,departments,first_viewed_at)
  values(p_id,p_revision,person,
    coalesce(nullif((select p.name from public.staff_access_profiles p where p.user_id=person),''),
      nullif((select cp.display_name from public.connect_profiles cp where cp.user_id=person),''),'Staff member'),
    coalesce((select array_agg(a.department order by a.department) from public.staff_department_assignments a where a.user_id=person),'{}'::text[]),
    viewed_at)
  on conflict (announcement_id,revision,recipient_id) do update
    set first_viewed_at=coalesce(announcement_recipient_tracking.first_viewed_at,excluded.first_viewed_at);
  return true;
end $$;

create or replace function public.announcement_acknowledge(p_id uuid,p_revision integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare person uuid:=(select auth.uid()); recorded_at timestamptz;
begin
  if not eba_private.announcement_recipient_access(p_id,p_revision) then raise exception 'Announcement unavailable'; end if;
  insert into public.announcement_acknowledgements(announcement_id,revision,user_id)
    values(p_id,p_revision,person) on conflict do nothing;
  select acknowledged_at into recorded_at from public.announcement_acknowledgements
    where announcement_id=p_id and revision=p_revision and user_id=person;
  insert into public.announcement_recipient_tracking
    (announcement_id,revision,recipient_id,recipient_name,departments,acknowledged_at)
  values(p_id,p_revision,person,
    coalesce(nullif((select p.name from public.staff_access_profiles p where p.user_id=person),''),
      nullif((select cp.display_name from public.connect_profiles cp where cp.user_id=person),''),'Staff member'),
    coalesce((select array_agg(a.department order by a.department) from public.staff_department_assignments a where a.user_id=person),'{}'::text[]),
    recorded_at)
  on conflict (announcement_id,revision,recipient_id) do update set
    acknowledged_at=coalesce(public.announcement_recipient_tracking.acknowledged_at,excluded.acknowledged_at);
  return true;
end $$;

create function public.announcement_tracking_summary(p_id uuid,p_revision integer)
returns jsonb language plpgsql security definer set search_path=''
as $$
begin
  if not eba_private.announcement_active() or not exists(select 1 from public.announcements a
    join public.announcement_revisions r on r.announcement_id=a.id and r.revision=p_revision where a.id=p_id) then
    raise insufficient_privilege;
  end if;
  return (select jsonb_build_object(
    'intended',count(*) filter(where intended_at is not null),
    'viewed',count(*) filter(where first_viewed_at is not null),
    'acknowledged',count(*) filter(where acknowledged_at is not null),
    'not_viewed',count(*) filter(where intended_at is not null and first_viewed_at is null),
    'awaiting_acknowledgement',count(*) filter(where intended_at is not null and acknowledged_at is null),
    'history_incomplete',count(*) filter(where intended_at is null))
    from public.announcement_recipient_tracking where announcement_id=p_id and revision=p_revision);
end $$;

create function public.announcement_tracking_page(p_id uuid,p_revision integer,p_offset integer default 0,
  p_search text default '',p_status text default 'all')
returns table(recipient_id uuid,recipient_name text,departments text[],intended_at timestamptz,
  first_viewed_at timestamptz,acknowledged_at timestamptz,recipient_status text,total_count bigint)
language plpgsql security definer set search_path=''
as $$
begin
  if not eba_private.announcement_active() or not exists(select 1 from public.announcements a
    join public.announcement_revisions r on r.announcement_id=a.id and r.revision=p_revision where a.id=p_id) then
    raise insufficient_privilege;
  end if;
  if p_status not in ('all','not_viewed','awaiting_acknowledgement','viewed','acknowledged','history_incomplete') then raise exception 'Invalid status'; end if;
  return query with filtered as (
    select t.recipient_id,t.recipient_name,t.departments,t.intended_at,t.first_viewed_at,t.acknowledged_at,
      case when t.intended_at is null then 'history_incomplete'
        when t.acknowledged_at is not null then 'acknowledged'
        when t.first_viewed_at is not null then 'awaiting_acknowledgement'
        when t.intended_at is not null then 'not_viewed' else 'history_incomplete' end status
    from public.announcement_recipient_tracking t where t.announcement_id=p_id and t.revision=p_revision
      and (coalesce(p_search,'')='' or t.recipient_name ilike '%'||left(p_search,120)||'%'
        or exists(select 1 from unnest(t.departments) d where d ilike '%'||left(p_search,120)||'%'))
      and (p_status='all' or (p_status='viewed' and t.first_viewed_at is not null)
        or (p_status='not_viewed' and t.intended_at is not null and t.first_viewed_at is null)
        or (p_status='awaiting_acknowledgement' and t.intended_at is not null and t.acknowledged_at is null)
        or (p_status='acknowledged' and t.intended_at is not null and t.acknowledged_at is not null)
        or (p_status='history_incomplete' and t.intended_at is null))
  ) select f.recipient_id,f.recipient_name,f.departments,f.intended_at,f.first_viewed_at,f.acknowledged_at,
      f.status,count(*) over() from filtered f order by f.recipient_name,f.recipient_id
      limit 50 offset greatest(0,least(coalesce(p_offset,0),100000));
end $$;
revoke all on function public.announcement_record_view(uuid,integer),public.announcement_tracking_summary(uuid,integer),public.announcement_tracking_page(uuid,integer,integer,text,text) from public,anon,authenticated;
grant execute on function public.announcement_record_view(uuid,integer),public.announcement_tracking_summary(uuid,integer),public.announcement_tracking_page(uuid,integer,integer,text,text) to authenticated;

-- Internal client reference fields and explicit access grants.
alter table public.client_directory
  add column website text,
  add column contacts jsonb not null default '[]'::jsonb,
  add column social_handles jsonb not null default '[]'::jsonb,
  add column public_links jsonb not null default '[]'::jsonb,
  add column brand_instructions text not null default '',
  add column brand_dos_donts text not null default '',
  add column servicing_notes text not null default '',
  add constraint client_directory_website_https check(website is null or website ~ '^https://[^[:space:]]+$'),
  add constraint client_directory_contacts_array check(jsonb_typeof(contacts)='array' and jsonb_array_length(contacts)<=50),
  add constraint client_directory_social_array check(jsonb_typeof(social_handles)='array' and jsonb_array_length(social_handles)<=50),
  add constraint client_directory_links_array check(jsonb_typeof(public_links)='array' and jsonb_array_length(public_links)<=50),
  add constraint client_directory_brand_text_limits check(length(brand_instructions)<=8000 and length(brand_dos_donts)<=8000 and length(servicing_notes)<=8000);

create function eba_private.client_contacts_valid(p_value jsonb)
returns boolean language sql immutable set search_path=''
as $$ select jsonb_typeof(p_value)='array' and jsonb_array_length(p_value)<=50 and not exists(
  select 1 from jsonb_array_elements(p_value) x(value) where jsonb_typeof(value)<>'object'
    or length(btrim(coalesce(value->>'name','')))=0 or length(value->>'name')>120
    or length(btrim(coalesce(value->>'role','')))=0 or length(value->>'role')>120
    or length(coalesce(value->>'email',''))>254 or (coalesce(value->>'email','')<>'' and value->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
    or length(coalesce(value->>'phone',''))>40 or (coalesce(value->>'phone','')<>'' and value->>'phone' !~ '^[+0-9(). -]+$')) $$;
create function eba_private.client_socials_valid(p_value jsonb)
returns boolean language sql immutable set search_path=''
as $$ select jsonb_typeof(p_value)='array' and jsonb_array_length(p_value)<=50 and not exists(
  select 1 from jsonb_array_elements(p_value) x(value) where jsonb_typeof(value)<>'object'
    or length(btrim(coalesce(value->>'platform','')))=0 or length(value->>'platform')>40
    or length(btrim(coalesce(value->>'handle','')))=0 or length(value->>'handle')>120) $$;
create function eba_private.client_links_valid(p_value jsonb)
returns boolean language sql immutable set search_path=''
as $$ select jsonb_typeof(p_value)='array' and jsonb_array_length(p_value)<=50 and not exists(
  select 1 from jsonb_array_elements(p_value) x(value) where jsonb_typeof(value)<>'object'
    or length(btrim(coalesce(value->>'label','')))=0 or length(value->>'label')>120
    or length(coalesce(value->>'url',''))>2048 or coalesce(value->>'url','') !~ '^https://[^[:space:]]+$') $$;
alter table public.client_directory
  add constraint client_directory_contacts_valid check(eba_private.client_contacts_valid(contacts)),
  add constraint client_directory_socials_valid check(eba_private.client_socials_valid(social_handles)),
  add constraint client_directory_public_links_valid check(eba_private.client_links_valid(public_links));
revoke all on function eba_private.client_contacts_valid(jsonb),eba_private.client_socials_valid(jsonb),eba_private.client_links_valid(jsonb) from public,anon,authenticated;
grant execute on function eba_private.client_contacts_valid(jsonb),eba_private.client_socials_valid(jsonb),eba_private.client_links_valid(jsonb) to authenticated,service_role;

create table public.client_reference_grants (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.client_directory(id) on delete cascade,
  user_id uuid references public.staff_memberships(user_id) on delete cascade,
  department text check(department is null or department in ('graphics','development','communications','events','marketing')),
  can_edit boolean not null default false,
  granted_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check ((user_id is not null and department is null) or (user_id is null and department is not null)),
  unique(client_id,user_id), unique(client_id,department)
);
create function eba_private.client_reference_validate_grant()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null or new.granted_by is distinct from auth.uid()
    or not eba_private.client_reference_manage() then
    raise insufficient_privilege using message='Management actor must match granted_by';
  end if;
  if new.user_id is not null and not exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=new.user_id and m.status='active' and m.role in ('ceo','admin','hod','staff')
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=clock_timestamp())
      and (m.role not in ('hod','staff') or exists(select 1 from public.staff_department_assignments d where d.user_id=m.user_id))) then
    raise exception 'Choose a current active staff member';
  end if;
  return new;
end $$;
revoke all on function eba_private.client_reference_validate_grant() from public,anon,authenticated,service_role;
create trigger client_reference_validate_grant before insert on public.client_reference_grants
  for each row execute function eba_private.client_reference_validate_grant();
create index client_reference_grants_user_idx on public.client_reference_grants(user_id,client_id) where user_id is not null;
create index client_reference_grants_department_idx on public.client_reference_grants(department,client_id) where department is not null;
create table public.client_reference_audit (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.client_directory(id) on delete cascade,
  actor_id uuid references auth.users(id),
  actor_kind text not null default 'user' check(actor_kind in ('user','service_role')),
  action text not null,
  created_at timestamptz not null default now(),
  changes jsonb not null default '{}'
);

create function eba_private.client_reference_manage()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=auth.uid() and m.role in ('ceo','admin') and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=clock_timestamp())) $$;
create function eba_private.client_reference_can_read(p_client uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select eba_private.client_reference_manage() or (eba_private.connect_is_active(auth.uid()) and exists(
  select 1 from public.client_reference_grants g where g.client_id=p_client and
    (g.user_id=auth.uid() or exists(select 1 from public.staff_department_assignments d
      where d.user_id=auth.uid() and d.department=g.department)))) $$;
create function eba_private.client_reference_can_edit(p_client uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select eba_private.client_reference_manage() or (eba_private.connect_is_active(auth.uid()) and exists(
  select 1 from public.client_reference_grants g where g.client_id=p_client and g.can_edit and
    (g.user_id=auth.uid() or exists(select 1 from public.staff_department_assignments d
      where d.user_id=auth.uid() and d.department=g.department)))) $$;
create function public.client_reference_permissions(p_client uuid)
returns jsonb language sql stable security definer set search_path=''
as $$ select jsonb_build_object('can_read',eba_private.client_reference_can_read(p_client),
  'can_edit',eba_private.client_reference_can_edit(p_client)) $$;
create function public.client_reference_staff_options()
returns table(user_id uuid,display_name text,role text,departments text[])
language sql stable security definer set search_path=''
as $$
  select m.user_id,coalesce(nullif(p.name,''),nullif(cp.display_name,''),'Staff member'),m.role,
    coalesce(d.departments,'{}'::text[])
  from public.staff_memberships m join auth.users u on u.id=m.user_id
  left join public.staff_access_profiles p on p.user_id=m.user_id
  left join public.connect_profiles cp on cp.user_id=m.user_id
  left join lateral (select array_agg(a.department order by a.department) departments
    from public.staff_department_assignments a where a.user_id=m.user_id) d on true
  where m.status='active' and m.role in ('ceo','admin','hod','staff')
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=clock_timestamp())
    and (m.role not in ('hod','staff') or cardinality(coalesce(d.departments,'{}'::text[]))>0)
    and eba_private.client_reference_manage()
  order by 2,1
$$;
revoke all on function eba_private.client_reference_manage(),eba_private.client_reference_can_read(uuid),eba_private.client_reference_can_edit(uuid) from public,anon,authenticated;
grant execute on function eba_private.client_reference_manage(),eba_private.client_reference_can_read(uuid),eba_private.client_reference_can_edit(uuid) to authenticated,service_role;
revoke all on function public.client_reference_permissions(uuid),public.client_reference_staff_options() from public,anon,authenticated;
grant execute on function public.client_reference_permissions(uuid) to authenticated;
grant execute on function public.client_reference_staff_options() to authenticated;

do $$ declare p record; c record; privilege_name text; grantee_name text; begin
  for p in select policyname from pg_policies where schemaname='public' and tablename='client_directory' loop
    execute format('drop policy %I on public.client_directory',p.policyname);
  end loop;
  revoke all on table public.client_directory from public,anon,authenticated;
  for c in select column_name from information_schema.columns where table_schema='public' and table_name='client_directory' loop
    foreach grantee_name in array array['public','anon','authenticated'] loop
      foreach privilege_name in array array['select','insert','update','references'] loop
        execute format('revoke %s (%I) on table public.client_directory from %s',privilege_name,c.column_name,grantee_name);
      end loop;
    end loop;
  end loop;
end $$;
grant select on public.client_directory to authenticated;
grant insert (name,primary_contact,email,phone,notes,website,contacts,social_handles,public_links,brand_instructions,brand_dos_donts,servicing_notes)
  on public.client_directory to authenticated;
grant update (name,primary_contact,email,phone,notes,website,contacts,social_handles,public_links,brand_instructions,brand_dos_donts,servicing_notes)
  on public.client_directory to authenticated;
create policy "Authorized client reference readers" on public.client_directory for select to authenticated
  using (deleted_at is null and eba_private.client_reference_can_read(id));
create policy "Management adds client references" on public.client_directory for insert to authenticated
  with check (eba_private.client_reference_manage());
create policy "Authorized client reference editors" on public.client_directory for update to authenticated
  using (deleted_at is null and eba_private.client_reference_can_edit(id)) with check (deleted_at is null and eba_private.client_reference_can_edit(id));

-- These are portal-only tables. Remove every historical permissive policy,
-- then expose history to authorized internal management only.
do $$ declare t text; p record; begin
  foreach t in array array['client_portal_invites','client_portal_access','client_portal_shares',
    'client_portal_audit','client_conversation_messages','client_message_reads'] loop
    for p in select policyname from pg_policies where schemaname='public' and tablename=t loop
      execute format('drop policy %I on public.%I',p.policyname,t);
    end loop;
    execute format('alter table public.%I enable row level security',t);
  end loop;
  for p in select policyname from pg_policies where schemaname='storage' and tablename='objects'
    and ((coalesce(qual,'')||coalesce(with_check,'')) ilike '%client-shared-files%'
      or (coalesce(qual,'')||coalesce(with_check,'')) ilike '%client_portal_has_access%') loop
    execute format('drop policy %I on storage.objects',p.policyname);
  end loop;
  if exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
    and (roles @> array['authenticated']::name[] or roles @> array['anon']::name[] or roles @> array['public']::name[])
    and ((cmd in ('SELECT','UPDATE','DELETE','ALL') and coalesce(qual,'') !~* 'bucket_id[[:space:]]*=[[:space:]]*''[^'']+''')
      or (cmd in ('INSERT','UPDATE','ALL') and coalesce(with_check,'') !~* 'bucket_id[[:space:]]*=[[:space:]]*''[^'']+'''))) then
    raise exception 'A browser storage.objects policy lacks a literal bucket equality and could bypass portal file lockout; review before install';
  end if;
end $$;

-- Remove any historical table- or column-level browser grants on portal-only
-- records, then restore only the columns used by the internal management UI.
-- RLS below still gates every read/write; no external portal role is granted.
do $$ declare t text; c record; grantee_name text; privilege_name text; begin
  foreach t in array array['client_portal_invites','client_portal_access','client_portal_shares',
    'client_portal_audit','client_conversation_messages','client_message_reads'] loop
    execute format('revoke all on table public.%I from public,anon,authenticated',t);
    for c in select column_name from information_schema.columns where table_schema='public' and table_name=t loop
      foreach grantee_name in array array['public','anon','authenticated'] loop
        foreach privilege_name in array array['select','insert','update','references'] loop
          execute format('revoke %s (%I) on table public.%I from %s',privilege_name,c.column_name,t,grantee_name);
        end loop;
      end loop;
    end loop;
  end loop;
end $$;
grant select (id,email,created_at,expires_at,used_at,revoked_at) on public.client_portal_invites to authenticated;
grant select (user_id,client_id,email,revoked_at) on public.client_portal_access to authenticated;
grant select (id,kind,title,revoked_at,created_at) on public.client_portal_shares to authenticated;
grant select (id,actor_email,action,target_id,created_at) on public.client_portal_audit to authenticated;
grant select on public.client_conversation_messages to authenticated;
grant insert (client_id,sender_side,body,request_id) on public.client_conversation_messages to authenticated;
grant select on public.client_message_reads to authenticated;
grant insert (message_id) on public.client_message_reads to authenticated;

create policy "Management sees client invitations" on public.client_portal_invites for select to authenticated
  using (eba_private.client_reference_manage());
create policy "Management sees portal access history" on public.client_portal_access for select to authenticated
  using (eba_private.client_reference_manage());
create policy "Management sees portal sharing history" on public.client_portal_shares for select to authenticated
  using (eba_private.client_reference_manage());
create policy "Management sees client portal audit" on public.client_portal_audit for select to authenticated
  using (eba_private.client_reference_manage());
create policy "Management reads retained client conversations" on public.client_conversation_messages
  for select to authenticated using (eba_private.client_reference_manage());
create policy "Admins write internal client conversation history" on public.client_conversation_messages
  for insert to authenticated with check (sender_side='staff' and eba_private.client_directory_can_write()
    and exists(select 1 from public.client_directory c where c.id=client_id));
create policy "Management reads own client message receipts" on public.client_message_reads for select to authenticated
  using (user_id=(select auth.uid()) and eba_private.client_reference_manage());
create policy "Management marks retained client messages read" on public.client_message_reads for insert to authenticated
  with check (user_id=(select auth.uid()) and eba_private.client_reference_manage()
    and exists(select 1 from public.client_conversation_messages m where m.id=message_id));

create policy "Management reads retained legacy client files" on storage.objects for select to authenticated
  using(bucket_id='client-shared-files' and eba_private.client_directory_can_write());
-- The legacy share table deliberately withholds object_path from browser roles.
-- Keep historical shared files undeletable without granting column access by
-- answering only an Admin-authorized yes/no question inside this helper.
create function eba_private.client_portal_path_has_history(p_object_path text)
returns boolean language plpgsql stable security definer set search_path=''
as $$
begin
  if not eba_private.client_reference_manage() then
    raise insufficient_privilege using message='Management access required';
  end if;
  return exists(select 1 from public.client_portal_shares s where s.object_path=p_object_path);
end $$;
revoke all on function eba_private.client_portal_path_has_history(text) from public,anon,authenticated,service_role;
grant execute on function eba_private.client_portal_path_has_history(text) to authenticated;
create policy "Admins delete unshared legacy client files" on storage.objects for delete to authenticated
  using(bucket_id='client-shared-files' and eba_private.client_directory_can_write()
    and not eba_private.client_portal_path_has_history(storage.objects.name));

alter table public.client_reference_grants enable row level security;
alter table public.client_reference_audit enable row level security;
revoke all on public.client_reference_grants,public.client_reference_audit from public,anon,authenticated;
grant select,insert,delete on public.client_reference_grants to authenticated;
grant select on public.client_reference_audit to authenticated;
create policy "Management manages client reference grants" on public.client_reference_grants for all to authenticated
  using (eba_private.client_reference_manage()) with check (eba_private.client_reference_manage());
create policy "Authorized staff read client reference audit" on public.client_reference_audit for select to authenticated
  using (eba_private.client_reference_can_read(client_id));
grant select (website,contacts,social_handles,public_links,brand_instructions,brand_dos_donts,servicing_notes)
  on public.client_directory to authenticated;
create or replace function public.search_client_directory(p_query text, p_offset integer)
returns table (id uuid, name text, primary_contact text)
language sql stable security invoker set search_path=''
as $$
  select c.id,c.name,c.primary_contact from public.client_directory c
  where coalesce(p_query,'')='' or strpos(lower(c.name),lower(left(p_query,160)))>0
    or strpos(lower(coalesce(c.primary_contact,'')),lower(left(p_query,160)))>0
    or strpos(lower(coalesce(c.contacts,'[]'::jsonb)::text),lower(left(p_query,160)))>0
    or strpos(lower(coalesce(c.social_handles,'[]'::jsonb)::text),lower(left(p_query,160)))>0
  order by lower(c.name),c.id limit 26 offset greatest(0,least(coalesce(p_offset,0),250000));
$$;
revoke all on function public.search_client_directory(text,integer) from public,anon,authenticated;
grant execute on function public.search_client_directory(text,integer) to authenticated;
grant insert (website,contacts,social_handles,public_links,brand_instructions,brand_dos_donts,servicing_notes)
  on public.client_directory to authenticated;
grant update (website,contacts,social_handles,public_links,brand_instructions,brand_dos_donts,servicing_notes)
  on public.client_directory to authenticated;
create table public.client_reference_assets (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.client_directory(id) on delete cascade,
  asset_type text not null check(asset_type in ('logo','background','brand_guide','brand_asset','media_kit','portfolio','reference')),
  object_path text not null unique,
  filename text not null check(length(filename) between 1 and 180),
  content_type text not null check(content_type in ('application/pdf','image/jpeg','image/png','image/webp')),
  size_bytes integer not null check(size_bytes between 1 and 10000000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint client_reference_asset_path_matches_ids check(object_path=client_id::text||'/'||id::text)
);
create index client_reference_assets_client_idx on public.client_reference_assets(client_id,created_at desc);
alter table public.client_reference_assets enable row level security;
revoke all on public.client_reference_assets from public,anon,authenticated;
grant select,insert,delete on public.client_reference_assets to authenticated;
create policy "Authorized staff access client reference assets" on public.client_reference_assets for select to authenticated
  using (object_path=client_id::text||'/'||id::text and eba_private.client_reference_can_read(client_id));
create policy "Authorized editors add client reference assets" on public.client_reference_assets for insert to authenticated
  with check (eba_private.client_reference_can_edit(client_id) and created_by=auth.uid());
create policy "Authorized editors remove client reference assets" on public.client_reference_assets for delete to authenticated
  using (object_path=client_id::text||'/'||id::text and eba_private.client_reference_can_edit(client_id));

create function eba_private.client_reference_validate_asset()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null or new.created_by is distinct from auth.uid()
    or new.object_path is distinct from (new.client_id::text||'/'||new.id::text)
    or not eba_private.client_reference_can_edit(new.client_id)
    or not exists(select 1 from storage.objects o where o.bucket_id='client-reference-assets'
      and o.name=new.object_path and to_jsonb(o)->>'owner_id'=auth.uid()::text) then
    raise insufficient_privilege using message='Asset metadata must match this editor-owned upload and client';
  end if;
  return new;
end $$;
revoke all on function eba_private.client_reference_validate_asset() from public,anon,authenticated,service_role;
create trigger client_reference_validate_asset before insert or update on public.client_reference_assets
  for each row execute function eba_private.client_reference_validate_asset();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('client-reference-assets','client-reference-assets',false,10000000,
  array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=10000000,allowed_mime_types=excluded.allowed_mime_types;
-- Legacy files are retained, but their bucket must not serve public URLs.
update storage.buckets set public=false where id='client-shared-files';
create policy "Authorized client editors upload reference assets" on storage.objects for insert to authenticated
  with check(bucket_id='client-reference-assets' and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and owner_id::text=auth.uid()::text and exists(select 1 from public.client_directory c
      where c.id::text=split_part(storage.objects.name,'/',1) and eba_private.client_reference_can_edit(c.id)));
create policy "Authorized client staff read reference assets" on storage.objects for select to authenticated
  using(bucket_id='client-reference-assets' and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and exists(select 1 from public.client_reference_assets a where a.object_path=name
      and a.client_id::text=split_part(name,'/',1) and a.id::text=split_part(name,'/',2)
      and eba_private.client_reference_can_read(a.client_id)));
create policy "Authorized client editors delete reference assets" on storage.objects for delete to authenticated
  using(bucket_id='client-reference-assets' and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and exists(select 1 from public.client_directory c
      where c.id::text=split_part(storage.objects.name,'/',1) and eba_private.client_reference_can_edit(c.id))
    and (exists(select 1 from public.client_reference_assets a where a.object_path=name
      and a.client_id::text=split_part(name,'/',1) and a.id::text=split_part(name,'/',2)
      and eba_private.client_reference_can_edit(a.client_id))
      or (owner_id::text=auth.uid()::text
        and not exists(select 1 from public.client_reference_assets a where a.object_path=name))));

create function eba_private.audit_client_reference_change()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if tg_op='INSERT' then
    insert into public.client_reference_audit(client_id,actor_id,actor_kind,action,changes)
      values(new.id,auth.uid(),case when auth.uid() is null then 'service_role' else 'user' end,'client_created',to_jsonb(new)-'id');
    return new;
  end if;
  if to_jsonb(old) is distinct from to_jsonb(new) then
    insert into public.client_reference_audit(client_id,actor_id,actor_kind,action,changes)
      values(new.id,auth.uid(),case when auth.uid() is null then 'service_role' else 'user' end,'client_updated',jsonb_build_object('before',to_jsonb(old)-'id','after',to_jsonb(new)-'id'));
  end if;
  return new;
end $$;
revoke all on function eba_private.audit_client_reference_change() from public,anon,authenticated,service_role;
create trigger audit_client_reference_change after insert or update on public.client_directory
  for each row execute function eba_private.audit_client_reference_change();

create function eba_private.audit_client_reference_grant_change()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  insert into public.client_reference_audit(client_id,actor_id,actor_kind,action,changes)
  values(coalesce(new.client_id,old.client_id),auth.uid(),case when auth.uid() is null then 'service_role' else 'user' end,
    case when tg_op='DELETE' then 'access_revoked' else 'access_granted' end,
    case when tg_op='DELETE' then to_jsonb(old)-'client_id' else to_jsonb(new)-'client_id' end);
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function eba_private.audit_client_reference_grant_change() from public,anon,authenticated,service_role;
create trigger audit_client_reference_grant_change after insert or delete on public.client_reference_grants
  for each row execute function eba_private.audit_client_reference_grant_change();

create function eba_private.audit_client_reference_asset_change()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  insert into public.client_reference_audit(client_id,actor_id,actor_kind,action,changes)
  values(coalesce(new.client_id,old.client_id),auth.uid(),case when auth.uid() is null then 'service_role' else 'user' end,
    case when tg_op='DELETE' then 'asset_removed' else 'asset_added' end,
    case when tg_op='DELETE' then to_jsonb(old)-'client_id' else to_jsonb(new)-'client_id' end);
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function eba_private.audit_client_reference_asset_change() from public,anon,authenticated,service_role;
create trigger audit_client_reference_asset_change after insert or delete on public.client_reference_assets
  for each row execute function eba_private.audit_client_reference_asset_change();


-- Disable all external Client Portal entrypoints while retaining portal rows,
-- shares, messages, files and audit history. Internal client reference grants
-- and their separate storage bucket/policies remain unchanged.
create or replace function eba_private.client_portal_has_access(p_client uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select false $$;
revoke all on function eba_private.client_portal_has_access(uuid) from public,anon,authenticated,service_role;
grant execute on function eba_private.client_portal_has_access(uuid) to authenticated;

create or replace function public.current_client_portal_id()
returns uuid language sql stable security invoker set search_path=''
as $$ select null::uuid $$;
revoke all on function public.current_client_portal_id() from public,anon,authenticated,service_role;

create or replace function eba_private.accept_client_portal_invite(p_hash text)
returns text language sql security definer set search_path=''
as $$ select 'disabled'::text $$;
revoke all on function eba_private.accept_client_portal_invite(text) from public,anon,authenticated,service_role;
create or replace function public.accept_client_portal_invite(p_hash text)
returns text language sql security invoker set search_path=''
as $$ select 'disabled'::text $$;
revoke all on function public.accept_client_portal_invite(text) from public,anon,authenticated,service_role;

-- Keep Admin revocation controls for historical cleanup, but no role can issue
-- new invites, grant access, or create external project/file shares via RPC.
revoke all on function eba_private.manage_client_portal(uuid,text,jsonb) from public,anon,authenticated,service_role;
create or replace function public.manage_client_portal(p_client uuid,p_action text,p_data jsonb)
returns text language plpgsql security definer set search_path=''
as $$
begin
  if not eba_private.client_directory_can_write() then raise insufficient_privilege; end if;
  if p_action is null or p_action not in ('invite_revoked','access_revoked','share_revoked') then return 'portal-disabled'; end if;
  return eba_private.manage_client_portal(p_client,p_action,p_data);
end
$$;
revoke all on function public.manage_client_portal(uuid,text,jsonb) from public,anon,service_role;
grant execute on function public.manage_client_portal(uuid,text,jsonb) to authenticated;

do $$ begin
  if to_regclass('public.staff_memberships') is null
    or to_regclass('public.staff_access_audit') is null
    or to_regclass('public.employee_project_tasks') is null
    or to_regclass('public.department_plan_items') is null
    or to_regclass('public.department_plans') is null
    or to_regprocedure('public.staff_access_control(text,uuid,jsonb)') is null
    or to_regclass('public.web_push_subscriptions') is null
    or to_regclass('public.web_push_outbox') is null then
    raise exception 'Staff deactivation lifecycle prerequisites are missing';
  end if;
end $$;

alter table public.staff_memberships
  add column deactivated_at timestamptz,
  add column deactivated_by uuid references auth.users(id) on delete set null,
  add column deactivation_reason text check(deactivation_reason is null or length(deactivation_reason)<=500),
  add column deactivation_prior_ban timestamptz,
  add constraint staff_membership_deactivation_state check(
    deactivated_at is not null or (deactivated_by is null and deactivation_reason is null and deactivation_prior_ban is null));

-- Begin former 20261218001400: staff deactivation lifecycle.
create or replace function public.staff_access_deactivate(p_actor uuid,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='2s'
as $$
declare v_target uuid; v_actor_role text; v_member public.staff_memberships; v_account auth.users; v_reason text;
begin
  perform pg_advisory_xact_lock(1911191300);
  select m.role into v_actor_role from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=p_actor and m.status='active' and m.role in ('ceo','admin')
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=clock_timestamp());
  if v_actor_role is null then raise insufficient_privilege; end if;
  if (p_data->>'confirm') is distinct from 'true' then raise exception 'Confirm deactivation first'; end if;
  if coalesce(p_data->>'version','') !~ '^[1-9][0-9]*$' then raise exception 'Refresh this staff record before changing it'; end if;
  v_target:=(p_data->>'id')::uuid;
  if v_target=p_actor then raise exception 'Cannot deactivate your own account'; end if;
  v_reason:=nullif(btrim(p_data->>'reason'),'');
  if length(v_reason)>500 then raise exception 'Reason must be 500 characters or fewer'; end if;
  select * into v_member from public.staff_memberships where user_id=v_target for update;
  if not found or v_member.role not in ('staff','hod') then raise exception 'Staff record unavailable'; end if;
  if v_member.access_version is distinct from (p_data->>'version')::integer then raise exception 'Staff record changed'; end if;
  if v_member.status='inactive' then return jsonb_build_object('ok',true,'already_inactive',true); end if;
  select * into v_account from auth.users where id=v_target;
  update public.staff_memberships set status='inactive',access_version=access_version+1,
    deactivated_at=clock_timestamp(),deactivated_by=p_actor,deactivation_reason=v_reason,deactivation_prior_ban=v_account.banned_until
    where user_id=v_target;
  update public.web_push_outbox set status='skipped',locked_until=null,claim_token=null
    where recipient_id=v_target and status in ('pending','leased');
  insert into public.staff_access_audit(actor,action,target,changes)
  values(p_actor,'deactivate',v_account.email,jsonb_build_object('reason',v_reason,'role',v_member.role,
    'departments',(select jsonb_agg(d.department order by d.department) from public.staff_department_assignments d where d.user_id=v_target),
    'unfinished_employee_tasks',(select count(*) from public.employee_project_tasks t where t.assignee_user_id=v_target and t.status<>'completed'),
    'unfinished_department_tasks',(select count(*) from public.department_plan_items t where t.assignee_user_id=v_target and t.status<>'completed')));
  return jsonb_build_object('ok',true,'deactivated_at',clock_timestamp());
end $$;

create function public.staff_access_reactivate(p_actor uuid,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='2s'
as $$
declare v_actor_role text; v_target uuid; v_member public.staff_memberships;
begin
  perform pg_advisory_xact_lock(1911191300);
  select m.role into v_actor_role from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=p_actor and m.status='active' and m.role in ('ceo','admin')
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=clock_timestamp());
  if v_actor_role is null then raise insufficient_privilege; end if;
  if coalesce(p_data->>'version','') !~ '^[1-9][0-9]*$' then raise exception 'Refresh this staff record before changing it'; end if;
  v_target:=(p_data->>'id')::uuid;
  if v_target=p_actor then raise exception 'Cannot change your own access'; end if;
  select * into v_member from public.staff_memberships where user_id=v_target for update;
  if not found or v_member.role not in ('staff','hod') or v_member.status<>'inactive'
    or v_member.access_version is distinct from (p_data->>'version')::integer then raise exception 'Staff record changed'; end if;
  if not exists(select 1 from auth.users u where u.id=v_target and u.email_confirmed_at is not null
    and u.deleted_at is null and lower(u.email) ~ '^[^@]+@enibrand[.]com$') then raise exception 'Verified company account required'; end if;
  update public.staff_memberships set status='active',access_version=access_version+1 where user_id=v_target;
  insert into public.staff_access_audit(actor,action,target,changes)
    select p_actor,'reactivate',u.email,jsonb_build_object('deactivation_record_retained',true)
    from auth.users u where u.id=v_target;
  return jsonb_build_object('ok',true);
end $$;

create function public.staff_access_deactivation_impact(p_actor uuid,p_target uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare result jsonb;
begin
  if not exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=p_actor and m.status='active' and m.role in ('ceo','admin')
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=clock_timestamp()))
    or not exists(select 1 from public.staff_memberships m where m.user_id=p_target and m.status='active' and m.role in ('staff','hod')) then
    raise insufficient_privilege;
  end if;
  select jsonb_build_object('employee_task_count',(select count(*) from public.employee_project_tasks t
      where (t.assignee_user_id=p_target or t.assigned_by=p_target) and t.status<>'completed'),
    'department_task_count',(select count(*) from public.department_plan_items t
      where (t.assignee_user_id=p_target or t.assigned_by=p_target) and t.status<>'completed'),
    'employee_tasks',coalesce((select jsonb_agg(x) from (
      select t.id,t.title,t.due_date,t.status,'Projects'::text as source,
        case when t.assignee_user_id=p_target and t.assigned_by=p_target then 'Personal task'
          when t.assignee_user_id=p_target then 'Assigned to them' else 'Assigned by them' end as relation
      from public.employee_project_tasks t where (t.assignee_user_id=p_target or t.assigned_by=p_target)
        and t.status<>'completed' order by t.due_date nulls last,t.created_at desc limit 100)x),'[]'),
    'department_tasks',coalesce((select jsonb_agg(x) from (
      select t.id,t.title,t.due_date,t.status,p.title as plan,p.department,'Department plan'::text as source,
        case when t.assignee_user_id=p_target and t.assigned_by=p_target then 'Personal task'
          when t.assignee_user_id=p_target then 'Assigned to them' else 'Assigned by them' end as relation
      from public.department_plan_items t join public.department_plans p on p.id=t.plan_id
      where (t.assignee_user_id=p_target or t.assigned_by=p_target) and t.status<>'completed'
      order by t.due_date nulls last,t.id limit 100)x),'[]'))
    into result;
  return result;
end $$;

revoke all on function public.staff_access_deactivate(uuid,jsonb),public.staff_access_reactivate(uuid,jsonb),public.staff_access_deactivation_impact(uuid,uuid) from public,anon,authenticated;
grant execute on function public.staff_access_deactivate(uuid,jsonb),public.staff_access_reactivate(uuid,jsonb),public.staff_access_deactivation_impact(uuid,uuid) to service_role;

notify pgrst,'reload schema';
commit;
