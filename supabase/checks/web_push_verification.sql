-- Read-only verification after 20261217001800_web_push_outbox.sql.
select to_regclass('public.web_push_subscriptions') is not null as subscriptions_table,
       to_regclass('public.web_push_outbox') is not null as outbox_table,
       to_regprocedure('public.web_push_claim_outbox(integer)') is not null as claim_rpc,
       to_regprocedure('public.web_push_finish_outbox(bigint,uuid,text,text)') is not null as claim_token_finish_rpc,
       to_regprocedure('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)') is not null as recipient_recheck,
       to_regprocedure('eba_private.web_push_unread_counts(uuid)') is not null as private_badge_counter;

select c.relname,c.relrowsecurity,has_table_privilege('authenticated',c.oid,'select') as authenticated_select,
       has_table_privilege('service_role',c.oid,'select') as service_select
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('web_push_subscriptions','web_push_outbox') order by c.relname;

select tgname,tgenabled from pg_trigger
where tgrelid='public.hub_notifications'::regclass and not tgisinternal
  and tgname in ('web_push_enqueue_after_notification','web_push_enqueue_badge_after_read') order by tgname;

-- Private implementation functions must not be directly executable by API roles.
select p.proname,
       has_function_privilege('service_role',p.oid,'execute') as service_can_execute,
       has_function_privilege('authenticated',p.oid,'execute') as authenticated_can_execute,
       has_function_privilege('anon',p.oid,'execute') as anon_can_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='eba_private' and p.proname like 'web_push_%'
order by p.proname;

select p.proname,
       has_function_privilege('service_role',p.oid,'execute') as service_can_execute,
       has_function_privilege('authenticated',p.oid,'execute') as authenticated_can_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('web_push_claim_outbox','web_push_finish_outbox');

select status,count(*) from public.web_push_outbox group by status order by status;
select status,locked_until is not null as has_lease,claim_token is not null as has_attempt_token,
  count(*) from public.web_push_outbox group by status,has_lease,has_attempt_token order by status;
