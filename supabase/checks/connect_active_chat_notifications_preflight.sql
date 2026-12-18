-- Read-only prerequisite check for 20261217001700_connect_active_chat_notifications.sql.
with required_relations(name, present) as (
  values
    ('public.connect_conversations', to_regclass('public.connect_conversations') is not null),
    ('public.connect_messages', to_regclass('public.connect_messages') is not null),
    ('public.connect_profiles', to_regclass('public.connect_profiles') is not null),
    ('public.connect_message_reads', to_regclass('public.connect_message_reads') is not null),
    ('public.hub_notifications', to_regclass('public.hub_notifications') is not null)
), required_functions(name, present) as (
  values
    ('eba_private.connect_user_can_read(uuid,uuid)', to_regprocedure('eba_private.connect_user_can_read(uuid,uuid)') is not null),
    ('eba_private.connect_can_read(uuid)', to_regprocedure('eba_private.connect_can_read(uuid)') is not null),
    ('eba_private.connect_has_joined(uuid)', to_regprocedure('eba_private.connect_has_joined(uuid)') is not null)
), required_columns(table_name, column_name) as (
  values
    ('connect_messages','id'),('connect_messages','conversation_id'),('connect_messages','sender_id'),
    ('connect_messages','kind'),('connect_messages','body'),('connect_messages','deleted_at'),
    ('connect_profiles','user_id'),('connect_conversations','id'),
    ('connect_message_reads','user_id'),('connect_message_reads','message_id'),
    ('hub_notifications','recipient_id'),('hub_notifications','message_id'),
    ('hub_notifications','conversation_id'),('hub_notifications','is_mention'),('hub_notifications','read_at')
), checked_columns as (
  select c.table_name,c.column_name,exists(select 1 from information_schema.columns i
    where i.table_schema='public' and i.table_name=c.table_name and i.column_name=c.column_name) as present
  from required_columns c
), unique_alert_key as (
  select exists(select 1 from pg_index i join pg_class t on t.oid=i.indrelid
    where t.oid=to_regclass('public.hub_notifications') and i.indisunique
      and (select array_agg(a.attname order by k.n) from unnest(i.indkey) with ordinality k(attnum,n)
        join pg_attribute a on a.attrelid=t.oid and a.attnum=k.attnum where k.n<=i.indnkeyatts)
        =array['recipient_id','message_id']::name[]) as present
), required_triggers(name, present) as (
  select names.name,exists(select 1 from pg_trigger t
    where t.tgrelid=to_regclass('public.connect_messages') and t.tgname=names.name
      and not t.tgisinternal and t.tgenabled<>'D')
  from (values('notify_connect_message'),('notify_connect_mentions')) names(name)
)
select 'relation' as check_type,name,present from required_relations
union all select 'function',name,present from required_functions
union all select 'column',table_name||'.'||column_name,present from checked_columns
union all select 'unique constraint','hub_notifications(recipient_id,message_id)',present from unique_alert_key
union all select 'enabled trigger',name,present from required_triggers
union all select 'active view table shape','public.connect_active_views absent or has expected columns',
  to_regclass('public.connect_active_views') is null or (
    select count(*)=3 from information_schema.columns where table_schema='public'
      and table_name='connect_active_views' and column_name in ('user_id','conversation_id','last_active_at'));
