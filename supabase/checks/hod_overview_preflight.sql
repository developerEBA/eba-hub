-- Read-only preflight for the unapplied HOD Overview migration chain.
-- Apply order after the named hosted baseline prerequisites:
-- 1) 20261218000200_task_assignment_completion_updates.sql
-- 2) 20261218000300_workflow_event_notifications.sql
-- 3) 20261218000400_hod_overview_scopes.sql
-- 4) 20261218000600_employee_month_voting_scope.sql (required final cross-department vote scope)
-- Voting prerequisites: 20261217001100_employee_month_result_visibility.sql,
-- 20261217001200_employee_month_ballots.sql, and
-- 20261217001300_employee_month_admin_publication.sql.
-- 00200 also requires the existing Employee Projects/department-plan and
-- task-progress schema; 00300 additionally requires task reminders (17001000),
-- Web Push (17001800), announcement publishing (17000800), Calendar access
-- (16000200), and Games invitation migrations (17000700/17001400).
begin transaction read only;
select current_database() as database_name, current_user as inspected_as;
with required_objects(kind,name,present) as (
  values
    ('table','public.approval_requests',to_regclass('public.approval_requests') is not null),
    ('table','public.hub_notifications',to_regclass('public.hub_notifications') is not null),
    ('table','public.staff_department_assignments',to_regclass('public.staff_department_assignments') is not null),
    ('table','public.period_employee_month_ballots',to_regclass('public.period_employee_month_ballots') is not null),
    ('function','eba_private.hod_dashboard_member(uuid)',to_regprocedure('eba_private.hod_dashboard_member(uuid)') is not null),
    ('function','eba_private.hod_in_department(uuid,text)',to_regprocedure('eba_private.hod_in_department(uuid,text)') is not null),
    ('function','eba_private.employee_request_member(uuid,text)',to_regprocedure('eba_private.employee_request_member(uuid,text)') is not null),
    ('function','public.employee_project_people()',to_regprocedure('public.employee_project_people()') is not null),
    ('function','public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)',to_regprocedure('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)') is not null),
    ('function','public.employee_overview_open_tasks()',to_regprocedure('public.employee_overview_open_tasks()') is not null),
    ('function','eba_private.web_push_approval_visible(uuid,uuid)',to_regprocedure('eba_private.web_push_approval_visible(uuid,uuid)') is not null)
)
select kind,name,case when present then 'PRESENT' else 'MISSING' end as state from required_objects order by kind,name;
select table_name,column_name,data_type,is_nullable from information_schema.columns
where table_schema='public' and table_name in('approval_requests','staff_memberships','connect_profiles','staff_department_assignments')
  and column_name in('id','request_type','requester_id','department','assigned_reviewer_id','reviewer_id','status','role','status','display_name','user_id')
order by table_name,column_name;
-- Enumerate every INSERT/ALL approval policy, including permissive legacy names.
-- Any unexpected PERMISSIVE policy is a routing bypass and must be resolved
-- before applying 00400; the migration itself fails closed on the same condition.
select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
from pg_policies where schemaname='public' and tablename='approval_requests'
  and cmd in('INSERT','ALL') order by permissive,policyname;
select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies
where schemaname='public' and tablename in('approval_requests','hub_notifications','employee_project_tasks')
order by tablename,policyname;
select p.oid::regprocedure as signature,pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where (n.nspname,p.proname) in(('public','employee_project_people'),('public','employee_project_task_save'),
 ('public','employee_overview_open_tasks'),('public','hod_department_approval_summary'),('eba_private','decide_approval'),
 ('eba_private','web_push_approval_visible')) order by p.oid::regprocedure::text;
-- Calendar remains fail-closed when rollout columns are absent. This candidate
-- report is a manual audit aid only; title matches never grant meeting access.
select table_name,column_name from information_schema.columns
where table_schema='public' and table_name='calendar_occurrences'
  and column_name in('id','title','starts_at','organizer_id','attendee_ids','department_targets','status')
order by column_name;
select m.user_id as development_hod_id,a.department as assigned_department
from public.staff_memberships m join public.staff_department_assignments a on a.user_id=m.user_id
where m.role='hod' and m.status='active' and a.department='development'
order by m.user_id;
with development_hods as (
  select m.user_id from public.staff_memberships m
  join public.staff_department_assignments a on a.user_id=m.user_id and a.department='development'
  where m.role='hod' and m.status='active'
)
select (to_jsonb(o)->>'id') as occurrence_id,(to_jsonb(o)->>'title') as title,
       (to_jsonb(o)->>'starts_at') as starts_at,h.user_id as development_hod_id,
       coalesce(to_jsonb(o)->'department_targets','[]'::jsonb) as department_targets,
       coalesce(to_jsonb(o)->'attendee_ids','[]'::jsonb) as attendee_ids,
       (coalesce(to_jsonb(o)->'department_targets','[]'::jsonb) ? 'development') as targets_development,
       (coalesce(to_jsonb(o)->'attendee_ids','[]'::jsonb) @> jsonb_build_array(h.user_id::text)) as explicitly_attends,
       not (coalesce(to_jsonb(o)->'attendee_ids','[]'::jsonb) @> jsonb_build_array(h.user_id::text)) as invite_review_candidate
from public.calendar_occurrences o cross join development_hods h
where to_jsonb(o)->>'status'='scheduled'
  and to_jsonb(o)->>'source' is distinct from 'google'
  and ((coalesce(to_jsonb(o)->'department_targets','[]'::jsonb) ? 'development')
    or lower(coalesce(to_jsonb(o)->>'title','')) ~ '(development|website|graphics)')
order by to_jsonb(o)->>'starts_at',to_jsonb(o)->>'id',h.user_id;rollback;
