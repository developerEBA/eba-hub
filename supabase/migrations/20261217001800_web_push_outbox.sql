begin;

do $$ begin
  if to_regclass('public.hub_notifications') is null
    or to_regclass('public.staff_memberships') is null
    or to_regclass('public.staff_department_assignments') is null
    or to_regclass('public.connect_messages') is null
    or to_regclass('public.connect_message_reads') is null
    or to_regclass('public.approval_requests') is null
    or to_regprocedure('eba_private.connect_user_can_read(uuid,uuid)') is null
    or to_regprocedure('eba_private.connect_is_active(uuid)') is null
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name='recipient_id')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name in ('id','recipient_id','read_at') group by table_schema,table_name having count(*)=3)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='staff_memberships' and column_name in ('user_id','role','status') group by table_schema,table_name having count(*)=3)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='staff_department_assignments' and column_name in ('user_id','department') group by table_schema,table_name having count(*)=2)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='approval_requests' and column_name in ('id','department','requester_id') group by table_schema,table_name having count(*)=3)
    or not exists(select 1 from information_schema.columns where table_schema='auth' and table_name='users' and column_name in ('id','email','email_confirmed_at','deleted_at','banned_until') group by table_schema,table_name having count(*)=5)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='connect_messages' and column_name in ('id','conversation_id','sender_id','kind','body','deleted_at','sent_at') group by table_schema,table_name having count(*)=7)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='connect_message_reads' and column_name in ('message_id','user_id') group by table_schema,table_name having count(*)=2)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='connect_profiles' and column_name in ('user_id','first_signed_in_at') group by table_schema,table_name having count(*)=2) then
    raise exception 'Web Push requires the Hub notification inbox and current Connect authorization helper.';
  end if;
end $$;

create table public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (length(endpoint) between 1 and 2048),
  p256dh text not null check (length(p256dh) between 40 and 128),
  auth_key text not null check (length(auth_key) between 16 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_success_at timestamptz,
  last_failure_at timestamptz
);
create index web_push_subscriptions_user_idx on public.web_push_subscriptions(user_id);
alter table public.web_push_subscriptions enable row level security;
revoke all on public.web_push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.web_push_subscriptions to service_role;

