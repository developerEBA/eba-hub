-- Read-only preflight for 20261217000600_employee_connect_access.sql
select to_regclass('public.staff_memberships') as staff_memberships,
       to_regclass('public.staff_department_assignments') as department_assignments,
       to_regclass('public.connect_profiles') as connect_profiles,
       to_regclass('public.connect_conversations') as conversations,
       to_regclass('public.connect_messages') as messages,
       to_regclass('public.connect_message_reads') as message_reads,
       to_regclass('public.hub_notifications') as notifications,
       to_regprocedure('eba_private.connect_is_active(uuid)') as connect_active,
       to_regprocedure('eba_private.connect_user_can_read(uuid,uuid)') as typed_room_read,
       to_regprocedure('eba_private.connect_can_write(uuid)') as typed_room_write,
       to_regprocedure('eba_private.connect_open_dm(uuid)') as open_dm,
       to_regprocedure('public.games_access()') as games_access;
select schemaname,tablename,policyname,cmd,permissive,roles,qual,with_check
from pg_policies where (schemaname='public' and tablename in ('connect_profiles','connect_conversations','connect_messages','connect_message_reads','hub_notifications'))
   or (schemaname='storage' and tablename='objects') order by schemaname,tablename,policyname;
select n.nspname as schema_name,p.proname,pg_get_function_identity_arguments(p.oid) as arguments
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where p.oid in ('eba_private.connect_is_active(uuid)'::regprocedure,'eba_private.connect_open_dm(uuid)'::regprocedure,
  'public.connect_unread_counts()'::regprocedure,'public.games_access()'::regprocedure)
order by schema_name,proname;
