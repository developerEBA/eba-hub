-- Read-only. Run before 20261217001800_web_push_outbox.sql.
-- game_room_id is optional: the migration reads it only through to_jsonb.
with required(object_name,available) as (values
 ('public.hub_notifications',to_regclass('public.hub_notifications') is not null),
 ('public.staff_memberships',to_regclass('public.staff_memberships') is not null),
 ('public.staff_department_assignments',to_regclass('public.staff_department_assignments') is not null),
 ('public.approval_requests',to_regclass('public.approval_requests') is not null),
 ('public.connect_messages',to_regclass('public.connect_messages') is not null),
 ('public.connect_message_reads',to_regclass('public.connect_message_reads') is not null),
 ('public.connect_profiles',to_regclass('public.connect_profiles') is not null),
 ('auth.users',to_regclass('auth.users') is not null),
 ('eba_private.connect_user_can_read(uuid,uuid)',to_regprocedure('eba_private.connect_user_can_read(uuid,uuid)') is not null),
 ('eba_private.connect_is_active(uuid)',to_regprocedure('eba_private.connect_is_active(uuid)') is not null)
)
select object_name,available from required order by object_name;

select table_name,column_name,is_nullable,data_type
from information_schema.columns
where (table_schema='public' and table_name='hub_notifications'
       and column_name in ('id','recipient_id','read_at','conversation_id','message_id','approval_id',
         'client_message_id','calendar_occurrence_id','calendar_revision','calendar_lead_minutes','task_reminder_id'))
   or (table_schema='public' and table_name='connect_messages'
       and column_name in ('id','conversation_id','sender_id','kind','body','deleted_at','sent_at'))
   or (table_schema='public' and table_name='connect_message_reads' and column_name in ('message_id','user_id'))
   or (table_schema='public' and table_name='connect_profiles' and column_name in ('user_id','first_signed_in_at'))
   or (table_schema='public' and table_name='approval_requests' and column_name in ('id','department','requester_id'))
   or (table_schema='public' and table_name='staff_memberships' and column_name in ('user_id','role','status'))
   or (table_schema='public' and table_name='staff_department_assignments' and column_name in ('user_id','department'))
   or (table_schema='auth' and table_name='users' and column_name in ('id','email','email_confirmed_at','deleted_at','banned_until'))
order by table_name,column_name;

with required_columns(schema_name,table_name,column_names) as (values
 ('public','hub_notifications',array['id','recipient_id','read_at']::text[]),
 ('public','staff_memberships',array['user_id','role','status']::text[]),
 ('public','staff_department_assignments',array['user_id','department']::text[]),
 ('public','approval_requests',array['id','department','requester_id']::text[]),
 ('auth','users',array['id','email','email_confirmed_at','deleted_at','banned_until']::text[]),
 ('public','connect_messages',array['id','conversation_id','sender_id','kind','body','deleted_at','sent_at']::text[]),
 ('public','connect_message_reads',array['message_id','user_id']::text[]),
 ('public','connect_profiles',array['user_id','first_signed_in_at']::text[])
), observed as (
 select r.schema_name,r.table_name,r.column_names,
   array(select unnest(r.column_names) except select c.column_name from information_schema.columns c
     where c.table_schema=r.schema_name and c.table_name=r.table_name) as missing
 from required_columns r
)
select schema_name,table_name,missing,cardinality(missing)=0 as ready from observed order by schema_name,table_name;

select exists(select 1 from information_schema.columns where table_schema='public'
  and table_name='hub_notifications' and column_name='game_room_id') as game_room_id_available,
  exists(select 1 from information_schema.columns where table_schema='public'
  and table_name='hub_notifications' and column_name='calendar_occurrence_id') as calendar_alerts_available,
  to_regclass('public.calendar_occurrences') is not null as calendar_occurrences_available,
  to_regclass('public.game_invites') is not null as game_invites_available;

select 'service_role' as role_name,
  has_table_privilege('service_role','public.hub_notifications','select') as can_read_notifications;