create table public.web_push_outbox (
  id bigint generated always as identity primary key,
  notification_id bigint not null references public.hub_notifications(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  subscription_id uuid not null references public.web_push_subscriptions(id) on delete cascade,
  event_type text not null default 'notification' check(event_type in ('notification','badge')),
  status text not null default 'pending' check(status in ('pending','leased','sent','dead','skipped')),
  attempts integer not null default 0 check(attempts >= 0),
  available_at timestamptz not null default now(),
  locked_until timestamptz,
  claim_token uuid,
  sent_at timestamptz,
  last_error_code text,
  created_at timestamptz not null default now(),
  unique(notification_id,subscription_id,event_type),
  check ((status='leased' and locked_until is not null and claim_token is not null)
      or (status<>'leased' and locked_until is null and claim_token is null))
);
create index web_push_outbox_pending_idx on public.web_push_outbox(available_at,id) where status in ('pending','leased');
alter table public.web_push_outbox enable row level security;
revoke all on public.web_push_outbox from public, anon, authenticated;
grant select, insert, update, delete on public.web_push_outbox to service_role;
grant usage, select on sequence public.web_push_outbox_id_seq to service_role;

create function eba_private.web_push_enqueue_notification()
returns trigger language plpgsql security definer set search_path=''
as $$ begin
  insert into public.web_push_outbox(notification_id,recipient_id,subscription_id,event_type)
  select new.id,new.recipient_id,s.id,'notification' from public.web_push_subscriptions s where s.user_id=new.recipient_id
  on conflict(notification_id,subscription_id,event_type) do nothing;
  return new;
end $$;
revoke all on function eba_private.web_push_enqueue_notification() from public,anon,authenticated,service_role;
create trigger web_push_enqueue_after_notification after insert on public.hub_notifications
for each row execute function eba_private.web_push_enqueue_notification();

create function eba_private.web_push_enqueue_badge_update()
returns trigger language plpgsql security definer set search_path=''
as $$ begin
  if old.read_at is not distinct from new.read_at then return new; end if;
  insert into public.web_push_outbox(notification_id,recipient_id,subscription_id,event_type)
  select new.id,new.recipient_id,s.id,'badge' from public.web_push_subscriptions s where s.user_id=new.recipient_id
  on conflict(notification_id,subscription_id,event_type) do nothing;
  return new;
end $$;
revoke all on function eba_private.web_push_enqueue_badge_update() from public,anon,authenticated,service_role;
create trigger web_push_enqueue_badge_after_read after update of read_at on public.hub_notifications
for each row when(old.read_at is distinct from new.read_at) execute function eba_private.web_push_enqueue_badge_update();

create function eba_private.web_push_try_uuid(p_value text)
returns uuid language plpgsql immutable strict set search_path=''
as $$ begin return p_value::uuid; exception when others then return null; end $$;
create function eba_private.web_push_try_bigint(p_value text)
returns bigint language plpgsql immutable strict set search_path=''
as $$ begin return p_value::bigint; exception when others then return null; end $$;
create function eba_private.web_push_try_integer(p_value text)
returns integer language plpgsql immutable strict set search_path=''
as $$ begin return p_value::integer; exception when others then return null; end $$;

create function eba_private.web_push_calendar_member(p_person uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
  where m.user_id=p_person and m.status='active' and u.email_confirmed_at is not null
    and u.email ~* '^[^@]+@enibrand[.]com$' and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp())
    and (m.role in ('ceo','admin','staff') or (m.role='hod' and exists(
      select 1 from public.staff_department_assignments a where a.user_id=p_person)))) $$;

create function eba_private.web_push_approval_visible(p_person uuid, p_approval uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.approval_requests r
  join public.staff_memberships m on m.user_id=p_person and m.status='active'
  join auth.users u on u.id=p_person and u.email_confirmed_at is not null and u.email ~* '^[^@]+@enibrand[.]com$'
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
  where r.id=p_approval and (
    (m.role in ('ceo','admin'))
    or (to_jsonb(r)->>'requester_id'=p_person::text and m.role='hod' and exists(select 1 from public.staff_department_assignments a where a.user_id=p_person and a.department=r.department))
    or (to_jsonb(r)->>'requester_id'=p_person::text and m.role='staff' and exists(select 1 from public.staff_department_assignments a where a.user_id=p_person and a.department=r.department))
  )) $$;

create function eba_private.web_push_recipient_is_current(p_notification jsonb, p_person uuid, p_for_badge boolean default false)
returns boolean language plpgsql stable security definer set search_path=''
as $$
declare
  v_recipient uuid; v_message_id bigint; v_conversation_id uuid; v_approval_id uuid; v_client_message_id bigint;
  v_game_room_id uuid; v_task_reminder_id bigint; v_calendar_occurrence_id uuid; v_calendar_revision integer; v_calendar_lead integer;
  v_type_count integer:=0;
