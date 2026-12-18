-- Read-only HOSTED BASELINE preflight for the complete Games rollout.
-- Run before any of 20261217000700, 20261217001400, or 20261218000500.
-- It reports only objects that exist before the rollout.
begin read only;

select to_regclass('public.game_rooms') as game_rooms,
       to_regclass('public.game_players') as game_players,
       to_regclass('public.game_invites') as game_invites,
       to_regclass('public.game_requests') as game_requests,
       to_regclass('public.game_states') as game_states,
       to_regclass('public.game_results') as game_results,
       to_regclass('public.game_nights') as game_nights,
       to_regclass('public.hub_notifications') as hub_notifications,
       to_regclass('public.staff_memberships') as staff_memberships,
       to_regclass('public.connect_profiles') as connect_profiles,
       to_regprocedure('public.games_lobby_command(uuid,uuid,uuid,text,jsonb)') as hosted_lobby_rpc,
       to_regprocedure('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer)') as hosted_commit_rpc,
       to_regprocedure('eba_private.connect_is_active(uuid)') as active_membership_gate,
       to_regprocedure('eba_private.hod_dashboard_member(uuid)') as hod_eligibility_gate,
       to_regprocedure('public.games_access()') as games_access_policy_helper;

-- The baseline invitation table must have the columns and composite key needed
-- for creating the notification reference before challenge metadata is added.
select table_name,column_name,data_type,is_nullable
from information_schema.columns
where table_schema='public'
  and (table_name,column_name) in (
    ('game_rooms','id'),('game_rooms','game'),('game_rooms','host_id'),('game_rooms','capacity'),('game_rooms','visibility'),('game_rooms','status'),
    ('game_players','room_id'),('game_players','user_id'),('game_players','seat'),('game_players','left_at'),
    ('game_invites','room_id'),('game_invites','user_id'),('game_requests','actor_id'),('game_requests','request_id'),('game_requests','room_id'),
    ('hub_notifications','recipient_id'),('hub_notifications','created_at'),('staff_memberships','user_id'),('staff_memberships','role'),('staff_memberships','status'),
    ('connect_profiles','user_id'),('connect_profiles','display_name'))
order by table_name,ordinal_position;

select c.conrelid::regclass as relation,c.conname,c.contype,pg_get_constraintdef(c.oid) as definition
from pg_constraint c
where c.conrelid in (to_regclass('public.game_rooms'),to_regclass('public.game_invites'),
                     to_regclass('public.game_requests'),to_regclass('public.hub_notifications'))
order by relation,c.conname;

-- Explicit pass/fail signals for the required hosted baseline keys and room capacities.
select
  exists(select 1 from pg_constraint where conrelid=to_regclass('public.game_invites') and contype in ('p','u') and pg_get_constraintdef(oid) ilike '%(room_id, user_id)%') as invite_room_user_key_present,
  exists(select 1 from pg_constraint where conrelid=to_regclass('public.game_requests') and contype in ('p','u') and pg_get_constraintdef(oid) ilike '%(actor_id, request_id)%') as request_actor_id_key_present,
  exists(select 1 from pg_constraint where conrelid=to_regclass('public.game_rooms') and contype='c' and pg_get_constraintdef(oid) ilike '%ludo%' and pg_get_constraintdef(oid) ilike '%trivia%' and pg_get_constraintdef(oid) ilike '%capacity = 2%') as supported_game_capacity_check_present,
  exists(select 1 from pg_constraint where conrelid=to_regclass('public.hub_notifications') and conname='hub_notifications_check') as notification_payload_check_present;

select schemaname,tablename,indexname,indexdef
from pg_indexes where schemaname='public' and tablename in ('game_invites','game_requests','hub_notifications')
order by tablename,indexname;

select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
from pg_policies where schemaname='public' and tablename in ('hub_notifications','game_rooms','game_players','game_invites')
order by tablename,policyname;

select c.relname as table_name,t.tgname,pg_get_triggerdef(t.oid) as definition
from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('game_invites','hub_notifications') and not t.tgisinternal
order by c.relname,t.tgname;

select pg_get_constraintdef(oid) as hosted_notification_payload_constraint
from pg_constraint where conrelid=to_regclass('public.hub_notifications') and conname='hub_notifications_check';
rollback;



