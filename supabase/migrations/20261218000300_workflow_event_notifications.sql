begin;

-- This workflow migration depends on task events (00200), task reminders and
-- Web Push (17001000/17001800), announcement publishing (17000800), calendar
-- scope (16000200), and the corrected Games invitation schema (17000700 and
-- 17001400). 00200 alone is not a complete hosted-baseline prerequisite.
do $$ begin
  if to_regclass('public.hub_notifications') is null
    or to_regprocedure('eba_private.connect_is_active(uuid)') is null
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='department_plans' and column_name in ('id','status','submitted_by','version') group by table_schema,table_name having count(*)=4)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='employee_project_tasks' and column_name in ('id','assignee_user_id','assigned_by','assignment_version') group by table_schema,table_name having count(*)=4)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='calendar_occurrences' and column_name in ('id','organizer_id','attendee_ids','version','status') group by table_schema,table_name having count(*)=5)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='announcements' and column_name in ('id','author_id','status','current_revision') group by table_schema,table_name having count(*)=4)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='game_invites' and column_name in ('room_id','user_id','invited_by','status','responded_at') group by table_schema,table_name having count(*)=5)
    or to_regprocedure('eba_private.department_task_recipient_access(uuid,uuid)') is null
    or to_regprocedure('public.web_push_claim_outbox(integer)') is null
    or to_regprocedure('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)') is null then
    raise exception 'Workflow notification prerequisites are missing; run the read-only preflight first';
  end if;
end $$;

-- Immutable, versioned event rows allow distinct genuine transitions while
-- making retries idempotent. Inbox rows retain no private message/plan content.
create table public.workflow_notification_events (
  id bigint generated always as identity primary key,
  event_type text not null check(event_type in ('plan_submitted','task_assigned','announcement_published','meeting_changed','meeting_withdrawn','game_response')),
  record_id uuid not null,
  revision bigint not null check(revision>0),
  target_path text not null check(target_path ~ '^/dashboard/[a-z0-9/?=#&.-]+$'),
  actor_id uuid not null references auth.users(id),
  recipient_id uuid not null references auth.users(id),
  created_at timestamptz not null default statement_timestamp(),
  unique(event_type,record_id,revision,recipient_id),
  check(actor_id<>recipient_id)
);
alter table public.workflow_notification_events enable row level security;
revoke all on public.workflow_notification_events from public,anon,authenticated;
grant select on public.workflow_notification_events to authenticated;
alter table public.hub_notifications add column workflow_event_id bigint references public.workflow_notification_events(id) on delete cascade;
do $$ declare old_check text; begin
  select pg_get_expr(conbin,conrelid) into old_check from pg_constraint
   where conrelid='public.hub_notifications'::regclass and conname='hub_notifications_check';
  if old_check is null then raise exception 'Notification payload constraint missing; inspect read-only preflight'; end if;
  alter table public.hub_notifications drop constraint hub_notifications_check;
  execute format($constraint$alter table public.hub_notifications add constraint hub_notifications_check check(
    (workflow_event_id is null and (%s)) or
    (workflow_event_id is not null and approval_id is null and message_id is null and conversation_id is null
      and coalesce(to_jsonb(hub_notifications)->>'client_message_id','')=''
      and coalesce(to_jsonb(hub_notifications)->>'calendar_occurrence_id','')=''
      and coalesce(to_jsonb(hub_notifications)->>'calendar_revision','')=''
      and coalesce(to_jsonb(hub_notifications)->>'calendar_lead_minutes','')=''
      and coalesce(to_jsonb(hub_notifications)->>'game_room_id','')=''
      and coalesce(to_jsonb(hub_notifications)->>'task_reminder_id','')=''
      and coalesce(to_jsonb(hub_notifications)->>'employee_task_completion_event_id','')=''
      and coalesce(to_jsonb(hub_notifications)->>'department_task_completion_event_id','')='')
  )$constraint$,old_check);
end $$;
create unique index hub_workflow_notification_once on public.hub_notifications(recipient_id,workflow_event_id) where workflow_event_id is not null;
grant select(workflow_event_id) on public.hub_notifications to authenticated;
grant insert(recipient_id,workflow_event_id,created_at) on public.hub_notifications to service_role;

