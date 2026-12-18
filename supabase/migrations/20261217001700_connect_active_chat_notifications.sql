begin;

do $$
begin
  if to_regclass('public.connect_conversations') is null
    or to_regclass('public.connect_messages') is null
    or to_regclass('public.connect_profiles') is null
    or to_regclass('public.connect_message_reads') is null
    or to_regclass('public.hub_notifications') is null
    or to_regprocedure('eba_private.connect_user_can_read(uuid,uuid)') is null
    or to_regprocedure('eba_private.connect_can_read(uuid)') is null
    or to_regprocedure('eba_private.connect_has_joined(uuid)') is null
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='connect_messages' and column_name='id')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='connect_messages' and column_name='conversation_id')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='connect_messages' and column_name='sender_id')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='connect_messages' and column_name='kind')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='connect_messages' and column_name='body')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='connect_messages' and column_name='deleted_at')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='connect_profiles' and column_name='user_id')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name='recipient_id')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name='message_id')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name='conversation_id')
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name='is_mention')
    or not exists(select 1 from pg_index i join pg_class t on t.oid=i.indrelid
      where t.oid='public.hub_notifications'::regclass and i.indisunique
        and (select array_agg(a.attname order by k.n) from unnest(i.indkey) with ordinality k(attnum,n)
          join pg_attribute a on a.attrelid=t.oid and a.attnum=k.attnum where k.n<=i.indnkeyatts)
          =array['recipient_id','message_id']::name[])
    or not exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
      where c.oid='public.connect_messages'::regclass and t.tgname='notify_connect_message' and not t.tgisinternal)
    or not exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
      where c.oid='public.connect_messages'::regclass and t.tgname='notify_connect_mentions' and not t.tgisinternal) then
    raise exception 'Connect notification prerequisites are missing; run the read-only preflight first';
  end if;
end;
$$;

create table if not exists public.connect_active_views (
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.connect_conversations(id) on delete cascade,
  last_active_at timestamptz not null default statement_timestamp(),
  primary key (user_id, conversation_id)
);
create index if not exists connect_active_views_recent_idx
  on public.connect_active_views(conversation_id, last_active_at desc);
alter table public.connect_active_views enable row level security;
revoke all on public.connect_active_views from public, anon, authenticated, service_role;

create or replace function eba_private.connect_set_active_chat(room uuid, is_active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare caller uuid := auth.uid();
begin
  if caller is null or room is null or is_active is null then
    raise insufficient_privilege using message='Conversation unavailable';
  end if;
  if is_active then
    if not eba_private.connect_can_read(room) then
      raise insufficient_privilege using message='Conversation unavailable';
    end if;
    delete from public.connect_active_views
      where last_active_at < statement_timestamp() - interval '5 minutes';
    insert into public.connect_active_views(user_id, conversation_id, last_active_at)
      values(caller, room, statement_timestamp())
      on conflict(user_id, conversation_id) do update set last_active_at=excluded.last_active_at;
  else
    delete from public.connect_active_views where user_id=caller and conversation_id=room;
  end if;
end;
$$;

create or replace function public.connect_set_active_chat(room uuid, is_active boolean)
returns void language sql security definer set search_path = ''
as $$ select eba_private.connect_set_active_chat(room, is_active); $$;

create or replace function eba_private.connect_user_is_viewing(person uuid, room uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from public.connect_active_views v
    where v.user_id=person and v.conversation_id=room
      and v.last_active_at > statement_timestamp() - interval '45 seconds')
    and eba_private.connect_user_can_read(person, room);
$$;

create or replace function eba_private.notify_connect_message()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.connect_message_reads(user_id, message_id)
  select v.user_id, new.id
  from public.connect_active_views v
  where v.conversation_id=new.conversation_id
    and v.last_active_at > statement_timestamp() - interval '45 seconds'
    and eba_private.connect_user_can_read(v.user_id, new.conversation_id)
    and v.user_id<>new.sender_id
  on conflict(user_id, message_id) do nothing;

  insert into public.hub_notifications(recipient_id, message_id, conversation_id)
  select p.user_id, new.id, new.conversation_id
  from public.connect_profiles p
  where p.user_id<>new.sender_id
    and eba_private.connect_user_can_read(p.user_id, new.conversation_id)
    and not eba_private.connect_user_is_viewing(p.user_id, new.conversation_id)
  on conflict(recipient_id, message_id) do nothing;
  return new;
end;
$$;

create or replace function eba_private.notify_connect_mentions()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.kind<>'text' or new.deleted_at is not null then return new; end if;

  insert into public.connect_message_reads(user_id, message_id)
  select distinct member.user_id, new.id
  from regexp_matches(new.body, '@\{([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\}', 'gi') as token(match)
  join public.connect_profiles member on member.user_id=token.match[1]::uuid
  where member.user_id<>new.sender_id
    and eba_private.connect_user_is_viewing(member.user_id, new.conversation_id)
  on conflict(user_id, message_id) do nothing;

  update public.hub_notifications n set read_at=statement_timestamp()
  where n.message_id=new.id and n.conversation_id=new.conversation_id and n.read_at is null
    and eba_private.connect_user_is_viewing(n.recipient_id, new.conversation_id);

  insert into public.hub_notifications as existing(recipient_id, message_id, conversation_id, is_mention)
  select distinct member.user_id, new.id, new.conversation_id, true
  from regexp_matches(new.body, '@\{([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\}', 'gi') as token(match)
  join public.connect_profiles member on member.user_id=token.match[1]::uuid
  where member.user_id<>new.sender_id
    and eba_private.connect_user_can_read(member.user_id, new.conversation_id)
    and not eba_private.connect_user_is_viewing(member.user_id, new.conversation_id)
  on conflict(recipient_id, message_id) do update
    set is_mention=true, read_at=null where not existing.is_mention;
  return new;
end;
$$;

revoke all on function eba_private.connect_set_active_chat(uuid, boolean),
  public.connect_set_active_chat(uuid, boolean), eba_private.connect_user_is_viewing(uuid, uuid),
  eba_private.notify_connect_message(), eba_private.notify_connect_mentions()
  from public, anon, authenticated;
grant execute on function public.connect_set_active_chat(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