begin
  if p_notification is null or p_person is null or not eba_private.connect_is_active(p_person) then return false; end if;
  if exists(select 1 from jsonb_each(p_notification) e(key,value)
    where e.value<>'null'::jsonb and e.key not in ('id','recipient_id','approval_id','message_id','conversation_id','created_at','read_at',
      'is_mention','client_message_id','calendar_occurrence_id','calendar_revision','calendar_lead_minutes','game_room_id','task_reminder_id')) then return false; end if;
  v_recipient:=eba_private.web_push_try_uuid(p_notification->>'recipient_id');
  if v_recipient is distinct from p_person then return false; end if;
  if not p_for_badge and p_notification->>'read_at' is not null then return false; end if;

  if p_notification ? 'message_id' and p_notification->>'message_id' is not null then
    v_message_id:=eba_private.web_push_try_bigint(p_notification->>'message_id');
    v_conversation_id:=eba_private.web_push_try_uuid(p_notification->>'conversation_id');
    if v_message_id is null or v_conversation_id is null then return false; end if;
    v_type_count:=v_type_count+1;
  elsif p_notification->>'conversation_id' is not null then return false; end if;
  if p_notification->>'approval_id' is not null then v_approval_id:=eba_private.web_push_try_uuid(p_notification->>'approval_id'); if v_approval_id is null then return false; end if; v_type_count:=v_type_count+1; end if;
  if p_notification->>'client_message_id' is not null then v_client_message_id:=eba_private.web_push_try_bigint(p_notification->>'client_message_id'); if v_client_message_id is null then return false; end if; v_type_count:=v_type_count+1; end if;
  if p_notification->>'game_room_id' is not null then v_game_room_id:=eba_private.web_push_try_uuid(p_notification->>'game_room_id'); if v_game_room_id is null then return false; end if; v_type_count:=v_type_count+1; end if;
  if p_notification->>'task_reminder_id' is not null then v_task_reminder_id:=eba_private.web_push_try_bigint(p_notification->>'task_reminder_id'); if v_task_reminder_id is null then return false; end if; v_type_count:=v_type_count+1; end if;
  if p_notification->>'calendar_occurrence_id' is not null then
    v_calendar_occurrence_id:=eba_private.web_push_try_uuid(p_notification->>'calendar_occurrence_id');
    v_calendar_revision:=eba_private.web_push_try_integer(p_notification->>'calendar_revision');
    v_calendar_lead:=eba_private.web_push_try_integer(p_notification->>'calendar_lead_minutes');
    if v_calendar_occurrence_id is null or v_calendar_revision is null or v_calendar_revision<1
      or p_notification->>'calendar_lead_minutes' is null or v_calendar_lead is null
      or v_calendar_lead not in (0,10,60) then return false; end if;
    v_type_count:=v_type_count+1;
  elsif p_notification->>'calendar_revision' is not null or p_notification->>'calendar_lead_minutes' is not null then return false; end if;
  if v_type_count<>1 then return false; end if;

  if v_message_id is not null then
    if not eba_private.connect_user_can_read(p_person,v_conversation_id)
      or not exists(select 1 from public.connect_messages m where m.id=v_message_id and m.conversation_id=v_conversation_id
        and m.sender_id<>p_person and m.deleted_at is null)
      or (not p_for_badge and exists(select 1 from public.connect_message_reads r where r.message_id=v_message_id and r.user_id=p_person)) then return false; end if;
  elsif v_approval_id is not null then
    if not eba_private.web_push_approval_visible(p_person,v_approval_id) then return false; end if;
  elsif v_client_message_id is not null then
    if to_regclass('public.client_conversation_messages') is null then return false; end if;
    if not exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
      where m.user_id=p_person and m.role='admin' and m.status='active' and u.email_confirmed_at is not null
        and u.email ~* '^[^@]+@enibrand[.]com$' and u.deleted_at is null
        and (u.banned_until is null or u.banned_until<=statement_timestamp())) then return false; end if;
  elsif v_game_room_id is not null then
    if to_regclass('public.game_invites') is null then return false; end if;
    if not exists(select 1 from public.game_invites i where i.room_id=v_game_room_id and i.user_id=p_person) then return false; end if;
  elsif v_task_reminder_id is not null then
    if to_regclass('public.task_deadline_reminders') is null then return false; end if;
    if to_regprocedure('eba_private.task_deadline_recipient_eligible(text,uuid,integer,uuid,date)') is null then return false; end if;
    if not exists(select 1 from public.task_deadline_reminders tr where tr.id=v_task_reminder_id and tr.status='sent'
      and eba_private.task_deadline_recipient_eligible(tr.task_kind,tr.task_id,tr.task_revision,p_person,tr.due_date)) then return false; end if;
  elsif v_calendar_occurrence_id is not null then
    if to_regclass('public.calendar_occurrences') is null then return false; end if;
    if not eba_private.web_push_calendar_member(p_person) then return false; end if;
    if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='calendar_occurrences' and column_name='reminder_revision')
      or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='calendar_occurrences' and column_name='attendee_ids') then return false; end if;
    if not exists(select 1 from public.calendar_occurrences o where o.id=v_calendar_occurrence_id
      and o.reminder_revision=v_calendar_revision and o.status='scheduled'
      -- The reminder inbox policy is occurrence-specific. Employees must be
      -- explicit attendees; only management roles may qualify as organizer.
      -- A management role alone never exposes a private imported invitation.
      and (p_person=any(o.attendee_ids) or (o.organizer_id=p_person and exists(
        select 1 from public.staff_memberships m where m.user_id=p_person and m.status='active'
          and m.role in ('ceo','admin','hod'))))) then return false; end if;
  else
    return false;
  end if;
  return true;
