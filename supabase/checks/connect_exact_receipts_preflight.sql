begin read only;
with expected(signature,hash) as (values
 ('eba_private.connect_can_read(uuid)','355f230722c7d5e7aa5e1d35753f1164'),
 ('eba_private.connect_is_active(uuid)','dcd8bd5e659506ff96590fede8e3d058'),
 ('eba_private.connect_read_chat(uuid,bigint)','ab0128d1453ba418d6e8bcafe834b370'),
 ('eba_private.connect_user_can_read(uuid,uuid)','0002d325a5234836ab52777204fc2f12'),
 ('eba_private.notify_connect_message()','bacac0e5ea81ab19a203af904d846e51'),
 ('public.connect_outgoing_read_receipts(uuid,bigint[])','95521eab09c0a99e1e38f8037fb9f74f'))
select signature,coalesce(md5(pg_get_functiondef(to_regprocedure(signature)))=hash,false) as reviewed_definition_matches from expected;
select to_regclass('public.connect_message_receipts') is null as new_table_available,
 (select relrowsecurity from pg_class where oid='public.connect_messages'::regclass) as message_rls,
 exists(select 1 from pg_publication where pubname='supabase_realtime') as realtime_publication,
 exists(select 1 from pg_trigger where tgrelid='public.connect_messages'::regclass and tgname='notify_connect_message' and tgenabled<>'D') as notification_trigger;
rollback;
