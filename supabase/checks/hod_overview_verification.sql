-- Read-only post-migration verification for 20261218000400.
begin transaction read only;
with functions as (
  select pg_get_functiondef(to_regprocedure('public.employee_project_people()')) as people,
         pg_get_functiondef(to_regprocedure('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)')) as task_save,
         pg_get_functiondef(to_regprocedure('public.employee_overview_open_tasks()')) as overview_tasks,
         pg_get_functiondef(to_regprocedure('eba_private.decide_approval(uuid,text,text)')) as decide,
         pg_get_functiondef(to_regprocedure('public.period_recognition_hod_employee_month_vote(uuid)')) as vote
), checks(name,passed) as (
 select 'Assigned reviewer column is nullable and indexed',exists(select 1 from information_schema.columns where table_schema='public' and table_name='approval_requests' and column_name='assigned_reviewer_id' and is_nullable='YES') and exists(select 1 from pg_indexes where schemaname='public' and tablename='approval_requests' and indexdef ilike '%assigned_reviewer_id%') union all
 select 'HOD project recipient picker includes shared-department HOD peers',people like '%peer.department=own.department%' from functions union all
 select 'HOD standalone task save requires shared-department HOD peers',task_save like '%peer.department=own.department%' from functions union all
 select 'HOD Needs Attention excludes self-assigned records',overview_tasks like '%t.assigned_by is distinct from person%' from functions union all
 select 'HOD approval decisions remain limited to explicit assignments and leave/absence types',decide like '%hod_can_review_approval%' and decide like '%leave%' from functions union all
 select 'HOD ballot insert retains per-period voter uniqueness',exists(select 1 from pg_constraint where conrelid='public.period_employee_month_ballots'::regclass and contype='p' and pg_get_constraintdef(oid) like '%period_start, voter_id%') union all
 select 'HOD ballot function scopes nominees to assigned departments and ignores duplicates',vote like '%voter_dept.department%' and vote like '%on conflict(period_start,voter_id) do nothing%' from functions
)
select name,case when passed then 'PASS' else 'FAIL' end as result from checks order by name;
rollback;
