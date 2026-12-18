-- Read-only diagnostics. This script does not change data or policy.
-- It reports all policies on approval-request-files, including ALL commands,
-- role applicability, and bucket predicates before drawing conclusions.
select 'approval_insert_column_privileges' as section,
  has_column_privilege('authenticated','public.approval_requests','id','INSERT') as id_insert,
  has_column_privilege('authenticated','public.approval_requests','requester_id','INSERT') as requester_insert,
  has_column_privilege('authenticated','public.approval_requests','assigned_reviewer_id','INSERT') as reviewer_insert,
  has_column_privilege('authenticated','public.approval_requests','status','INSERT') as status_insert,
  (select column_default from information_schema.columns where table_schema='public'
    and table_name='approval_requests' and column_name='status') as status_default;

select 'approval_request_rls_policies' as section, policyname, permissive, roles, cmd, qual, with_check
from pg_policies where schemaname='public' and tablename='approval_requests'
order by cmd,policyname;

select 'all_storage_policies' as section, policyname, permissive, roles, cmd, qual, with_check
from pg_policies where schemaname='storage' and tablename='objects'
order by cmd,policyname;

select 'storage_bucket_configuration' as section, id, public, file_size_limit, allowed_mime_types
from storage.buckets where id='approval-request-files';

select 'storage_table_privileges' as section,
  has_table_privilege('authenticated','storage.objects','INSERT') as authenticated_insert,
  has_table_privilege('authenticated','storage.objects','DELETE') as authenticated_delete,
  has_table_privilege('service_role','storage.objects','INSERT') as service_role_insert,
  has_table_privilege('service_role','storage.objects','DELETE') as service_role_delete;

select 'approval_insert_triggers' as section, trigger_name, action_timing, event_manipulation, action_statement
from information_schema.triggers where event_object_schema='public' and event_object_table='approval_requests'
order by trigger_name,event_manipulation;
