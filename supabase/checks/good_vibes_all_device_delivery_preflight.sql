begin read only;
select jsonb_build_object(
  'expected_legacy_scheduler', (select md5(replace(prosrc,E'\r\n',E'\n'))='6bf4ff3d4ac65ae0da2295c2437a87db' from pg_proc where oid='public.good_vibes_schedule_due(integer)'::regprocedure),
  'expected_single_device_constraint', exists(
    select 1 from pg_constraint c where c.conrelid='public.good_vibes_push_outbox'::regclass and c.contype='u'
      and c.conname='good_vibes_push_outbox_recipient_id_sequence_key' and pg_get_constraintdef(c.oid)='UNIQUE (recipient_id, sequence)'
  ),
  'queue_rows',(select count(*) from public.good_vibes_push_outbox),
  'current_pending_rows',(select count(*) from public.good_vibes_push_outbox where status in ('pending','leased')),
  'registered_devices',(select count(*) from public.web_push_subscriptions),
  'worker_enabled',(select enabled from eba_private.vercel_worker_wakeup_state where worker_mode='good-vibes-only')
) as preflight;
rollback;
