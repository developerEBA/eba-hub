-- Read-only post-install verification for the consolidated 01000 rollout.
-- Run in the SQL editor. Every status boolean should be true. This emits one
-- JSON row and never mutates hosted data.
begin transaction read only;
select jsonb_build_object(
  'personal_calendar',jsonb_build_object(
    'table',to_regclass('public.personal_calendar_entries') is not null,
    'owner_helper',to_regprocedure('eba_private.personal_calendar_owner_member(uuid)') is not null,
    'rls_enabled',coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.personal_calendar_entries')),false),
    'owner_policy',coalesce((select count(*)=1 from pg_policies where schemaname='public' and tablename='personal_calendar_entries'
      and cmd='ALL' and qual ilike '%owner_id%' and with_check ilike '%owner_id%'),false)),
  'web_push_task_routes',jsonb_build_object(
    'inbox_rpc',to_regprocedure('public.notification_task_completion_targets(bigint[])') is not null,
    'inbox_exact_plan_path',coalesce(position('period=%s&date=%s&plan=%s#task-%s' in pg_get_functiondef(to_regprocedure('public.notification_task_completion_targets(bigint[])')))>0,false),
    'push_task_label',coalesce(position('Task completed' in pg_get_functiondef(to_regprocedure('public.web_push_claim_outbox(integer)')))>0,false),
    'push_standalone_route',coalesce(position('tab=%s#task-%s' in pg_get_functiondef(to_regprocedure('public.web_push_claim_outbox(integer)')))>0,false),
    'push_department_route',coalesce(position('period=%s&date=%s&plan=%s#task-%s' in pg_get_functiondef(to_regprocedure('public.web_push_claim_outbox(integer)')))>0,false),
    'approval_destination',coalesce(position('/dashboard/requests?request=' in pg_get_functiondef(to_regprocedure('public.web_push_claim_outbox(integer)')))>0,false)),
  'announcement_tracking',jsonb_build_object(
    'table',to_regclass('public.announcement_recipient_tracking') is not null,
    'rls',coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.announcement_recipient_tracking')),false),
    'own_record_active_guard',coalesce((select qual ilike '%connect_is_active%' from pg_policies where schemaname='public'
      and tablename='announcement_recipient_tracking' and policyname='Recipients and management read announcement tracking'),false),
    'view_and_ack_are_independent',coalesce(position('first_viewed_at' in pg_get_functiondef(to_regprocedure('public.announcement_record_view(uuid,integer)')))>0,false)
      and coalesce(position('first_viewed_at' in pg_get_functiondef(to_regprocedure('public.announcement_acknowledge(uuid,integer)')))=0,false),
    'snapshot_matches_department_audience',coalesce(position('coalesce(d.departments' in pg_get_functiondef(to_regprocedure('eba_private.announcement_snapshot_recipients()')))>0,false)
      and coalesce(position('or m.role in (''ceo'',''admin'')' in pg_get_functiondef(to_regprocedure('eba_private.announcement_snapshot_recipients()')))=0,false),
    'history_incomplete_state',coalesce(position('history_incomplete' in pg_get_functiondef(to_regprocedure('public.announcement_tracking_page(uuid,integer,integer,text,text)')))>0,false),
    'snapshot_trigger',exists(select 1 from pg_trigger t where t.tgname='announcement_snapshot_recipients' and t.tgenabled<>'D' and not t.tgisinternal)),
  'client_reference_permissions',jsonb_build_object(
    'directory_table_grants_scoped',has_table_privilege('authenticated','public.client_directory','SELECT')
      and not has_table_privilege('anon','public.client_directory','SELECT')
      and has_column_privilege('authenticated','public.client_directory','brand_instructions','UPDATE')
      and not has_table_privilege('authenticated','public.client_directory','DELETE')
      and not has_table_privilege('authenticated','public.client_reference_grants','UPDATE'),
    'grants_table_rls',coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.client_reference_grants')),false),
    'assets_table_rls',coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.client_reference_assets')),false),
    'audit_table_rls',coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.client_reference_audit')),false),
    'asset_path_constraint',exists(select 1 from pg_constraint where conrelid=to_regclass('public.client_reference_assets')
      and conname='client_reference_asset_path_matches_ids'),
    'asset_validation_trigger',exists(select 1 from pg_trigger where tgname='client_reference_validate_asset' and tgenabled<>'D' and not tgisinternal),
    'grant_actor_validation_trigger',exists(select 1 from pg_trigger where tgname='client_reference_validate_grant' and tgenabled<>'D' and not tgisinternal),
    'audit_triggers', (select count(*)=3 from pg_trigger where tgname in('audit_client_reference_change','audit_client_reference_grant_change','audit_client_reference_asset_change') and tgenabled<>'D' and not tgisinternal),
    'audit_supports_service_actor',exists(select 1 from information_schema.columns where table_schema='public' and table_name='client_reference_audit'
      and column_name='actor_kind' and is_nullable='NO') and exists(select 1 from information_schema.columns where table_schema='public'
      and table_name='client_reference_audit' and column_name='actor_id' and is_nullable='YES'),
    'constraint_validators_executable',has_function_privilege('authenticated','eba_private.client_contacts_valid(jsonb)','EXECUTE')
      and has_function_privilege('authenticated','eba_private.client_socials_valid(jsonb)','EXECUTE')
      and has_function_privilege('authenticated','eba_private.client_links_valid(jsonb)','EXECUTE'),
    'granted_by_validator_not_client_executable',not has_function_privilege('authenticated','eba_private.client_reference_validate_grant()','EXECUTE'),
    'asset_trigger_not_client_executable',not has_function_privilege('authenticated','eba_private.client_reference_validate_asset()','EXECUTE'),
    'authenticated_metadata_grants',has_table_privilege('authenticated','public.client_reference_assets','SELECT')
      and has_table_privilege('authenticated','public.client_reference_assets','INSERT')
      and has_table_privilege('authenticated','public.client_reference_assets','DELETE')
      and not has_table_privilege('authenticated','public.client_reference_assets','UPDATE'),
    'asset_storage_bucket_private',exists(select 1 from storage.buckets where id='client-reference-assets' and public=false),
    'legacy_portal_bucket_private',exists(select 1 from storage.buckets where id='client-shared-files' and public=false),
    'storage_metadata_select_insert_delete', (select count(*)=3 from pg_policies where schemaname='storage' and tablename='objects'
      and policyname in('Authorized client editors upload reference assets','Authorized client staff read reference assets','Authorized client editors delete reference assets')),
    'asset_storage_policies_bind_exact_uuid_paths',coalesce((select count(*)=3 and bool_and(position('[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}' in (coalesce(qual,'')||coalesce(with_check,'')))>0)
      from pg_policies where schemaname='storage' and tablename='objects' and policyname in('Authorized client editors upload reference assets','Authorized client staff read reference assets','Authorized client editors delete reference assets')),false)),
  'external_portal_locked',jsonb_build_object(
    'access_helper_false',coalesce(position('select false' in pg_get_functiondef(to_regprocedure('eba_private.client_portal_has_access(uuid)')))>0,false),
    'invite_accept_not_executable',not has_function_privilege('authenticated','public.accept_client_portal_invite(text)','EXECUTE')
      and not has_function_privilege('authenticated','eba_private.accept_client_portal_invite(text)','EXECUTE'),
    'current_portal_rpc_not_executable',not has_function_privilege('authenticated','public.current_client_portal_id()','EXECUTE'),
    'management_revoke_only',has_function_privilege('authenticated','public.manage_client_portal(uuid,text,jsonb)','EXECUTE')
      and coalesce(position('p_action is null' in pg_get_functiondef(to_regprocedure('public.manage_client_portal(uuid,text,jsonb)')))>0,false)
      and coalesce(position('invite_revoked' in pg_get_functiondef(to_regprocedure('public.manage_client_portal(uuid,text,jsonb)')))>0,false),
    'portal_tables_management_only',(select count(*)=8 and bool_and(roles=array['authenticated']::name[]
        and (coalesce(qual,'')||coalesce(with_check,'')) ~* '(client_reference_manage|client_directory_can_write)'
        and (coalesce(qual,'')||coalesce(with_check,'')) not ilike '%client_portal_has_access%') from pg_policies where schemaname='public'
      and tablename in('client_portal_invites','client_portal_access','client_portal_shares','client_portal_audit','client_conversation_messages','client_message_reads')
      ),
    'legacy_bucket_management_only',(select count(*)=2 and bool_and(roles=array['authenticated']::name[]
        and (coalesce(qual,'')||coalesce(with_check,'')) ~* 'client_directory_can_write'
        and (coalesce(qual,'')||coalesce(with_check,'')) ilike '%client-shared-files%')
      from pg_policies where schemaname='storage' and tablename='objects'
        and policyname in('Management reads retained legacy client files','Admins delete unshared legacy client files')),
    'legacy_delete_helper_admin_only_and_path_private',to_regprocedure('eba_private.client_portal_path_has_history(text)') is not null
      and has_function_privilege('authenticated','eba_private.client_portal_path_has_history(text)','EXECUTE')
      and not has_function_privilege('anon','eba_private.client_portal_path_has_history(text)','EXECUTE')
      and not has_function_privilege('service_role','eba_private.client_portal_path_has_history(text)','EXECUTE')
      and coalesce(position('client_reference_manage()' in pg_get_functiondef(to_regprocedure('eba_private.client_portal_path_has_history(text)')))>0,false)
      and coalesce(position('exists(select 1 from public.client_portal_shares s where s.object_path=p_object_path)' in pg_get_functiondef(to_regprocedure('eba_private.client_portal_path_has_history(text)')))>0,false)
      and not has_column_privilege('authenticated','public.client_portal_shares','object_path','SELECT'),
    'legacy_delete_policy_uses_helper',coalesce((select count(*)=1 and bool_and(position('client_portal_path_has_history' in qual)>0)
      from pg_policies where schemaname='storage' and tablename='objects'
        and policyname='Admins delete unshared legacy client files' and cmd='DELETE'),false),
    'other_storage_delete_policy_preserved',exists(select 1 from pg_policies p
      cross join lateral (select regexp_replace(regexp_replace(lower(coalesce(p.qual,'')),'::(text|uuid)','','g'),'[[:space:]]','','g') as normalized_qual) q
      cross join lateral (select regexp_replace(lower(coalesce(p.qual,'')),'[[:space:]]+',' ','g') as spaced_qual) s
      where p.schemaname='storage' and p.tablename='objects'
        and p.policyname='Authorized uploaders delete only unlinked voice files' and p.cmd='DELETE'
        and p.roles=array['authenticated']::name[]
        and q.normalized_qual ~ 'bucket_id=''connect-voice'''
        and q.normalized_qual ~ 'connect_can_write\('
        and q.normalized_qual ~ 'split_part\(((storage[.]objects[.]|objects[.])?name),''/'',2\)'
        and q.normalized_qual ~ 'auth[.]uid\(\)'
        and s.spaced_qual ~ 'not exists|not [(][[:space:]]*exists'
        and s.spaced_qual ~ 'connect_messages'
        and s.spaced_qual ~ 'audio_path'),
    'no_external_client_file_policy',not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
      and ((coalesce(qual,'')||coalesce(with_check,'')) ilike '%client_portal_has_access%'
        or ((coalesce(qual,'')||coalesce(with_check,'')) ilike '%client-shared-files%'
          and not ((coalesce(qual,'')||coalesce(with_check,'')) ~* 'client_directory_can_write')))),
    'client_portal_table_grants_scoped',not has_table_privilege('anon','public.client_portal_invites','SELECT')
      and not has_table_privilege('authenticated','public.client_portal_invites','INSERT')
      and not has_column_privilege('authenticated','public.client_portal_invites','token_hash','SELECT')
      and has_column_privilege('authenticated','public.client_portal_invites','email','SELECT')
      and has_column_privilege('authenticated','public.client_portal_access','user_id','SELECT')
      and has_column_privilege('authenticated','public.client_portal_shares','title','SELECT')
      and has_column_privilege('authenticated','public.client_portal_audit','action','SELECT')
      and not has_table_privilege('anon','public.client_conversation_messages','SELECT')
      and has_column_privilege('authenticated','public.client_conversation_messages','request_id','INSERT')
      and has_column_privilege('authenticated','public.client_message_reads','message_id','INSERT'),
    'legacy_bucket_private',exists(select 1 from storage.buckets where id='client-shared-files' and public=false),
    'history_retained',(select count(*) from public.client_portal_invites)+(select count(*) from public.client_portal_access)
      +(select count(*) from public.client_portal_shares)+(select count(*) from public.client_conversation_messages)),
  'portal_grants',jsonb_build_object(
    'invite_columns_only',has_column_privilege('authenticated','public.client_portal_invites','id','SELECT')
      and not has_column_privilege('authenticated','public.client_portal_invites','token_hash','SELECT')
      and not has_table_privilege('authenticated','public.client_portal_invites','INSERT'),
    'conversation_write_scoped',has_column_privilege('authenticated','public.client_conversation_messages','request_id','INSERT')
      and not has_table_privilege('authenticated','public.client_conversation_messages','UPDATE')
      and not has_table_privilege('anon','public.client_conversation_messages','SELECT'),
    'message_receipts_write_scoped',has_column_privilege('authenticated','public.client_message_reads','message_id','INSERT')
      and not has_table_privilege('authenticated','public.client_message_reads','DELETE')),
  'staff_deactivation',jsonb_build_object(
    'deactivate_rpc',to_regprocedure('public.staff_access_deactivate(uuid,jsonb)') is not null,
    'reactivate_rpc',to_regprocedure('public.staff_access_reactivate(uuid,jsonb)') is not null,
    'impact_rpc',to_regprocedure('public.staff_access_deactivation_impact(uuid,uuid)') is not null,
    'deactivation_columns',(select count(*)=4 from information_schema.columns where table_schema='public' and table_name='staff_memberships'
      and column_name in('deactivated_at','deactivated_by','deactivation_reason','deactivation_prior_ban')),
    'service_role_only_rpcs',not has_function_privilege('authenticated','public.staff_access_deactivate(uuid,jsonb)','EXECUTE')
      and has_function_privilege('service_role','public.staff_access_deactivate(uuid,jsonb)','EXECUTE'),
    'queue_and_session_guards',coalesce(position('status=''inactive'',access_version=access_version+1' in pg_get_functiondef(to_regprocedure('public.staff_access_deactivate(uuid,jsonb)')))>0,false)
      and coalesce(position('status=''skipped''' in pg_get_functiondef(to_regprocedure('public.staff_access_deactivate(uuid,jsonb)')))>0,false),
    'active_connect_guard',coalesce((regexp_replace(lower(pg_get_functiondef(to_regprocedure('eba_private.connect_is_active(uuid)'))),
      '[[:space:]]','','g') like '%m.status=''active''%'),false),
    'refresh_token_revocation_note','Auth admin signOut requires the target user JWT; membership/RLS denies access while inactive; existing access JWTs remain valid until expiry; already issued signed URLs work until their expiry'),
  'permission_inventory_after',(select coalesce(jsonb_agg(jsonb_build_object('table',tablename,'name',policyname,'command',cmd,'roles',roles,'using',qual,'check',with_check) order by tablename,policyname),'[]'::jsonb)
    from pg_policies where schemaname='public' and tablename in('client_directory','client_reference_grants','client_reference_assets','client_reference_audit',
      'client_portal_invites','client_portal_access','client_portal_shares','client_portal_audit','client_conversation_messages','client_message_reads'))
) as verification;
rollback;