create function eba_private.workflow_event_recipient_current(p_event bigint,p_person uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare e public.workflow_notification_events;
begin
  select * into e from public.workflow_notification_events where id=p_event and recipient_id=p_person;
  if not found or e.target_path !~ '^/dashboard/[a-z0-9/?=#&.-]+$' or not eba_private.connect_is_active(p_person) then return false; end if;
  if e.event_type='plan_submitted' then
    return exists(select 1 from public.department_plans p join public.staff_memberships m on m.user_id=p_person and m.status='active' and m.role in('ceo','admin')
      where p.id=e.record_id and p.status='submitted' and p.version>=e.revision and p.submitted_by=e.actor_id);
  elsif e.event_type='task_assigned' then
    return exists(select 1 from public.employee_project_tasks t
      join public.staff_memberships m on m.user_id=e.actor_id and m.status='active' and m.role::text=t.assigned_by_role
      join auth.users u on u.id=m.user_id
      join public.staff_memberships assignee on assignee.user_id=p_person and assignee.status='active' and assignee.role in('staff','hod','admin')
      where t.id=e.record_id and t.assignee_user_id=p_person and t.assignment_version=e.revision
          and t.assigned_by=e.actor_id and t.assigned_by_role in('ceo','admin','hod')
          and u.email_confirmed_at is not null and lower(u.email) ~ '^[^@]+@enibrand[.]com$'
          and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()))
      or exists(select 1 from public.department_plan_items i join public.department_plans p on p.id=i.plan_id
        where i.id=e.record_id and p.status='submitted' and i.assignee_user_id=p_person and i.assigned_at is not null
          and i.assigned_by=e.actor_id and i.assigned_by_role in('ceo','admin','hod')
          and floor(extract(epoch from i.assigned_at)*1000000)::bigint=e.revision
          and (i.assigned_by_role in('ceo','admin') or eba_private.hod_in_department(e.actor_id,p.department))
          and eba_private.department_task_recipient_access(i.id,p_person)
          and exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
            where m.user_id=e.actor_id and m.status='active' and m.role::text=i.assigned_by_role
              and u.email_confirmed_at is not null and lower(u.email) ~ '^[^@]+@enibrand[.]com$'
              and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())));
  elsif e.event_type='announcement_published' then
    return exists(select 1 from public.announcements a join public.announcement_revisions r
      on r.announcement_id=a.id and r.revision=a.current_revision
      where a.id=e.record_id and a.status='published' and r.revision=e.revision and r.published_at is not null
        and r.superseded_at is null and r.archived_at is null and (r.expires_at is null or r.expires_at>statement_timestamp())
        and (r.audience_type='company' or exists(select 1 from public.staff_department_assignments d
          where d.user_id=p_person and d.department=any(r.departments))));
  elsif e.event_type='meeting_changed' then
    return exists(select 1 from public.calendar_occurrences o where o.id=e.record_id and o.source is distinct from 'google'
      and o.version=e.revision and (p_person=any(o.attendee_ids) or o.organizer_id=p_person));
  elsif e.event_type='meeting_withdrawn' then
    -- The event is content-free. It records a previous authorized invitation
    -- and links only to the Calendar landing page after the invite is removed.
    return e.target_path='/dashboard/calendar' and exists(
      select 1 from public.calendar_occurrences o where o.id=e.record_id and o.source is distinct from 'google'
        and o.status='scheduled' and o.version=e.revision and o.organizer_id=e.actor_id
        and p_person<>o.organizer_id and not (p_person=any(coalesce(o.attendee_ids,'{}'::uuid[]))));
  elsif e.event_type='game_response' then
    return exists(select 1 from public.game_invites i where i.room_id=e.record_id and i.invited_by=p_person and i.status in('accepted','declined','expired'));
  end if;
  return false;
end $$;
revoke all on function eba_private.workflow_event_recipient_current(bigint,uuid) from public,anon,authenticated,service_role;
create function eba_private.workflow_event_visible_to_self(p_event bigint)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and eba_private.workflow_event_recipient_current(p_event,auth.uid())
$$;
revoke all on function eba_private.workflow_event_visible_to_self(bigint) from public,anon,authenticated,service_role;
grant execute on function eba_private.workflow_event_visible_to_self(bigint) to authenticated;
create policy "Read current workflow event alerts" on public.hub_notifications as restrictive for select to authenticated
  using(workflow_event_id is null or eba_private.workflow_event_visible_to_self(workflow_event_id));
create policy "Update current workflow event alerts" on public.hub_notifications as restrictive for update to authenticated
  using(workflow_event_id is null or eba_private.workflow_event_visible_to_self(workflow_event_id))
  with check(workflow_event_id is null or eba_private.workflow_event_visible_to_self(workflow_event_id));
