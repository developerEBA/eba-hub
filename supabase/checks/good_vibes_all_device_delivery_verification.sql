begin read only;
select jsonb_build_object(
  'one_delivery_per_account_sequence_device', exists(
    select 1 from pg_constraint c
    where c.conrelid='public.good_vibes_push_outbox'::regclass and c.contype='u'
      and pg_get_constraintdef(c.oid)='UNIQUE (recipient_id, sequence, subscription_id)'
  ),
  'former_single_device_key_removed', not exists(
    select 1 from pg_constraint c
    where c.conrelid='public.good_vibes_push_outbox'::regclass and c.contype='u'
      and pg_get_constraintdef(c.oid)='UNIQUE (recipient_id, sequence)'
  ),
  'scheduler_all_subscriptions', pg_get_functiondef('public.good_vibes_schedule_due(integer)'::regprocedure) ilike '%on conflict(recipient_id,sequence,subscription_id) do nothing%'
    and pg_get_functiondef('public.good_vibes_schedule_due(integer)'::regprocedure) not ilike '%order by sub.updated_at desc limit 1%',
  'scheduler_service_role_only', has_function_privilege('service_role','public.good_vibes_schedule_due(integer)','execute')
    and not has_function_privilege('authenticated','public.good_vibes_schedule_due(integer)','execute')
    and not has_function_privilege('anon','public.good_vibes_schedule_due(integer)','execute'),
  'private_outbox', (select relrowsecurity from pg_class where oid='public.good_vibes_push_outbox'::regclass)
    and not has_table_privilege('authenticated','public.good_vibes_push_outbox','select')
    and not has_table_privilege('anon','public.good_vibes_push_outbox','select'),
  'registered_devices',(select count(*) from public.web_push_subscriptions),
  'registered_accounts',(select count(distinct user_id) from public.web_push_subscriptions),
  'multi_device_accounts',(select count(*) from (select user_id from public.web_push_subscriptions group by user_id having count(*)>1) q)
) as verification;
rollback;
