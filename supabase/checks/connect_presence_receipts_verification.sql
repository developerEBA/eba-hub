-- Read-only verification for Connect migration 02100.

with funcs(signature) as (
  values
    ('public.connect_conversation_presence(uuid)'),
    ('public.connect_outgoing_read_receipts(uuid,bigint[])')
),
function_checks as (
  select
    f.signature,
    p.oid,
    p.prosecdef,
    p.proconfig,
    p.proacl,
    p.proowner
  from funcs f
  left join pg_proc p
    on p.oid = to_regprocedure(f.signature)
)
select
  'Function exists: ' || signature as check_name,
  oid is not null as passed
from function_checks

union all

select
  'SECURITY DEFINER: ' || signature,
  coalesce(prosecdef, false)
from function_checks

union all

select
  'Empty search_path: ' || signature,
  exists (
    select 1
    from unnest(proconfig) as setting
    where replace(setting, ' ', '') = 'search_path=""'
  )
from function_checks

union all

select
  'Authenticated EXECUTE granted: ' || signature,
  oid is not null
  and has_function_privilege('authenticated', oid, 'EXECUTE')
from function_checks

union all

select
  'Anonymous EXECUTE denied: ' || signature,
  oid is not null
  and not has_function_privilege('anon', oid, 'EXECUTE')
from function_checks

union all

select
  'Service role RPC EXECUTE denied: ' || signature,
  oid is not null
  and not has_function_privilege('service_role', oid, 'EXECUTE')
from function_checks

union all

select
  'PUBLIC EXECUTE denied: ' || signature,
  oid is not null
  and not exists (
    select 1
    from aclexplode(
      coalesce(proacl, acldefault('f', proowner))
    ) a
    where a.grantee = 0
      and a.privilege_type = 'EXECUTE'
  )
from function_checks;

-- Verify existing table security without changing privileges.

select
  'Presence table RLS enabled' as check_name,
  coalesce(c.relrowsecurity, false) as passed
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'connect_active_views'

union all

select
  'No direct client access to presence table',
  not has_table_privilege(
    'anon', 'public.connect_active_views', 'SELECT'
  )
  and not has_table_privilege('anon', 'public.connect_active_views', 'INSERT')
  and not has_table_privilege('anon', 'public.connect_active_views', 'UPDATE')
  and not has_table_privilege('anon', 'public.connect_active_views', 'DELETE')
  and not has_table_privilege(
    'authenticated', 'public.connect_active_views', 'SELECT'
  )
  and not has_table_privilege('authenticated', 'public.connect_active_views', 'INSERT')
  and not has_table_privilege('authenticated', 'public.connect_active_views', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.connect_active_views', 'DELETE')
  and not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='connect_active_views'
      and cmd in ('SELECT','ALL')
      and roles && array['anon','authenticated','public']::name[]
  )

union all

select
  'Receipt table RLS enabled',
  coalesce(c.relrowsecurity, false)
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'connect_message_reads'

union all

select
  'Anonymous receipt access denied',
  not has_table_privilege(
    'anon', 'public.connect_message_reads', 'SELECT'
  )

union all

select
  'Authenticated receipt access preserved',
  has_table_privilege(
    'authenticated', 'public.connect_message_reads', 'SELECT'
  )

union all

select
  'Existing service role receipt access preserved',
  has_table_privilege('service_role', 'public.connect_message_reads', 'SELECT')
  and has_table_privilege('service_role', 'public.connect_message_reads', 'INSERT')
  and has_table_privilege('service_role', 'public.connect_message_reads', 'UPDATE')
  and has_table_privilege('service_role', 'public.connect_message_reads', 'DELETE')
  and has_table_privilege('service_role', 'public.connect_message_reads', 'TRUNCATE')
  and has_table_privilege('service_role', 'public.connect_message_reads', 'REFERENCES')
  and has_table_privilege('service_role', 'public.connect_message_reads', 'TRIGGER')

union all

select
  'Authorized own-user receipt policy preserved',
  exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'connect_message_reads'
      and cmd = 'SELECT'
      and roles && array['authenticated']::name[]
      and qual ilike '%user_id%'
      and qual ilike '%auth.uid%'
      and qual ilike '%hub_is_active%'
      and qual ilike '%connect_can_read%'
  )

union all

select
  'Every authenticated-applicable receipt SELECT or ALL policy is own-user and conversation-scoped',
  coalesce((
    select count(*) > 0 and bool_and(
      qual is not null
      and qual ilike '%user_id%'
      and qual ilike '%auth.uid%'
      and qual ilike '%hub_is_active%'
      and qual ilike '%connect_can_read%'
    )
    from pg_policies
    where schemaname='public' and tablename='connect_message_reads'
      and cmd in ('SELECT','ALL')
      and roles && array['authenticated','public']::name[]
  ), false)

union all

select
  'No anonymous-applicable receipt SELECT or ALL policy',
  not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='connect_message_reads'
      and cmd in ('SELECT','ALL')
      and roles && array['anon','public']::name[]
  );

-- Show every SELECT/ALL policy considered above, including policies that do
-- not apply to authenticated, so the review can compare the hosted baseline.
select schemaname,tablename,policyname,cmd,roles,qual,with_check
from pg_policies
where schemaname='public' and tablename='connect_message_reads'
  and cmd in ('SELECT','ALL')
order by policyname;

-- Verify the expected return contracts.

select
  'Presence returns conversation activity only' as check_name,
  coalesce(
    pg_get_function_result(
      to_regprocedure('public.connect_conversation_presence(uuid)')
    ) = 'TABLE(user_id uuid, active_in_conversation boolean)',
    false
  ) as passed

union all

select
  'Read receipts return message ID and reader ID only',
  coalesce(
    pg_get_function_result(
      to_regprocedure(
        'public.connect_outgoing_read_receipts(uuid,bigint[])'
      )
    ) = 'TABLE(message_id bigint, reader_id uuid)',
    false
  );
