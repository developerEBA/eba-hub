begin transaction read only;
select current_database() as database_name, current_user as inspected_as;
select to_regclass('public.calendar_occurrences') as occurrences,
       to_regclass('public.calendar_reminders') as reminders,
       to_regclass('public.calendar_requests') as requests,
       to_regclass('public.calendar_occurrence_participant_sources') as participant_sources;
select table_name,column_name,data_type
from information_schema.columns
where table_schema='public' and table_name in('calendar_occurrences','calendar_reminders','calendar_sync_jobs','staff_memberships')
  and column_name in('source','attendee_ids','reminder_revision','status','role','version','desired_version','occurrence_id',
    'organizer_id','ordinal','original_starts_at','starts_at','ends_at','series_id','cancellation_reason','department_targets',
    'provider_event_id','sync_status','request_id','actor_id','request_hash','user_id','email_confirmed_at','deleted_at','banned_until',
    'invitation_mode','individual_override')
order by table_name,column_name;
-- Historical records cannot be classified safely by attendee-source rows or
-- current organiser role. The migration leaves invitation_mode=legacy and
-- conservatively marks moved dates as individual exceptions.
select count(*) as existing_company_occurrences,
       count(*) filter(where source='google') as imported_google_occurrences_read_only,
       count(*) filter(where source is distinct from 'google' and starts_at is distinct from original_starts_at) as moved_company_occurrences_to_protect
from public.calendar_occurrences;
-- Confirm the hosted v1 validation/expansion baseline and inspect departments
-- that have verified HOD/Employee accounts but no CEO/Admin assignment.
select p.oid::regprocedure as signature,pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in('calendar_mutate_v1','calendar_record_mutation_sources');
select a.department,
 count(*) filter(where m.role in('hod','staff') and u.email_confirmed_at is not null
   and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())) as verified_hod_employee_assignments,
 count(*) filter(where m.role in('ceo','admin')) as executive_assignments
from public.staff_department_assignments a join public.staff_memberships m on m.user_id=a.user_id
join auth.users u on u.id=a.user_id where m.status='active' group by a.department order by a.department;
with required_objects(kind,name,present) as (
 values
 ('table','public.calendar_series',to_regclass('public.calendar_series') is not null),
 ('table','public.calendar_occurrence_participant_sources',to_regclass('public.calendar_occurrence_participant_sources') is not null),
 ('table','public.calendar_requests',to_regclass('public.calendar_requests') is not null),
 ('table','public.calendar_reminders',to_regclass('public.calendar_reminders') is not null),
 ('table','public.calendar_sync_jobs',to_regclass('public.calendar_sync_jobs') is not null),
 ('function','public.calendar_hod_create(uuid,uuid,jsonb)',to_regprocedure('public.calendar_hod_create(uuid,uuid,jsonb)') is not null),
 ('function','public.calendar_mutate_v1(uuid,uuid,text,uuid,text,integer,jsonb)',to_regprocedure('public.calendar_mutate_v1(uuid,uuid,text,uuid,text,integer,jsonb)') is not null),
 ('function','public.calendar_record_mutation_sources(uuid,uuid[])',to_regprocedure('public.calendar_record_mutation_sources(uuid,uuid[])') is not null),
 ('function','public.calendar_reminder_account_active(uuid)',to_regprocedure('public.calendar_reminder_account_active(uuid)') is not null),
 ('function','public.calendar_mutate(uuid,uuid,text,uuid,text,integer,jsonb)',to_regprocedure('public.calendar_mutate(uuid,uuid,text,uuid,text,integer,jsonb)') is not null),
 ('function','eba_private.calendar_required_source(uuid)',to_regprocedure('eba_private.calendar_required_source(uuid)') is not null),
 ('function','eba_private.hod_dashboard_member(uuid)',to_regprocedure('eba_private.hod_dashboard_member(uuid)') is not null),
 ('function','public.calendar_access()',to_regprocedure('public.calendar_access()') is not null),
 ('policy','organizer/invitee calendar SELECT',exists(select 1 from pg_policies where schemaname='public' and tablename='calendar_occurrences' and policyname='Only organizer and explicitly invited people read occurrences'))
)
select kind,name,case when present then 'PRESENT' else 'MISSING' end as state
from required_objects order by kind,name;
select policyname,permissive,roles,cmd,qual,with_check
from pg_policies where schemaname='public' and tablename in('calendar_occurrences','hub_notifications')
order by tablename,policyname;
select p.oid::regprocedure as signature, pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where (n.nspname,p.proname) in (('public','calendar_hod_create'),('public','calendar_hod_create_v1'),('public','calendar_mutate_v1'),
 ('public','calendar_mutate'),('public','calendar_google_people'),('public','calendar_reminder_account_active'),
 ('public','calendar_employee_access'),('eba_private','employee_calendar_member'),
 ('public','calendar_enforce_required_participants'),('public','calendar_record_participant_sources'),
 ('public','calendar_record_mutation_sources'),('eba_private','calendar_reconcile_occurrence'),('public','calendar_access'),
 ('public','calendar_hod_mutate'),('public','calendar_employee_access'),('eba_private','employee_calendar_member'))
order by p.oid::regprocedure::text;
select tgname,pg_get_triggerdef(oid) as definition from pg_trigger
where not tgisinternal and (tgrelid=to_regclass('public.calendar_occurrences') or tgrelid=to_regclass('public.calendar_reminders'))
order by tgrelid::regclass::text,tgname;
select 'calendar_google_progress' as expected_trigger,exists(select 1 from pg_trigger where not tgisinternal and tgname='calendar_google_progress' and tgrelid=to_regclass('public.calendar_occurrences')) as present
union all select 'calendar_queue_google',exists(select 1 from pg_trigger where not tgisinternal and tgname='calendar_queue_google' and tgrelid=to_regclass('public.calendar_occurrences'));
select to_regprocedure('public.web_push_claim_outbox(integer)') as web_push_claim,
       to_regprocedure('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)') as web_push_recipient_guard,
       to_regclass('public.web_push_outbox') as web_push_outbox;
select routine_schema,routine_name,grantee,privilege_type
from information_schema.routine_privileges
where (routine_schema,routine_name) in (('public','calendar_hod_mutate'),('public','calendar_hod_create'),
 ('public','calendar_employee_access'),('eba_private','employee_calendar_member'))
order by routine_schema,routine_name,grantee;
rollback;
