-- Consolidated read-only rollout preflight. Returns exactly one named JSON result.
-- Does not assume any pending Employee/Games objects exist.
begin read only;
with
required_relations(name,group_name) as (values
 ('public.hub_notifications','notifications'),('public.employee_project_tasks','projects'),
 ('public.employee_project_task_requests','projects'),('public.employee_project_task_completion_events','projects'),
 ('public.department_plan_items','department_plans'),('public.department_plans','department_plans'),
 ('public.department_plan_item_completion_events','department_plans'),('public.approval_requests','approvals'),
 ('public.calendar_occurrences','calendar'),('public.game_rooms','games'),('public.game_players','games'),
 ('public.game_invites','games'),('public.game_requests','games'),('public.game_request_bindings','games'),
 ('public.game_challenge_requests','games'),('public.workflow_notification_events','workflow'),
 ('public.period_employee_month_ballots','voting'),('public.web_push_subscriptions','web_push'),('public.web_push_outbox','web_push')
),
required_columns(table_schema,table_name,column_name,group_name) as (values
 ('public','hub_notifications','recipient_id','notifications'),('public','hub_notifications','is_mention','games'),
 ('public','hub_notifications','game_room_id','games'),('public','hub_notifications','workflow_event_id','workflow'),
 ('public','hub_notifications','task_reminder_id','reminders'),('public','hub_notifications','employee_task_completion_event_id','projects'),
 ('public','staff_department_assignments','user_id','projects'),('public','staff_department_assignments','department','projects'),
 ('public','hub_notifications','department_task_completion_event_id','department_plans'),
 ('public','employee_project_tasks','assigned_by','projects'),('public','employee_project_tasks','assigned_by_role','projects'),
 ('public','employee_project_tasks','assignment_version','projects'),('public','employee_project_tasks','assignee_user_id','projects'),
 ('public','department_plan_items','assigned_by_role','department_plans'),('public','department_plan_items','assigned_at','department_plans'),
 ('public','department_plans','submitted_by','department_plans'),('public','approval_requests','assigned_reviewer_id','approvals'),
 ('public','calendar_occurrences','attendee_ids','calendar'),('public','calendar_occurrences','organizer_id','calendar'),
 ('public','game_rooms','capacity','games'),('public','game_rooms','status','games'),
 ('public','game_invites','invited_by','games'),('public','game_invites','status','games'),('public','game_invites','expires_at','games'),
 ('public','game_challenge_requests','payload','games'),('public','workflow_notification_events','recipient_id','workflow'),
 ('public','web_push_subscriptions','user_id','web_push'),('public','web_push_outbox','claim_token','web_push'),
 ('public','web_push_outbox','status','web_push'),('public','web_push_outbox','locked_until','web_push'),
 ('public','web_push_outbox','attempts','web_push')
),
required_functions(signature,group_name) as (values
 ('eba_private.employee_project_actor(uuid)','projects'),('public.employee_project_people()','projects'),
 ('public.employee_project_task_save(uuid,uuid,integer,text,date,uuid)','projects'),('public.employee_project_list()','projects'),
 ('public.employee_overview_open_tasks()','projects'),('eba_private.department_task_recipient_access(uuid,uuid)','department_plans'),
 ('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)','web_push'),('public.web_push_claim_outbox(integer)','web_push'),
 ('public.web_push_finish_outbox(bigint,uuid,text,text)','web_push'),
 ('public.games_lobby_command(uuid,uuid,uuid,text,jsonb)','games'),
 ('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer)','games'),
 ('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer,jsonb)','games'),
 ('public.games_challenge_create(uuid,uuid,text,uuid)','games'),('public.games_challenge_create_group(uuid,uuid,text,uuid[])','games'),
 ('public.games_challenge_respond(uuid,uuid,uuid,text)','games'),('public.games_my_challenges(uuid)','games'),
 ('eba_private.workflow_event_recipient_current(bigint,uuid)','workflow'),
 ('public.hod_department_approval_summary()','hod_overview'),
 ('public.period_recognition_hod_employee_month_candidates()','voting'),
 ('public.period_recognition_employee_month_vote_totals(date)','voting')
),
required_named_objects(object_type,relation_name,object_name,group_name) as (values
 ('constraint','public.hub_notifications','hub_notifications_check','notifications'),
 ('constraint','public.hub_notifications','hub_game_notification_mention_check','games'),
 ('constraint','public.hub_notifications','hub_game_room_notification_fk','games'),
 ('constraint','public.hub_notifications','hub_game_invitation_recipient_fk','games'),
 ('constraint','public.employee_project_tasks','employee_project_tasks_assigned_by_role_valid','projects'),
 ('index','public.hub_notifications','hub_game_invitation_once','games'),
 ('index','public.hub_notifications','hub_workflow_notification_once','workflow'),
 ('index','public.hub_notifications','hub_task_completion_notification_once','projects'),
 ('index','public.hub_notifications','hub_department_task_completion_notification_once','department_plans'),
 ('index','public.hub_notifications','hub_task_deadline_reminder_once','reminders')
),
required_policies(table_name,policy_name,group_name) as (values
 ('calendar_occurrences','Active executives read all meetings','calendar'),
 ('calendar_occurrences','Active HODs read company meetings','calendar'),
 ('calendar_occurrences','Active Employees read explicit invitations','calendar'),
 ('calendar_occurrences','Only organizer and explicitly invited people read occurrences','calendar'),
 ('game_invites','Host and recipient read own game invitations','games'),
 ('game_rooms','Hub can discover open or invited rooms','games'),
 ('hub_notifications','Game alerts require current invitation','games'),
 ('hub_notifications','Read current workflow event alerts','workflow'),
 ('hub_notifications','Update current workflow event alerts','workflow'),
 ('approval_requests','Assigned HODs read explicitly routed approval requests','approvals'),
 ('workflow_notification_events','Read own current workflow event details','workflow')
),
relation_json as (
 select jsonb_agg(jsonb_build_object('group',r.group_name,'name',r.name,'present',to_regclass(r.name) is not null) order by r.group_name,r.name) data from required_relations r
),
column_json as (
 select jsonb_agg(jsonb_build_object('group',c.group_name,'table',c.table_schema||'.'||c.table_name,'column',c.column_name,
   'present',i.column_name is not null,'nullable',i.is_nullable,'default',i.column_default) order by c.group_name,c.table_name,c.column_name) data
 from required_columns c left join information_schema.columns i on i.table_schema=c.table_schema and i.table_name=c.table_name and i.column_name=c.column_name
),
function_json as (
 select jsonb_agg(jsonb_build_object('group',f.group_name,'signature',f.signature,'present',to_regprocedure(f.signature) is not null,
   'definition',case when to_regprocedure(f.signature) is null then null else pg_get_functiondef(to_regprocedure(f.signature)) end) order by f.group_name,f.signature) data
 from required_functions f
),
named_object_json as (
 select jsonb_agg(jsonb_build_object('group',x.group_name,'type',x.object_type,'relation',x.relation_name,'name',x.object_name,
   'present',case when x.object_type='constraint' then exists(select 1 from pg_constraint c where c.conrelid=to_regclass(x.relation_name) and c.conname=x.object_name)
     else to_regclass('public.'||x.object_name) is not null end) order by x.group_name,x.object_type,x.object_name) data
 from required_named_objects x
),
expected_policy_json as (
 select jsonb_agg(jsonb_build_object('group',x.group_name,'table','public.'||x.table_name,'name',x.policy_name,
   'present',exists(select 1 from pg_policies p where p.schemaname='public' and p.tablename=x.table_name and p.policyname=x.policy_name),
   'policy', (select to_jsonb(p) from pg_policies p where p.schemaname='public' and p.tablename=x.table_name and p.policyname=x.policy_name)) order by x.group_name,x.table_name,x.policy_name) data
 from required_policies x
),
constraint_json as (
 select coalesce(jsonb_agg(jsonb_build_object('table',c.conrelid::regclass::text,'name',c.conname,'type',c.contype,'definition',pg_get_constraintdef(c.oid)) order by c.conrelid::regclass::text,c.conname),'[]'::jsonb) data
 from pg_constraint c where c.conrelid in (to_regclass('public.hub_notifications'),to_regclass('public.game_rooms'),to_regclass('public.game_invites'),to_regclass('public.employee_project_tasks'),to_regclass('public.workflow_notification_events'))
),
policy_json as (
 select coalesce(jsonb_agg(jsonb_build_object('table',p.schemaname||'.'||p.tablename,'name',p.policyname,'permissive',p.permissive,'roles',p.roles,'command',p.cmd,'using',p.qual,'check',p.with_check) order by p.tablename,p.policyname),'[]'::jsonb) data
 from pg_policies p where p.schemaname='public' and p.tablename in ('hub_notifications','game_rooms','game_players','game_invites','approval_requests','calendar_occurrences','workflow_notification_events','web_push_subscriptions','web_push_outbox')
),
trigger_json as (
 select coalesce(jsonb_agg(jsonb_build_object('table',n.nspname||'.'||c.relname,'name',t.tgname,'definition',pg_get_triggerdef(t.oid)) order by c.relname,t.tgname),'[]'::jsonb) data
 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
 where not t.tgisinternal and n.nspname='public' and c.relname in ('hub_notifications','game_invites','employee_project_tasks','department_plan_items','department_plans','calendar_occurrences')
),
grant_json as (
 select coalesce(jsonb_agg(jsonb_build_object('signature',f.signature,'role',r.rolname,'execute',has_function_privilege(r.rolname,to_regprocedure(f.signature),'EXECUTE')) order by f.signature,r.rolname),'[]'::jsonb) data
 from required_functions f cross join pg_roles r where r.rolname in ('authenticated','service_role') and to_regprocedure(f.signature) is not null
)
select jsonb_pretty(jsonb_build_object(
 'migration_installation_status',jsonb_build_object(
   'confirmed_applied_by_user','20261216000200_calendar_employee_hod_meetings.sql, 20261217000700_employee_games_access.sql, 20261217001400_game_colleague_challenges.sql, 20261217001800_web_push_outbox.sql, 20261218000100_employee_department_plans.sql, 20261218000500_game_group_challenges.sql',
   'confirmed_games_checks','All seven Games installation checks passed, per the supplied rollout confirmation.',
   'unknown_installation_status','All other migrations in the 20261216000100-20261218000900 rollout set; this preflight inventories objects but cannot infer migration history from implementation reports',
   'calendar_note','Employee Calendar is reported empty; existing company meetings have not been confirmed to contain explicit attendees.'),
 'database_objects',relation_json.data,'required_columns_and_defaults',column_json.data,
 'installed_function_signatures_and_definitions',function_json.data,'constraints',constraint_json.data,
 'required_named_constraints_and_indexes',named_object_json.data,
 'required_policy_presence_and_definitions',expected_policy_json.data,
 'relevant_rls_policies',policy_json.data,'relevant_triggers',trigger_json.data,'function_grants',grant_json.data,
 'partial_install_guidance','Missing optional/pending objects are reported as absent. Compare signatures and definitions as well as presence; do not mark a migration ready from object presence alone.',
 'expected_games_mention_default','If public.hub_notifications.is_mention exists, expected default is false; game invitation payloads allow absent/null/false and reject true.',
 'projects_recipient_scope','CEO/Admin: active verified Employees, HODs and Admins; HOD: active verified Employees plus HOD peers with a shared assigned department; every role may self-assign; Employees cannot assign others.')) as eba_hub_rollout_preflight;
rollback;