create policy "Read own current workflow event details" on public.workflow_notification_events for select to authenticated
  using(recipient_id=(select auth.uid()) and eba_private.workflow_event_visible_to_self(id));

create function eba_private.emit_workflow_notification(p_type text,p_record uuid,p_revision bigint,p_actor uuid,p_recipient uuid)
returns void language plpgsql security definer set search_path='' as $$
declare event_id bigint; target text; recipient_role text;
begin
  if p_actor is null or p_recipient is null or p_actor=p_recipient or not eba_private.connect_is_active(p_recipient) then return; end if;
  select role::text into recipient_role from public.staff_memberships where user_id=p_recipient and status='active';
  if p_type='plan_submitted' then
    select format('/dashboard/projects?tab=department-plans&department=%s&period=%s&date=%s#plan-%s',p.department,p.period_kind,p.period_start,p.id)
      into target from public.department_plans p where p.id=p_record;
  elsif p_type='task_assigned' then target:=format('/dashboard/projects?tab=assigned-to-me#task-%s',p_record);
  elsif p_type='announcement_published' then
    target:=format('/dashboard/announcements%s#announcement-%s',case when recipient_role in('ceo','admin') then '?tab=for-me' else '' end,p_record);
  elsif p_type='meeting_changed' then target:=format('/dashboard/calendar?meeting=%s',p_record);
  elsif p_type='meeting_withdrawn' then target:='/dashboard/calendar';
  elsif p_type='game_response' then target:=format('/dashboard/games?room=%s',p_record);
  end if;
  if target is null or target !~ '^/dashboard/[a-z0-9/?=#&.-]+$' then return; end if;
  insert into public.workflow_notification_events(event_type,record_id,revision,target_path,actor_id,recipient_id)
    values(p_type,p_record,p_revision,target,p_actor,p_recipient)
    on conflict(event_type,record_id,revision,recipient_id) do nothing returning id into event_id;
  if event_id is null then select id into event_id from public.workflow_notification_events
    where event_type=p_type and record_id=p_record and revision=p_revision and recipient_id=p_recipient; end if;
  insert into public.hub_notifications(recipient_id,workflow_event_id) values(p_recipient,event_id) on conflict do nothing;
end $$;
revoke all on function eba_private.emit_workflow_notification(text,uuid,bigint,uuid,uuid) from public,anon,authenticated,service_role;

create function eba_private.notify_department_plan_submission()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status='submitted' and (tg_op='INSERT' or old.status is distinct from 'submitted') and new.submitted_by is not null then
    perform eba_private.emit_workflow_notification('plan_submitted',new.id,new.version,new.submitted_by,m.user_id)
      from public.staff_memberships m where m.status='active' and m.role in('ceo','admin') and m.user_id<>new.submitted_by
        and eba_private.connect_is_active(m.user_id);
    perform eba_private.emit_workflow_notification('task_assigned',i.id,floor(extract(epoch from i.assigned_at)*1000000)::bigint,i.assigned_by,i.assignee_user_id)
      from public.department_plan_items i where i.plan_id=new.id and i.assignee_user_id is not null
        and i.assigned_by is not null and i.assignee_user_id<>i.assigned_by and i.assigned_at is not null;
  end if;
  return new;
end $$;
revoke all on function eba_private.notify_department_plan_submission() from public,anon,authenticated,service_role;
create trigger notify_department_plan_submission after insert or update of status on public.department_plans
for each row execute function eba_private.notify_department_plan_submission();

create function eba_private.notify_employee_task_assignment()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.assignee_user_id is not null and new.assigned_by is not null
    and (tg_op='INSERT' or new.assignee_user_id is distinct from old.assignee_user_id)
    and new.assignee_user_id is distinct from new.assigned_by then
    perform eba_private.emit_workflow_notification('task_assigned',new.id,new.assignment_version,new.assigned_by,new.assignee_user_id);
  end if;
  return new;
end $$;
revoke all on function eba_private.notify_employee_task_assignment() from public,anon,authenticated,service_role;
create trigger notify_employee_task_assignment after insert or update of assignee_user_id on public.employee_project_tasks
for each row execute function eba_private.notify_employee_task_assignment();