end $$;

revoke all on function eba_private.web_push_try_uuid(text),eba_private.web_push_try_bigint(text),eba_private.web_push_try_integer(text),
  eba_private.web_push_calendar_member(uuid),eba_private.web_push_approval_visible(uuid,uuid),
  eba_private.web_push_recipient_is_current(jsonb,uuid,boolean) from public,anon,authenticated,service_role;

create function public.web_push_claim_outbox(batch_size integer default 50)
returns table(outbox_id bigint,claim_token uuid,attempts integer,notification_id bigint,recipient_id uuid,subscription_id uuid,endpoint text,p256dh text,auth_key text,kind text,title text,body text,target_path text,unread_messages bigint)
language plpgsql security definer set search_path=''
as $$
begin
  if auth.role()<>'service_role' or batch_size<1 or batch_size>200 then raise insufficient_privilege; end if;
  delete from public.web_push_subscriptions s where not eba_private.connect_is_active(s.user_id);
  delete from public.web_push_outbox q where q.status in ('sent','dead','skipped') and coalesce(q.sent_at,q.created_at)<now()-interval '90 days';
  update public.web_push_outbox q set status='skipped',locked_until=null,claim_token=null
  from public.hub_notifications n
  where n.id=q.notification_id and q.status in ('pending','leased')
    and ((q.event_type='notification' and not eba_private.web_push_recipient_is_current(to_jsonb(n),q.recipient_id,false))
      or (q.event_type='badge' and not eba_private.web_push_recipient_is_current(to_jsonb(n),q.recipient_id,true))
      or not exists(select 1 from public.web_push_subscriptions s where s.id=q.subscription_id and s.user_id=q.recipient_id));
  return query with picked as (
    select q.id from public.web_push_outbox q where (q.status='pending' and q.available_at<=now()) or (q.status='leased' and q.locked_until<now())
    order by q.id for update skip locked limit batch_size
  ), claimed as (
    update public.web_push_outbox q set status='leased',attempts=q.attempts+1,locked_until=now()+interval '2 minutes',claim_token=gen_random_uuid()
    from picked where q.id=picked.id returning q.*
  )
  select q.id,q.claim_token,q.attempts,n.id,q.recipient_id,s.id,s.endpoint,s.p256dh,s.auth_key,
    case when q.event_type='badge' then 'badge' when to_jsonb(n)->>'message_id' is not null then 'message' when to_jsonb(n)->>'approval_id' is not null then 'approval'
      when to_jsonb(n)->>'task_reminder_id' is not null then 'task' when to_jsonb(n)->>'calendar_occurrence_id' is not null then 'meeting'
      when to_jsonb(n)->>'game_room_id' is not null then 'game' else 'hub' end,
    'EBA Hub',
    case when q.event_type='badge' then 'Your unread message count changed'
      when to_jsonb(n)->>'message_id' is not null then 'You have a new message'
      when to_jsonb(n)->>'approval_id' is not null then 'An approval request needs your attention'
      when to_jsonb(n)->>'task_reminder_id' is not null then 'A task deadline is approaching'
      when to_jsonb(n)->>'calendar_occurrence_id' is not null then 'A meeting update is available'
      when to_jsonb(n)->>'game_room_id' is not null then 'You have a game challenge' else 'You have a new Hub notification' end,
    case when q.event_type='badge' then '/dashboard' when to_jsonb(n)->>'message_id' is not null then '/dashboard/connect' when to_jsonb(n)->>'approval_id' is not null then '/dashboard/approvals'
      when to_jsonb(n)->>'task_reminder_id' is not null then '/dashboard/projects' when to_jsonb(n)->>'calendar_occurrence_id' is not null then '/dashboard/calendar'
      when to_jsonb(n)->>'game_room_id' is not null then '/dashboard/games' else '/dashboard' end,
    coalesce((select sum(c.unread_count)::bigint from eba_private.web_push_unread_counts(q.recipient_id) c),0)
  from claimed q join public.hub_notifications n on n.id=q.notification_id
  join public.web_push_subscriptions s on s.id=q.subscription_id and s.user_id=q.recipient_id
  where eba_private.web_push_recipient_is_current(to_jsonb(n),q.recipient_id,q.event_type='badge');
