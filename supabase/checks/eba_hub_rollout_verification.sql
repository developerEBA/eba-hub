-- Read-only post-install verification for the reviewed rollout sequence.
-- Returns one JSON result; inspect definitions for signature/authorization compatibility.
begin read only;
with expected(signature,group_name) as (values
 ('public.employee_project_people()','projects'),
 ('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)','projects'),
 ('public.employee_overview_open_tasks()','projects'),
 ('public.employee_project_list()','projects'),
 ('public.hod_department_approval_summary()','approvals'),
 ('public.period_recognition_hod_employee_month_candidates()','voting'),
 ('public.period_recognition_hod_employee_month_vote(uuid)','voting'),
 ('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer,jsonb)','games'),
 ('public.games_challenge_create_group(uuid,uuid,text,uuid[])','games'),
 ('public.games_challenge_respond(uuid,uuid,uuid,text)','games'),
 ('public.games_my_challenges(uuid)','games'),
 ('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)','web_push'),
 ('eba_private.workflow_event_recipient_current(bigint,uuid)','workflow'),
 ('public.web_push_claim_outbox(integer)','web_push'),
 ('public.web_push_finish_outbox(bigint,uuid,text,text)','web_push')
),
functions as (
 select jsonb_agg(jsonb_build_object('group',e.group_name,'signature',e.signature,
   'installed',to_regprocedure(e.signature) is not null,
   'execute_authenticated',case when to_regprocedure(e.signature) is null then null else has_function_privilege('authenticated',to_regprocedure(e.signature),'EXECUTE') end,
   'execute_service_role',case when to_regprocedure(e.signature) is null then null else has_function_privilege('service_role',to_regprocedure(e.signature),'EXECUTE') end,
   'definition',case when to_regprocedure(e.signature) is null then null else pg_get_functiondef(to_regprocedure(e.signature)) end) order by e.group_name,e.signature) data from expected e
),
objects as (
 select jsonb_agg(jsonb_build_object('name',x.name,'present',to_regclass(x.name) is not null) order by x.name) data from (values
 ('public.workflow_notification_events'),('public.employee_project_task_completion_events'),('public.department_plan_item_completion_events'),
 ('public.game_challenge_requests'),('public.web_push_subscriptions'),('public.web_push_outbox'),('public.period_employee_month_ballots')) x(name)
),
checks as (
 select coalesce(jsonb_agg(jsonb_build_object('table',c.conrelid::regclass::text,'name',c.conname,'definition',pg_get_constraintdef(c.oid)) order by c.conname),'[]'::jsonb) data
 from pg_constraint c where c.conrelid in(to_regclass('public.hub_notifications'),to_regclass('public.game_rooms'),to_regclass('public.game_invites'),to_regclass('public.employee_project_tasks'))
),
policies as (
 select coalesce(jsonb_agg(jsonb_build_object('table',p.schemaname||'.'||p.tablename,'name',p.policyname,'permissive',p.permissive,'roles',p.roles,'command',p.cmd,'using',p.qual,'check',p.with_check) order by p.tablename,p.policyname),'[]'::jsonb) data
 from pg_policies p where p.schemaname='public' and p.tablename in('hub_notifications','game_rooms','game_players','game_invites','approval_requests','calendar_occurrences','workflow_notification_events','web_push_subscriptions','web_push_outbox')
)
select jsonb_pretty(jsonb_build_object(
 'functions_and_grants',functions.data,'expected_tables',objects.data,
 'constraints',checks.data,'policies',policies.data,
 'forward_fix_signals',jsonb_build_object(
   'game_invitation_requires_current_invitee',case when to_regprocedure('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)') is null then false
     else position('connect_is_active(i.user_id)' in pg_get_functiondef('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)'::regprocedure))>0 end,
   'task_picker_has_department_and_role_gates',case when to_regprocedure('public.employee_project_people()') is null then false
     else position('staff_department_assignments' in pg_get_functiondef('public.employee_project_people()'::regprocedure))>0
       and position('''staff''' in pg_get_functiondef('public.employee_project_people()'::regprocedure))>0
       and position('''hod''' in pg_get_functiondef('public.employee_project_people()'::regprocedure))>0
       and position('''admin''' in pg_get_functiondef('public.employee_project_people()'::regprocedure))>0 end,
   'task_save_has_department_and_role_gates',case when to_regprocedure('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)') is null then false
     else position('staff_department_assignments' in pg_get_functiondef('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)'::regprocedure))>0
       and position('Employees cannot assign work to another person' in pg_get_functiondef('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)'::regprocedure))>0
       and position('''staff''' in pg_get_functiondef('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)'::regprocedure))>0
       and position('''hod''' in pg_get_functiondef('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)'::regprocedure))>0
       and position('''admin''' in pg_get_functiondef('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)'::regprocedure))>0 end),
 'games_capacity','game_rooms constraint must allow ludo/trivia 2-4 and restrict chess/checkers/tic-tac-toe to 2',
 'notification_payload','hub_notifications_check must retain prior event shapes; game_room_id alerts must require current invite and is_mention absent/null/false only',
 'task_assignment','Every role may self-assign; CEO/Admin may assign to active verified Employees, HODs and Admins; HOD may assign to active verified Employees and HOD peers sharing an assigned department; Employees cannot assign others. Verify the function definitions and department join manually.',
 'installation_note','This verifies live object definitions only. Compare against the reviewed migrations and do not treat existence as proof that behavior was exercised.')) as eba_hub_rollout_verification;
rollback;