create function eba_private.notify_department_item_assignment()
returns trigger language plpgsql security definer set search_path='' as $$
declare plan_status text; assigner uuid;
begin
  if new.assignee_user_id is not null and new.assigned_by is not null and new.assignee_user_id is distinct from new.assigned_by
    and (tg_op='INSERT' or new.assignee_user_id is distinct from old.assignee_user_id) then
    select status into plan_status from public.department_plans where id=new.plan_id;
    if plan_status='submitted' then
      perform eba_private.emit_workflow_notification('task_assigned',new.id,floor(extract(epoch from new.assigned_at)*1000000)::bigint,new.assigned_by,new.assignee_user_id);
    end if;
  end if;
  return new;
end $$;
revoke all on function eba_private.notify_department_item_assignment() from public,anon,authenticated,service_role;
create trigger notify_department_item_assignment after insert or update of assignee_user_id on public.department_plan_items
for each row execute function eba_private.notify_department_item_assignment();

create function eba_private.notify_announcement_published()
returns trigger language plpgsql security definer set search_path='' as $$
declare audience text; selected_departments text[]; publisher uuid;
begin
  if new.action<>'published' then return new; end if;
  select r.audience_type,r.departments,coalesce(r.published_by,a.author_id) into audience,selected_departments,publisher
    from public.announcements a join public.announcement_revisions r
      on r.announcement_id=a.id and r.revision=a.current_revision
    where a.id=new.announcement_id and a.status='published' and a.current_revision=new.revision;
  if publisher is null then return new; end if;
  perform eba_private.emit_workflow_notification('announcement_published',new.announcement_id,new.revision,publisher,m.user_id)
    from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.status='active' and m.user_id<>publisher and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and (audience='company' or exists(select 1 from public.staff_department_assignments d where d.user_id=m.user_id and d.department=any(selected_departments)));
  return new;
end $$;
revoke all on function eba_private.notify_announcement_published() from public,anon,authenticated,service_role;
create trigger notify_announcement_published after insert on public.announcement_audit
for each row execute function eba_private.notify_announcement_published();

create function eba_private.notify_meeting_changes()
returns trigger language plpgsql security definer set search_path='' as $$
declare attendee uuid; current_attendees uuid[]; previous_attendees uuid[];
begin
  -- Imported Google attendee lists remain private provider data.
  if new.source='google' or (tg_op='UPDATE' and old.source='google') then return new; end if;
  current_attendees:=coalesce(new.attendee_ids,'{}'::uuid[]);
  if tg_op='INSERT' then
    foreach attendee in array current_attendees loop
      perform eba_private.emit_workflow_notification('meeting_changed',new.id,new.version,new.organizer_id,attendee);
    end loop;
  elsif row(new.title,new.agenda,new.starts_at,new.ends_at,new.attendee_ids,new.status,new.join_url)
      is distinct from row(old.title,old.agenda,old.starts_at,old.ends_at,old.attendee_ids,old.status,old.join_url) then
    previous_attendees:=coalesce(old.attendee_ids,'{}'::uuid[]);
    foreach attendee in array current_attendees loop
      if attendee<>new.organizer_id then perform eba_private.emit_workflow_notification('meeting_changed',new.id,new.version,new.organizer_id,attendee); end if;
    end loop;
    foreach attendee in array coalesce((
      select array_agg(distinct prior_id order by prior_id) from unnest(previous_attendees) prior(prior_id)
      where not(prior_id=any(current_attendees))
    ),'{}'::uuid[]) loop
      if attendee<>new.organizer_id then
        perform eba_private.emit_workflow_notification('meeting_withdrawn',new.id,new.version,new.organizer_id,attendee);
      end if;
    end loop;
  end if;
  return new;
end $$;
revoke all on function eba_private.notify_meeting_changes() from public,anon,authenticated,service_role;
create trigger notify_meeting_changes after insert or update on public.calendar_occurrences for each row execute function eba_private.notify_meeting_changes();

create function eba_private.notify_game_response()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.status='pending' and new.status in('accepted','declined') and new.invited_by is not null then
    perform eba_private.emit_workflow_notification('game_response',new.room_id,floor(extract(epoch from coalesce(new.responded_at,statement_timestamp()))*1000000)::bigint,new.user_id,new.invited_by);
  end if;
  return new;
end $$;
revoke all on function eba_private.notify_game_response() from public,anon,authenticated,service_role;
create trigger notify_game_response after update of status on public.game_invites for each row execute function eba_private.notify_game_response();

