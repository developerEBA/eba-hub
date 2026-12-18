-- Read-only verification for Employee Games access.
select public.games_access() as current_actor_has_game_access,
 to_regprocedure('public.games_lobby_command(uuid,uuid,uuid,text,jsonb)') is not null as lobby_rpc_exists,
 to_regprocedure('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer)') is not null as validated_move_rpc_exists,
 to_regprocedure('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer,jsonb)') is not null as bound_commit_rpc_exists;
select c.conname,pg_get_constraintdef(c.oid) as definition
from pg_constraint c where c.conrelid='public.hub_notifications'::regclass
  and c.conname='hub_game_notification_mention_check';
select position('p_version is null' in pg_get_functiondef(
  'public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer,jsonb)'::regprocedure))>0 as null_version_rejected,
  pg_get_functiondef('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer,jsonb)'::regprocedure) as bound_commit_definition;
select position('connect_is_active(p_actor)' in pg_get_functiondef('public.games_lobby_command(uuid,uuid,uuid,text,jsonb)'::regprocedure))>0 as lobby_rechecks_membership,
 position('connect_is_active(v_target)' in pg_get_functiondef('public.games_lobby_command(uuid,uuid,uuid,text,jsonb)'::regprocedure))>0 as invite_target_rechecks_membership,
 position('connect_is_active(p_actor)' in pg_get_functiondef('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer)'::regprocedure))>0 as move_rechecks_membership,
 position('connect_is_active(new.user_id)' in pg_get_functiondef('public.notify_game_invitation()'::regprocedure))>0 as invitation_alert_calendar_independent;
