-- Read-only post-rollout verification for the Games challenge sequence.
begin read only;
select to_regprocedure('public.games_lobby_command(uuid,uuid,uuid,text,jsonb)') as lobby_rpc,
       to_regprocedure('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer,jsonb)') as bound_commit_rpc,
       to_regprocedure('public.games_request_check(uuid,uuid,uuid,text,jsonb)') as request_binding_check,
       to_regprocedure('public.games_challenge_create_group(uuid,uuid,text,uuid[])') as group_challenge_rpc,
       to_regprocedure('public.games_challenge_respond(uuid,uuid,uuid,text)') as response_rpc,
       to_regprocedure('public.games_my_challenges(uuid)') as challenge_list_rpc;
select column_name,data_type,is_nullable from information_schema.columns
where table_schema='public' and table_name='hub_notifications' and column_name in('game_room_id','task_reminder_id','workflow_event_id','employee_task_completion_event_id','department_task_completion_event_id')
order by column_name;
select conname,contype,pg_get_constraintdef(oid) as definition from pg_constraint
where conrelid='public.hub_notifications'::regclass and conname in('hub_notifications_check','hub_game_room_notification_fk','hub_game_invitation_recipient_fk','hub_task_reminder_game_room_exclusive');
select indexname,indexdef from pg_indexes where schemaname='public' and tablename='hub_notifications'
 and indexname in('hub_game_invitation_once','hub_workflow_notification_once','hub_task_deadline_reminder_once');
select schemaname,tablename,policyname,permissive,cmd,qual,with_check from pg_policies
 where schemaname='public' and tablename in('hub_notifications','game_rooms','game_invites') order by tablename,policyname;
select c.relname as table_name,t.tgname,pg_get_triggerdef(t.oid) as definition
from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='game_invites' and not t.tgisinternal order by t.tgname;
select pg_get_functiondef('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'::regprocedure) as current_push_gate,
       pg_get_functiondef('eba_private.notify_game_response()'::regprocedure) as host_response_producer;
select position('i.status=''pending''' in pg_get_functiondef('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'::regprocedure))>0 as invitation_requires_pending,
       position('i.expires_at>statement_timestamp()' in pg_get_functiondef('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'::regprocedure))>0 as invitation_requires_unexpired,
       position('r.status=''waiting''' in pg_get_functiondef('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'::regprocedure))>0 as invitation_requires_open_room,
       position('count(*) from public.game_players p' in pg_get_functiondef('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'::regprocedure))>0 as invitation_requires_open_seat,
       position('connect_is_active(i.user_id)' in pg_get_functiondef('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'::regprocedure))>0 as invitation_rechecks_current_invitee,
       position('connect_is_active(i.invited_by)' in pg_get_functiondef('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'::regprocedure))>0 as invitation_rechecks_current_inviter;
rollback;