-- Approval submission and decision producers already use approval_id. Keep
-- their established current-role policies and prevent submitter self-alerts.
create or replace function eba_private.notify_pending_approval()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status<>'pending' or (tg_op='UPDATE' and old.status='pending') then return new; end if;
  insert into public.hub_notifications(recipient_id,approval_id)
    select m.user_id,new.id from public.staff_memberships m
    where m.status='active' and m.role in('ceo','admin') and m.user_id is distinct from new.requester_id
      and eba_private.connect_is_active(m.user_id)
    on conflict(recipient_id,approval_id) do nothing;
  return new;
end $$;
revoke all on function eba_private.notify_pending_approval() from public,anon,authenticated,service_role;

create or replace function eba_private.notify_request_decision()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.status='pending' and new.status in('approved','rejected','changes_requested')
    and new.requester_id is not null and new.reviewer_id is distinct from new.requester_id then
    insert into public.hub_notifications(recipient_id,approval_id) values(new.requester_id,new.id)
      on conflict(recipient_id,approval_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function eba_private.notify_request_decision() from public,anon,authenticated,service_role;

-- Extend the existing fail-closed Web Push validator explicitly. A missing
-- event, stale recipient, invalid shape or unsupported event remains rejected.
do $$ declare src text; changed text; begin
  select replace(replace(pg_get_functiondef('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'::regprocedure),E'\r\n',E'\n'),E'\r',E'\n') into src;
  if src is null or position($needle$'department_task_completion_event_id'))$needle$ in src)=0 or position('if v_type_count<>1 then return false; end if;' in src)=0 then
    raise exception 'Expected fail-closed Web Push validator shape not found; inspect migration 20261217001800 and pending task updates';
  end if;
  changed:=replace(src,$old$'department_task_completion_event_id'))$old$,$new$'department_task_completion_event_id','workflow_event_id'))$new$);
  changed:=replace(changed,$old$  if v_type_count<>1 then return false; end if;$old$,
    $new$  if p_notification->>'workflow_event_id' is not null then
    if eba_private.web_push_try_bigint(p_notification->>'workflow_event_id') is null then return false; end if;
    v_type_count:=v_type_count+1;
  end if;
  if v_type_count<>1 then return false; end if;$new$);
  changed:=replace(changed,$old$  if v_message_id is not null then$old$,
    $new$  if p_notification->>'workflow_event_id' is not null then
    if not eba_private.workflow_event_recipient_current(eba_private.web_push_try_bigint(p_notification->>'workflow_event_id'),p_person) then return false; end if;
  elsif v_message_id is not null then$new$);
  if changed=src or position('workflow_event_recipient_current' in changed)=0 then raise exception 'Could not safely extend Web Push event validator'; end if;
  execute changed;
end $$;

-- The push worker receives a static route selected from a validated event kind;
-- it never accepts a URL from an event row or caller.
do $$ declare src text; changed text; begin
  select replace(replace(pg_get_functiondef('public.web_push_claim_outbox(integer)'::regprocedure),E'\r\n',E'\n'),E'\r',E'\n') into src;
  if src is null then raise exception 'Web Push claim function is unavailable'; end if;
  changed:=replace(src,$old$when to_jsonb(n)->>'game_room_id' is not null then 'game' else 'hub' end$old$,
    $new$when to_jsonb(n)->>'game_room_id' is not null then 'game'
      when to_jsonb(n)->>'workflow_event_id' is not null then 'workflow' else 'hub' end$new$);
  changed:=replace(changed,$old$when to_jsonb(n)->>'game_room_id' is not null then 'You have a game challenge' else 'You have a new Hub notification' end$old$,
    $new$when to_jsonb(n)->>'game_room_id' is not null then 'You have a game challenge'
      when to_jsonb(n)->>'workflow_event_id' is not null then 'You have a new shared Hub update' else 'You have a new Hub notification' end$new$);
  changed:=replace(changed,$old$when to_jsonb(n)->>'game_room_id' is not null then '/dashboard/games' else '/dashboard' end$old$,
    $new$when to_jsonb(n)->>'game_room_id' is not null then '/dashboard/games'
      when to_jsonb(n)->>'workflow_event_id' is not null then
        (select e.target_path from public.workflow_notification_events e where e.id=eba_private.web_push_try_bigint(to_jsonb(n)->>'workflow_event_id'))
      else '/dashboard' end$new$);
  if changed=src or position('when to_jsonb(n)->>''workflow_event_id'' is not null then' in changed)=0 then
    raise exception 'Could not safely extend Web Push claim event rendering';
  end if;
  execute changed;
end $$;
notify pgrst,'reload schema';
commit;
