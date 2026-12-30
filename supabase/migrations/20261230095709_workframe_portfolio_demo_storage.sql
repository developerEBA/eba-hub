-- Candidate only. Review/test before applying to the existing EBA Hub project.
-- No access to real staff, auth, calendar, chat, storage, or notification tables.
begin;
create table public.workframe_demo_sessions (
  token_hash text primary key check(token_hash ~ '^[0-9a-f]{64}$'),
  state jsonb not null check(jsonb_typeof(state) = 'object' and octet_length(state::text) <= 100000),
  expires_at timestamptz not null default (now() + interval '2 hours'),
  version integer not null default 0 check(version >= 0 and version <= 180),
  last_write_at timestamptz not null default (now() - interval '1 second')
);
create index workframe_demo_sessions_expiry on public.workframe_demo_sessions(expires_at);
alter table public.workframe_demo_sessions enable row level security;
revoke all on public.workframe_demo_sessions from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.workframe_demo_sessions to service_role;
-- Invoker-only service RPC. Serialize allocations; bound rows and delete expired demo rows only.
create function public.workframe_demo_start(p_hash text,p_state jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(821041,711);
  delete from public.workframe_demo_sessions where expires_at <= now();
  if (select count(*) from public.workframe_demo_sessions) >= 250 then return false; end if;
  insert into public.workframe_demo_sessions(token_hash,state) values(p_hash,p_state);
  return true;
end $$;
revoke all on function public.workframe_demo_start(text,jsonb) from public, anon, authenticated;
grant execute on function public.workframe_demo_start(text,jsonb) to service_role;
-- CAS prevents concurrent overwrites; bound each temporary session's writes.
create function public.workframe_demo_save(p_hash text,p_version integer,p_state jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare result integer;
begin
  update public.workframe_demo_sessions
  set state=p_state, version=version+1, last_write_at=now()
  where token_hash=p_hash and version=p_version and expires_at>now()
    and version<180 and last_write_at<=now()-interval '200 milliseconds'
  returning version into result;
  return result;
end $$;
revoke all on function public.workframe_demo_save(text,integer,jsonb) from public, anon, authenticated;
grant execute on function public.workframe_demo_save(text,integer,jsonb) to service_role;
commit;
