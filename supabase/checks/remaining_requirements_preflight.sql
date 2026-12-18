-- Read-only preflight for the single consolidated 20261218001000 migration.
-- It includes the former 011/012 destination fixes, 013 tracking/reference
-- changes, the portal lockout, and 014 staff lifecycle changes. Run in the
-- target SQL editor before applying. Each boolean must be true unless marked
-- as an inventory. The confirmed 007-009 baseline is checked, never changed.
begin transaction read only;
select jsonb_build_object(
  'confirmed_installed_baseline',jsonb_build_object(
    'web_push',to_regprocedure('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)') is not null
      and to_regprocedure('public.web_push_claim_outbox(integer)') is not null
      and to_regprocedure('public.web_push_finish_outbox(bigint,uuid,text,text)') is not null,
    'projects_and_tasks',to_regclass('public.employee_project_tasks') is not null
      and to_regclass('public.department_plan_items') is not null
      and to_regprocedure('public.employee_project_list()') is not null
      and to_regprocedure('eba_private.employee_task_completion_access(uuid)') is not null,
    'games',to_regprocedure('public.games_challenge_create(uuid,uuid,text,uuid)') is not null
      and to_regprocedure('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer)') is not null
      and to_regprocedure('public.games_commit(uuid,uuid,uuid,integer,jsonb,text,integer,jsonb)') is not null,
    'announcements_and_clients',to_regclass('public.announcements') is not null
      and to_regclass('public.announcement_revisions') is not null
      and to_regclass('public.announcement_acknowledgements') is not null
      and to_regprocedure('eba_private.announcement_recipient_access(uuid,integer)') is not null
      and to_regclass('public.client_directory') is not null
      and to_regclass('public.client_portal_invites') is not null
      and to_regclass('public.client_portal_access') is not null
      and to_regclass('public.client_portal_shares') is not null
      and to_regclass('public.client_portal_audit') is not null
      and to_regclass('public.client_conversation_messages') is not null
      and to_regclass('public.client_message_reads') is not null,
    'staff_lifecycle',to_regclass('public.staff_memberships') is not null
      and to_regclass('public.staff_access_audit') is not null
      and to_regprocedure('public.staff_access_control(text,uuid,jsonb)') is not null
      and to_regclass('public.web_push_subscriptions') is not null
      and to_regclass('public.web_push_outbox') is not null),
  'required_columns',jsonb_build_object(
    'auth_users', (select count(*)=5 from information_schema.columns where table_schema='auth' and table_name='users'
      and column_name in('id','email','email_confirmed_at','deleted_at','banned_until')),
    'membership_and_profiles',(select count(*)=4 from information_schema.columns where table_schema='public' and table_name='staff_memberships'
      and column_name in('user_id','role','status','access_version'))
      and (select count(*)=2 from information_schema.columns where table_schema='public' and table_name='staff_department_assignments'
      and column_name in('user_id','department'))
      and (select count(*)=2 from information_schema.columns where table_schema='public' and table_name='staff_access_profiles'
      and column_name in('user_id','name'))
      and (select count(*)=2 from information_schema.columns where table_schema='public' and table_name='connect_profiles'
      and column_name in('user_id','display_name')),
    'announcement_source',(select count(*)=4 from information_schema.columns where table_schema='public' and table_name='announcements'
      and column_name in('id','author_id','status','current_revision'))
      and (select count(*)=11 from information_schema.columns where table_schema='public' and table_name='announcement_revisions'
      and column_name in('announcement_id','revision','title','body','audience_type','departments','published_at','published_by','superseded_at','archived_at','expires_at'))
      and (select count(*)=4 from information_schema.columns where table_schema='public' and table_name='announcement_acknowledgements'
      and column_name in('announcement_id','revision','user_id','acknowledged_at'))
      and (select count(*)=5 from information_schema.columns where table_schema='public' and table_name='announcement_audit'
      and column_name in('announcement_id','revision','actor_id','action','created_at')),
    'client_directory', (select count(*)=7 from information_schema.columns where table_schema='public' and table_name='client_directory'
      and column_name in('id','name','primary_contact','email','phone','notes','deleted_at')),
    'client_portal', (select count(*)=8 from information_schema.columns where table_schema='public' and table_name='client_portal_invites'
      and column_name in('id','client_id','email','token_hash','created_at','expires_at','used_at','revoked_at'))
      and (select count(*)=4 from information_schema.columns where table_schema='public' and table_name='client_portal_access'
      and column_name in('user_id','client_id','email','revoked_at'))
      and (select count(*)=8 from information_schema.columns where table_schema='public' and table_name='client_portal_shares'
      and column_name in('id','client_id','kind','object_path','filename','title','description','revoked_at')),
    'portal_message_columns', (select count(*)=4 from information_schema.columns where table_schema='public' and table_name='client_conversation_messages'
      and column_name in('id','client_id','sender_side','request_id'))
      and (select count(*)=2 from information_schema.columns where table_schema='public' and table_name='client_message_reads'
      and column_name in('user_id','message_id'))
      and (select count(*)=5 from information_schema.columns where table_schema='public' and table_name='client_portal_audit'
      and column_name in('client_id','actor_id','actor_email','action','target_id')),
    'staff_lifecycle_source',(select count(*)=4 from information_schema.columns where table_schema='public' and table_name='staff_access_audit'
      and column_name in('actor','action','target','changes'))
      and (select count(*)=3 from information_schema.columns where table_schema='public' and table_name='web_push_outbox'
      and column_name in('recipient_id','status','locked_until'))
      and (select count(*)=1 from information_schema.columns where table_schema='public' and table_name='web_push_subscriptions'
      and column_name in('user_id')),
    'storage_objects', (select count(*)=4 from information_schema.columns where table_schema='storage' and table_name='objects'
      and column_name in('bucket_id','name','owner_id','metadata')),
    'announcement_audience', (select count(*)=6 from information_schema.columns where table_schema='public' and table_name='announcement_revisions'
      and column_name in('audience_type','departments','published_at','superseded_at','archived_at','expires_at')),
    'push_notification_columns', (select count(*)=5 from information_schema.columns where table_schema='public' and table_name='hub_notifications'
      and column_name in('employee_task_completion_event_id','department_task_completion_event_id','workflow_event_id','approval_id','recipient_id'))),
  'required_function_signatures',jsonb_build_object(
    'active_membership_helpers',to_regprocedure('eba_private.connect_is_active(uuid)') is not null
      and to_regprocedure('eba_private.hub_is_active()') is not null,
    'announcement_recipient_access',to_regprocedure('eba_private.announcement_recipient_access(uuid,integer)') is not null,
    'portal_management_and_invite',to_regprocedure('eba_private.manage_client_portal(uuid,text,jsonb)') is not null
      and to_regprocedure('public.manage_client_portal(uuid,text,jsonb)') is not null
      and to_regprocedure('eba_private.accept_client_portal_invite(text)') is not null
      and to_regprocedure('public.accept_client_portal_invite(text)') is not null
      and to_regprocedure('public.current_client_portal_id()') is not null,
    'client_reference_authorization',to_regprocedure('eba_private.client_directory_can_write()') is not null
      and to_regprocedure('public.search_client_directory(text,integer)') is not null,
    'announcement_audience_helpers',to_regprocedure('eba_private.announcement_active()') is not null
      and to_regprocedure('eba_private.announcement_manage_access(uuid)') is not null,
    'staff_control',to_regprocedure('public.staff_access_control(text,uuid,jsonb)') is not null,
    'push_claim',to_regprocedure('public.web_push_claim_outbox(integer)') is not null),
  'web_push_replacement_sources',jsonb_build_object(
    'task_label',coalesce(position('An assigned task was completed' in pg_get_functiondef(to_regprocedure('public.web_push_claim_outbox(integer)')))>0,false),
    'task_route',coalesce(position('then ''/dashboard/projects''' in pg_get_functiondef(to_regprocedure('public.web_push_claim_outbox(integer)')))>0,false),
    'workflow_label',coalesce(position('You have a new shared Hub update' in pg_get_functiondef(to_regprocedure('public.web_push_claim_outbox(integer)')))>0,false),
    'approval_label',coalesce(position('An approval request needs your attention' in pg_get_functiondef(to_regprocedure('public.web_push_claim_outbox(integer)')))>0,false),
    'approval_route',coalesce(position('then ''/dashboard/approvals''' in pg_get_functiondef(to_regprocedure('public.web_push_claim_outbox(integer)')))>0,false)),
  'combined_targets_not_installed',jsonb_build_object(
    'personal_calendar',to_regclass('public.personal_calendar_entries') is null,
    'task_completion_destination_rpc',to_regprocedure('public.notification_task_completion_targets(bigint[])') is null,
    'announcement_tracking',to_regclass('public.announcement_recipient_tracking') is null,
    'client_reference_grants',to_regclass('public.client_reference_grants') is null,
    'client_reference_assets',to_regclass('public.client_reference_assets') is null,
    'client_reference_audit',to_regclass('public.client_reference_audit') is null,
    'client_reference_manage',to_regprocedure('eba_private.client_reference_manage()') is null,
    'client_reference_can_read',to_regprocedure('eba_private.client_reference_can_read(uuid)') is null,
    'client_reference_can_edit',to_regprocedure('eba_private.client_reference_can_edit(uuid)') is null,
    'client_portal_path_has_history',to_regprocedure('eba_private.client_portal_path_has_history(text)') is null,
    'staff_deactivation_columns',not exists(select 1 from information_schema.columns where table_schema='public'
      and table_name='staff_memberships' and column_name='deactivated_at'),
    'staff_deactivation_rpc',to_regprocedure('public.staff_access_deactivate(uuid,jsonb)') is null,
    'web_push_not_already_replaced',coalesce(position('Task completed' in pg_get_functiondef(to_regprocedure('public.web_push_claim_outbox(integer)'))),0)=0),
  'expected_baseline_security',jsonb_build_object(
    'portal_tables_rls_enabled',(select count(*)=6 and bool_and(c.relrowsecurity) from pg_class c
      join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'
        and c.relname in('client_portal_invites','client_portal_access','client_portal_shares','client_portal_audit','client_conversation_messages','client_message_reads')),
    'portal_acceptance_currently_granted_inventory',(select coalesce(jsonb_agg(jsonb_build_object('function',p.oid::regprocedure::text,
      'authenticated_execute',has_function_privilege('authenticated',p.oid,'EXECUTE')) order by p.oid::regprocedure::text),'[]'::jsonb)
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in('accept_client_portal_invite','current_client_portal_id')),
    'storage_bucket_public_state',(select coalesce(jsonb_object_agg(id,public),'{}'::jsonb) from storage.buckets where id in('client-shared-files','client-reference-assets'))),
  'storage_policy_safety',jsonb_build_object(
    'no_browser_policy_without_literal_bucket_scope',not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
      and (roles @> array['authenticated']::name[] or roles @> array['anon']::name[] or roles @> array['public']::name[])
      and ((cmd in('SELECT','UPDATE','DELETE','ALL') and coalesce(qual,'') !~* 'bucket_id[[:space:]]*=[[:space:]]*''[^'']+''')
        or (cmd in('INSERT','UPDATE','ALL') and coalesce(with_check,'') !~* 'bucket_id[[:space:]]*=[[:space:]]*''[^'']+'''))),
    'portal_bucket_private',exists(select 1 from storage.buckets where id='client-shared-files' and public=false)),
  'required_bucket_state',jsonb_build_object(
    'legacy_portal_bucket_exists_and_private',exists(select 1 from storage.buckets where id='client-shared-files' and public=false),
    'new_reference_bucket_absent',not exists(select 1 from storage.buckets where id='client-reference-assets')),
  'permission_inventory_before',jsonb_build_object(
    'client_directory_policies',(select coalesce(jsonb_agg(jsonb_build_object('name',policyname,'command',cmd,'roles',roles,'using',qual,'check',with_check) order by policyname),'[]'::jsonb)
      from pg_policies where schemaname='public' and tablename='client_directory'),
    'portal_table_policies',(select coalesce(jsonb_agg(jsonb_build_object('table',tablename,'name',policyname,'command',cmd,'roles',roles,'using',qual,'check',with_check) order by tablename,policyname),'[]'::jsonb)
      from pg_policies where schemaname='public' and tablename in('client_portal_invites','client_portal_access','client_portal_shares','client_portal_audit','client_conversation_messages','client_message_reads')),
    'storage_policies',(select coalesce(jsonb_agg(jsonb_build_object('name',policyname,'command',cmd,'roles',roles,'using',qual,'check',with_check) order by policyname),'[]'::jsonb)
      from pg_policies where schemaname='storage' and tablename='objects'),
    'client_table_and_column_grants',(select coalesce(jsonb_agg(jsonb_build_object('table',table_name,'column',column_name,'grantee',grantee,'privilege',privilege_type) order by table_name,column_name,grantee,privilege_type),'[]'::jsonb)
      from information_schema.column_privileges where table_schema='public'
        and table_name in('client_directory','client_portal_invites','client_portal_access','client_portal_shares','client_portal_audit','client_conversation_messages','client_message_reads')),
    'client_table_level_grants',(select coalesce(jsonb_agg(jsonb_build_object('table',table_name,'grantee',grantee,'privilege',privilege_type) order by table_name,grantee,privilege_type),'[]'::jsonb)
      from information_schema.table_privileges where table_schema='public'
        and table_name in('client_directory','client_reference_grants','client_reference_assets','client_reference_audit',
          'client_portal_invites','client_portal_access','client_portal_shares','client_portal_audit','client_conversation_messages','client_message_reads')),
    'relevant_triggers',(select coalesce(jsonb_agg(jsonb_build_object('table',c.relname,'trigger',t.tgname,'enabled',t.tgenabled,'function',t.tgfoid::regprocedure::text) order by c.relname,t.tgname),'[]'::jsonb)
      from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
      where not t.tgisinternal and ((n.nspname='public' and c.relname in('announcement_audit','approval_requests','client_directory','client_conversation_messages'))
        or (n.nspname='storage' and c.relname='objects')))),
  'required_apply_order',jsonb_build_array(
    'Preserve confirmed installed baseline 20261218000700 through 20261218000900',
    'Apply 20261218001000_private_personal_calendar_entries.sql once (it bundles former 011/012, 013 and 014)',
    'Do not apply former split migration files independently',
    'Keep approval_submission_diagnostic.sql separate and read-only')) as preflight;
rollback;
