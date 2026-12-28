-- Good Vibes is one scheduled quote per account, delivered to every registered
-- device. The previous latest-updated subscription selection starved phones
-- whenever a desktop browser refreshed its registration more recently.
-- Existing rows are untouched; no backfill/replay or quota reset.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter table public.good_vibes_push_outbox
  drop constraint good_vibes_push_outbox_recipient_id_sequence_key,
  add constraint good_vibes_push_outbox_recipient_sequence_subscription_key
    unique(recipient_id,sequence,subscription_id);

create or replace function public.good_vibes_schedule_due(batch_size integer default 100)
returns integer language plpgsql security definer set search_path=''
as $$
declare c public.good_vibes_settings%rowtype; r record; selected public.good_vibes_messages%rowtype;
  total integer; made integer:=0; now_lagos timestamp; daily date:=(now() at time zone 'Africa/Lagos')::date;
  period text; v_cycle integer;
begin
  if auth.role()<>'service_role' or batch_size<1 or batch_size>500 then raise insufficient_privilege; end if;
  select * into c from public.good_vibes_settings where singleton;
  now_lagos:=now() at time zone 'Africa/Lagos';
  -- Seed automatic Good Vibes state for active accounts, including people who
  -- have never opened Settings. State-first ordering matches the mute RPC.
  insert into public.good_vibes_state(user_id,schedule_day,deliveries_today,next_delivery_at)
  select m.user_id,daily,0,eba_private.good_vibes_next_work_time(now()+make_interval(mins=>c.first_delay_minutes))
  from public.staff_memberships m where m.status='active' and eba_private.connect_is_active(m.user_id)
  on conflict(user_id) do nothing;
  insert into public.good_vibes_preferences(user_id)
  select m.user_id from public.staff_memberships m
  where m.status='active' and eba_private.connect_is_active(m.user_id)
  on conflict(user_id) do nothing;
  -- Rollover always assigns the next configured work time. Repair same-day
  -- NULL deadlines left by the older dashboard entry or end-of-day handling.
  update public.good_vibes_state s set
    schedule_day=daily,
    deliveries_today=case when s.schedule_day is distinct from daily then 0 else s.deliveries_today end,
    next_delivery_at=case
      when p.muted then null
      when s.schedule_day is distinct from daily then eba_private.good_vibes_next_work_time(now()+make_interval(mins=>c.first_delay_minutes))
      when s.next_delivery_at is null and s.deliveries_today<c.max_daily_notifications then
        eba_private.good_vibes_next_work_time(now()+make_interval(mins=>case when s.deliveries_today=0 then c.first_delay_minutes
          when s.deliveries_today=1 then c.second_delay_minutes else c.followup_min_minutes end))
      else s.next_delivery_at end,
    updated_at=now()
  from public.good_vibes_preferences p
  where p.user_id=s.user_id and (s.schedule_day is distinct from daily
    or (not p.muted and s.next_delivery_at is null and s.deliveries_today<c.max_daily_notifications)
    or (p.muted and s.next_delivery_at is not null));
  -- A previous working day's notification can no longer be delivered. Retire
  -- it without changing its attempt count or sequence, and release any lease
  -- so it cannot block today's queue or be finalized by a stale worker.
  update public.good_vibes_push_outbox set status='skipped',locked_until=null,claim_token=null,
    last_error_code='workday_expired'
  where status in('pending','leased') and scheduled_day<daily;
  for r in select s.* from public.good_vibes_state s join public.good_vibes_preferences p on p.user_id=s.user_id and not p.muted
      where s.next_delivery_at<=now() and s.deliveries_today<c.max_daily_notifications and s.schedule_day=daily
        and eba_private.connect_is_active(s.user_id)
        and exists(select 1 from public.web_push_subscriptions sub where sub.user_id=s.user_id)
        and not exists(select 1 from public.good_vibes_push_outbox q where q.recipient_id=s.user_id and q.status in('pending','leased'))
      order by s.next_delivery_at for update of s skip locked limit batch_size
  loop
    if extract(isodow from now_lagos::date)>5 or now_lagos::time<c.work_start or now_lagos::time>=c.work_end then
      update public.good_vibes_state set schedule_day=daily,next_delivery_at=null,updated_at=now() where user_id=r.user_id;
      continue;
    end if;
    select count(*) into total from public.good_vibes_messages where enabled;
    if total=0 then update public.good_vibes_state set next_delivery_at=null where user_id=r.user_id; continue; end if;
    period:=case when now_lagos::time<time '12:00' then 'morning' else 'afternoon' end;
    v_cycle:=r.push_cycle;
    select * into selected from public.good_vibes_messages m where enabled and time_of_day in ('any',period)
      and not exists(select 1 from public.good_vibes_message_usage h where h.user_id=r.user_id and h.channel='push' and h.period='any' and h.cycle=v_cycle and h.message_id=m.id)
      order by md5(r.user_id::text||':'||v_cycle::text||':'||id) limit 1;
    if selected.id is null then
      select * into selected from public.good_vibes_messages m where enabled
        and not exists(select 1 from public.good_vibes_message_usage h where h.user_id=r.user_id and h.channel='push' and h.period='any' and h.cycle=v_cycle and h.message_id=m.id)
        order by md5(r.user_id::text||':'||v_cycle::text||':'||id) limit 1;
    end if;
    if selected.id is null then
      v_cycle:=v_cycle+1;
      select * into selected from public.good_vibes_messages m where enabled and time_of_day in ('any',period)
        order by md5(r.user_id::text||':'||v_cycle::text||':'||id) limit 1;
      if selected.id is null then
        select * into selected from public.good_vibes_messages m where enabled order by md5(r.user_id::text||':'||v_cycle::text||':'||id) limit 1;
      end if;
    end if;
    insert into public.good_vibes_push_outbox(recipient_id,subscription_id,sequence,scheduled_day,message_id,body)
      select r.user_id,sub.id,r.sequence+1,daily,selected.id,selected.message from public.web_push_subscriptions sub
      where sub.user_id=r.user_id and eba_private.connect_is_active(r.user_id)
      on conflict(recipient_id,sequence,subscription_id) do nothing;
    if not found then continue; end if;
    insert into public.good_vibes_message_usage(user_id,channel,period,cycle,message_id)
      values(r.user_id,'push','any',v_cycle,selected.id) on conflict do nothing;
    update public.good_vibes_state set push_cursor=push_cursor+1,push_cycle=v_cycle,
      sequence=sequence+1,deliveries_today=deliveries_today+1,
      next_delivery_at=case when deliveries_today+1>=c.max_daily_notifications then null else
        case when (eba_private.good_vibes_next_work_time(now()+make_interval(mins=>case when deliveries_today=0 then c.second_delay_minutes
          else c.followup_min_minutes+mod(abs(hashtext(r.user_id::text||':'||(sequence+1)::text)::bigint),
          (c.followup_max_minutes-c.followup_min_minutes+1)::bigint)::integer end)) at time zone 'Africa/Lagos')::date=daily
        then eba_private.good_vibes_next_work_time(now()+make_interval(mins=>case when deliveries_today=0 then c.second_delay_minutes
          else c.followup_min_minutes+mod(abs(hashtext(r.user_id::text||':'||(sequence+1)::text)::bigint),
          (c.followup_max_minutes-c.followup_min_minutes+1)::bigint)::integer end)) else null end end,
      schedule_day=daily,updated_at=now() where user_id=r.user_id;
    made:=made+1;
  end loop;
  return made;
end; $$;
revoke all on function public.good_vibes_schedule_due(integer) from public,anon,authenticated;
grant execute on function public.good_vibes_schedule_due(integer) to service_role;

-- The existing claim/finish RPCs already lease and validate each subscription
-- independently. Keep the current active membership, mute, workday, retry,
-- rotation and per-account quota checks and Cron recovery unchanged.
notify pgrst,'reload schema';
commit;
