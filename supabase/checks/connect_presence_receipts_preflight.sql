-- Read-only prerequisite and privilege audit for
-- 20261218002100_connect_presence_read_receipts.sql. No writes are performed.

with required_relations(name) as (
  values ('public.connect_active_views'),('public.connect_message_reads'),
         ('public.connect_messages'),('public.connect_conversations'),
         ('public.staff_memberships')
), required_columns(table_name,column_name) as (
  values
    ('connect_active_views','user_id'),('connect_active_views','conversation_id'),('connect_active_views','last_active_at'),
    ('connect_message_reads','user_id'),('connect_message_reads','message_id'),
    ('connect_messages','id'),('connect_messages','conversation_id'),('connect_messages','sender_id'),('connect_messages','deleted_at'),
    ('connect_conversations','id'),('staff_memberships','user_id'),('staff_memberships','status')
), helper_signatures(signature) as (
  values ('eba_private.connect_can_read(uuid)'),
         ('eba_private.connect_is_active(uuid)'),
         ('eba_private.connect_user_can_read(uuid,uuid)')
)
select 'relation exists: '||name as check_name,to_regclass(name) is not null as passed
from required_relations
union all
select 'column exists: public.'||table_name||'.'||column_name,
       exists(select 1 from information_schema.columns c where c.table_schema='public'
         and c.table_name=required_columns.table_name and c.column_name=required_columns.column_name)
from required_columns
union all
select 'helper signature exists: '||signature,to_regprocedure(signature) is not null
from helper_signatures
union all
select 'target function absent: public.connect_conversation_presence(uuid)',
       to_regprocedure('public.connect_conversation_presence(uuid)') is null
union all
select 'target function absent: public.connect_outgoing_read_receipts(uuid,bigint[])',
       to_regprocedure('public.connect_outgoing_read_receipts(uuid,bigint[])') is null;

-- RLS must be active on both backing tables. Client roles must not read the
-- presence table directly. Receipt reads remain client-readable only through
-- their existing own-user policy; trusted service_role table access is kept.
select c.relname as table_name,c.relrowsecurity as rls_enabled,
       c.relname='connect_active_views'
         and not has_table_privilege('anon',c.oid,'SELECT')
         and not has_table_privilege('anon',c.oid,'INSERT')
         and not has_table_privilege('anon',c.oid,'UPDATE')
         and not has_table_privilege('anon',c.oid,'DELETE')
         and not has_table_privilege('authenticated',c.oid,'SELECT')
         and not has_table_privilege('authenticated',c.oid,'INSERT')
         and not has_table_privilege('authenticated',c.oid,'UPDATE')
         and not has_table_privilege('authenticated',c.oid,'DELETE')
         and not exists (
           select 1 from pg_policies p
           where p.schemaname='public' and p.tablename=c.relname
             and p.roles && array['anon','authenticated','public']::name[]
         ) as no_direct_client_access,
       c.relname='connect_message_reads'
         and not has_table_privilege('anon',c.oid,'SELECT')
         and has_table_privilege('authenticated',c.oid,'SELECT')
         and has_table_privilege('service_role',c.oid,'SELECT')
         and has_table_privilege('service_role',c.oid,'INSERT')
         and has_table_privilege('service_role',c.oid,'UPDATE')
         and has_table_privilege('service_role',c.oid,'DELETE')
         and has_table_privilege('service_role',c.oid,'TRUNCATE')
         and has_table_privilege('service_role',c.oid,'REFERENCES')
         and has_table_privilege('service_role',c.oid,'TRIGGER') as receipt_grants_preserved
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('connect_active_views','connect_message_reads');

-- Inventory every SELECT/ALL policy. PostgreSQL combines permissive policies,
-- so every policy applicable to authenticated (including PUBLIC) must be
-- scoped to the current user and active authorized conversation.
select schemaname,tablename,policyname,cmd,qual,with_check
from pg_policies
where schemaname='public' and tablename='connect_message_reads' and cmd in ('SELECT','ALL')
order by tablename,policyname;

select 'all authenticated-applicable receipt SELECT/ALL policies are own-user and conversation-scoped' as check_name,
       count(*) > 0 and bool_and(
         qual is not null
         and qual ilike '%user_id%'
         and qual ilike '%auth.uid%'
         and qual ilike '%hub_is_active%'
         and qual ilike '%connect_can_read%'
       ) as passed
from pg_policies
where schemaname='public' and tablename='connect_message_reads'
  and cmd in ('SELECT','ALL')
  and roles && array['authenticated','public']::name[];

select 'no anonymous-applicable receipt SELECT/ALL policy' as check_name,
       not exists (
         select 1 from pg_policies
         where schemaname='public' and tablename='connect_message_reads'
           and cmd in ('SELECT','ALL')
           and roles && array['anon','public']::name[]
       ) as passed;

-- Inspect all policies and role grants on the presence table as well; only
-- server-side trusted roles may have direct access.
select schemaname,tablename,policyname,cmd,roles,qual,with_check
from pg_policies
where schemaname='public' and tablename='connect_active_views'
order by policyname;

select grantee,table_name,privilege_type
from information_schema.role_table_grants
where table_schema='public' and table_name in ('connect_active_views','connect_message_reads')
  and grantee in ('anon','authenticated','service_role')
order by table_name,grantee,privilege_type;
