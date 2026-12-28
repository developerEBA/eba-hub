-- Online app presence is separate from Connect's active-room read suppression.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create table eba_private.connect_app_presence (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  expires_at timestamptz not null,
  primary key(user_id,session_id)
);
alter table eba_private.connect_app_presence enable row level security;
revoke all on eba_private.connect_app_presence from public,anon,authenticated,service_role;
create index connect_app_presence_expiry_idx on eba_private.connect_app_presence(expires_at);

create function eba_private.connect_update_app_presence(p_session uuid,p_active boolean)
returns void language plpgsql security definer set search_path=''
as $$
declare
  u uuid:=auth.uid();
  at_time timestamptz:=statement_timestamp();
begin
  if u is null or p_session is null or p_active is null or not eba_private.connect_has_joined(u) then
    raise insufficient_privilege using message='Active Connect member required';
  end if;
  -- Serialize per account, so a device can neither exceed the bounded lease
  -- count nor delete an unrelated device's current lease.
  perform pg_advisory_xact_lock(hashtextextended(u::text,91825));
  if not p_active then
    delete from eba_private.connect_app_presence where user_id=u and session_id=p_session;
    return;
  end if;
  -- Bounded expiry cleanup, without storing activity or device metadata.
  delete from eba_private.connect_app_presence where (user_id,session_id) in (
    select user_id,session_id from eba_private.connect_app_presence
    where expires_at<=at_time order by expires_at limit 100 for update skip locked
  );
  if not exists(select 1 from eba_private.connect_app_presence where user_id=u and session_id=p_session)
    and (select count(*) from eba_private.connect_app_presence where user_id=u and expires_at>at_time)>=16 then
      return;
  end if;
  insert into eba_private.connect_app_presence as p(user_id,session_id,expires_at)
    values(u,p_session,at_time+interval '45 seconds')
    on conflict(user_id,session_id) do update set expires_at=excluded.expires_at
    where p.expires_at<at_time+interval '35 seconds';
end;
$$;
revoke all on function eba_private.connect_update_app_presence(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function eba_private.connect_update_app_presence(uuid,boolean) to authenticated;

create function eba_private.connect_online_people()
returns uuid[] language plpgsql stable security definer set search_path=''
as $$
declare u uuid:=auth.uid();
begin
  if u is null or not eba_private.connect_has_joined(u) then
    raise insufficient_privilege using message='Active Connect member required';
  end if;
  -- Mirrors existing Connect active-profile directory scope. The client gets
  -- only online IDs, never session IDs, expiry timestamps, or viewed routes.
  return coalesce((
    select array_agg(distinct p.user_id) from eba_private.connect_app_presence p
    where p.expires_at>statement_timestamp() and eba_private.connect_has_joined(p.user_id)
  ),'{}'::uuid[]);
end;
$$;
revoke all on function eba_private.connect_online_people() from public,anon,authenticated,service_role;
grant execute on function eba_private.connect_online_people() to authenticated;

-- PostgREST exposes invoker wrappers only; implementation and data stay in
-- the private schema. Both guarded functions remain callable solely by
-- authenticated users, with auth.uid checked again at the definer boundary.
create function public.connect_update_app_presence(p_session uuid,p_active boolean)
returns void language sql security invoker set search_path=''
as $$ select eba_private.connect_update_app_presence(p_session,p_active); $$;
revoke all on function public.connect_update_app_presence(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.connect_update_app_presence(uuid,boolean) to authenticated;

create function public.connect_online_people()
returns uuid[] language sql stable security invoker set search_path=''
as $$ select eba_private.connect_online_people(); $$;
revoke all on function public.connect_online_people() from public,anon,authenticated,service_role;
grant execute on function public.connect_online_people() to authenticated;

notify pgrst,'reload schema';
commit;
