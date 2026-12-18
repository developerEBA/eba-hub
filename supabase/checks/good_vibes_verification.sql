-- Read-only post-migration checks for 20261218001600_good_vibes_automation.sql.
do $$ declare n integer; begin
  select count(*) into n from public.good_vibes_messages;
  if n<>200 then raise exception 'Expected 200 seeded Good Vibes messages, got %',n; end if;
  if not exists(select 1 from public.good_vibes_messages where daily_eligible and enabled) then raise exception 'No enabled Message of the Day content'; end if;
  if not exists(select 1 from public.good_vibes_settings where singleton and first_delay_minutes=10 and second_delay_minutes=50
    and followup_min_minutes=100 and followup_max_minutes=180 and work_start=time '09:00' and work_end=time '17:00')
    then raise exception 'Good Vibes timing defaults are incorrect'; end if;
  if to_regprocedure('public.good_vibes_dashboard_entry()') is null
    or to_regprocedure('public.good_vibes_get_preference()') is null
    or to_regprocedure('public.good_vibes_set_muted(boolean)') is null
    or to_regprocedure('public.good_vibes_schedule_due(integer)') is null
    or to_regprocedure('public.good_vibes_claim_push(integer)') is null
    or to_regprocedure('public.good_vibes_finish_push(bigint,uuid,text,text)') is null
    then raise exception 'A required Good Vibes RPC is missing'; end if;
  if has_table_privilege('authenticated','public.good_vibes_messages','select')
    or has_table_privilege('authenticated','public.good_vibes_push_outbox','select')
    or has_table_privilege('anon','public.good_vibes_state','select')
    then raise exception 'Good Vibes private tables are exposed'; end if;
end $$;

select category,count(*) as messages,count(*) filter(where daily_eligible) as daily_messages
from public.good_vibes_messages group by category order by category;
