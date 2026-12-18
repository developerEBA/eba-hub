-- Read-only post-migration verification for Connect alerts and active chat reads.
with notify_message as (
  select pg_get_functiondef('eba_private.notify_connect_message()'::regprocedure) as source
), notify_mentions as (
  select pg_get_functiondef('eba_private.notify_connect_mentions()'::regprocedure) as source
), access_function as (
  select pg_get_functiondef('eba_private.connect_user_is_viewing(uuid,uuid)'::regprocedure) as source
), trigger_state as (
  select t.tgname, t.tgenabled<>'D' as enabled,
    t.tgfoid='eba_private.notify_connect_message()'::regprocedure as uses_expected_function
  from pg_trigger t where t.tgrelid='public.connect_messages'::regclass and not t.tgisinternal
    and t.tgname in ('notify_connect_message','notify_connect_mentions')
), notification_key as (
  select exists(select 1 from pg_index i where i.indrelid='public.hub_notifications'::regclass and i.indisunique
    and (select array_agg(a.attname order by k.n) from unnest(i.indkey) with ordinality k(attnum,n)
      join pg_attribute a on a.attrelid=i.indrelid and a.attnum=k.attnum where k.n<=i.indnkeyatts)
      =array['recipient_id','message_id']::name[]) as unique_key
)
select 'active view table has RLS' as check_name,
  coalesce((select c.relrowsecurity from pg_class c where c.oid='public.connect_active_views'::regclass),false) as passed
union all select 'authenticated cannot query active-view table',
  not has_table_privilege('authenticated','public.connect_active_views','SELECT,INSERT,UPDATE,DELETE')
union all select 'service role cannot query active-view table',
  not has_table_privilege('service_role','public.connect_active_views','SELECT,INSERT,UPDATE,DELETE')
union all select 'authenticated can call guarded active-view wrapper',
  has_function_privilege('authenticated','public.connect_set_active_chat(uuid,boolean)','EXECUTE')
union all select 'anon cannot call active-view wrapper',
  not has_function_privilege('anon','public.connect_set_active_chat(uuid,boolean)','EXECUTE')
union all select 'message alert excludes sender and rechecks eligible room access',
  (select source like '%p.user_id<>new.sender_id%' and source like '%connect_user_can_read(p.user_id, new.conversation_id)%'
    and source like '%on conflict(recipient_id, message_id) do nothing%' from notify_message)
union all select 'active conversation recipients receive read receipts and no alert',
  (select source like '%connect_message_reads%' and source like '%connect_user_is_viewing(p.user_id, new.conversation_id)%'
    and source like '%not eba_private.connect_user_is_viewing%' from notify_message)
union all select 'mention alerts keep recipient room checks and active-view suppression',
  (select source like '%connect_user_can_read(member.user_id, new.conversation_id)%'
    and source like '%not eba_private.connect_user_is_viewing(member.user_id, new.conversation_id)%'
    and source like '%on conflict(recipient_id, message_id)%' from notify_mentions)
union all select 'active-view predicate rechecks current membership and room access',
  (select source like '%connect_user_can_read(person, room)%' and source like '%last_active_at >%'
    from access_function)
union all select 'message notification uniqueness remains installed',(select unique_key from notification_key)
union all select 'message notification and mention triggers remain enabled',
  (select count(*)=2 and bool_and(enabled and uses_expected_function) from trigger_state);