end $$;
revoke all on function public.web_push_claim_outbox(integer) from public,anon,authenticated;
grant execute on function public.web_push_claim_outbox(integer) to service_role;

create function public.web_push_finish_outbox(p_outbox_id bigint,p_claim_token uuid,p_result text,p_error_code text default null)
returns boolean language plpgsql security definer set search_path=''
as $$ declare v_updated boolean;
begin
  if auth.role()<>'service_role' or p_claim_token is null or p_result not in ('sent','retry','dead','skipped') then raise insufficient_privilege; end if;
  update public.web_push_outbox q set
    status=case p_result when 'retry' then 'pending' else p_result end,
    available_at=case when p_result='retry' then now()+least(interval '1 hour',interval '5 seconds'*power(2,least(q.attempts,9))) else q.available_at end,
    locked_until=null,claim_token=null,sent_at=case when p_result='sent' then now() else q.sent_at end,last_error_code=left(p_error_code,64)
  where q.id=p_outbox_id and q.status='leased' and q.claim_token=p_claim_token
    and exists(select 1 from public.hub_notifications n
      where n.id=q.notification_id
        and eba_private.web_push_recipient_is_current(to_jsonb(n),q.recipient_id,q.event_type='badge'))
    and exists(select 1 from public.web_push_subscriptions s
      where s.id=q.subscription_id and s.user_id=q.recipient_id)
  returning true into v_updated;
  return coalesce(v_updated,false);
end $$;
revoke all on function public.web_push_finish_outbox(bigint,uuid,text,text) from public,anon,authenticated;
grant execute on function public.web_push_finish_outbox(bigint,uuid,text,text) to service_role;

create function eba_private.web_push_unread_counts(p_person uuid)
returns table(conversation_id uuid,unread_count bigint) language sql stable security definer set search_path=''
as $$ select m.conversation_id,count(*) from public.connect_messages m
join public.connect_profiles p on p.user_id=p_person left join public.connect_message_reads r on r.message_id=m.id and r.user_id=p_person
where m.sender_id<>p_person and m.sent_at>=p.first_signed_in_at and r.message_id is null and m.deleted_at is null
and eba_private.connect_user_can_read(p_person,m.conversation_id) group by m.conversation_id $$;
revoke all on function eba_private.web_push_unread_counts(uuid) from public,anon,authenticated,service_role;

commit;
