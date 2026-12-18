-- Read-only verification for Employee Connect.
select eba_private.connect_is_active(auth.uid()) as current_actor_is_active_connect_member;
select policyname,cmd,permissive,qual,with_check from pg_policies
where schemaname='public' and tablename in ('connect_profiles','connect_conversations','connect_messages','connect_message_reads','hub_notifications')
order by tablename,policyname;
select policyname,cmd,qual,with_check from pg_policies where schemaname='storage' and tablename='objects'
  and policyname ilike '%connect%' order by policyname;
select proname,pg_get_functiondef(oid) as definition from pg_proc
where oid in ('eba_private.connect_is_active(uuid)'::regprocedure,'eba_private.connect_user_can_read(uuid,uuid)'::regprocedure,
  'eba_private.connect_can_write(uuid)'::regprocedure,'eba_private.connect_open_dm(uuid)'::regprocedure,
  'public.games_access()'::regprocedure) order by proname;
