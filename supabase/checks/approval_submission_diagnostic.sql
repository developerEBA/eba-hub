-- Read-only, redacted approval-submission diagnostic.
-- Optionally set eba.approval_request_id for one known request. Only capability
-- flags and attachment counts are returned; request content, names and paths are not.
begin transaction read only;
with input as (
  select case
    when coalesce(current_setting('eba.approval_request_id',true),'') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then current_setting('eba.approval_request_id',true)::uuid
    else null::uuid
  end as request_id
)
select jsonb_build_object(
  'request_id_present',(select request_id is not null from input),
  'rls',(select jsonb_build_object(
    'approval_requests_enabled',coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.approval_requests')),false),
    'storage_objects_enabled',coalesce((select relrowsecurity from pg_class where oid=to_regclass('storage.objects')),false)
  ) as rls),
  'routing_constraints',(select jsonb_build_object(
    'requester_id_column',exists(select 1 from information_schema.columns where table_schema='public' and table_name='approval_requests' and column_name='requester_id'),
    'assigned_reviewer_id_column',exists(select 1 from information_schema.columns where table_schema='public' and table_name='approval_requests' and column_name='assigned_reviewer_id'),
    'employee_own_request_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='approval_requests' and policyname ilike '%requester%' and qual ilike '%requester_id%'),
    'hod_reviewer_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='approval_requests' and policyname ilike '%hod%' and qual ilike '%assigned_reviewer_id%')
  ) as routing_constraints),
  'approval_triggers',(select coalesce(jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled<>'D') order by t.tgname),'[]'::jsonb) as approval_triggers
    from pg_trigger t where t.tgrelid=to_regclass('public.approval_requests') and not t.tgisinternal),
  'attachment_storage_policies',(select coalesce(jsonb_agg(jsonb_build_object(
      'name',policyname,'command',cmd,'roles',roles,
      'bucket_scoped',coalesce(qual,'')||coalesce(with_check,'') ilike '%approval-request-files%'
    ) order by policyname),'[]'::jsonb) as attachment_storage_policies
    from pg_policies where schemaname='storage' and tablename='objects'
      and (coalesce(qual,'')||coalesce(with_check,'')) ilike '%approval-request-files%'),
  'attachment_count',(select case when i.request_id is null then null else coalesce(cardinality(r.attachment_names),0) end
    from input i left join public.approval_requests r on r.id=i.request_id),
  'uploaded_object_count',(select case when i.request_id is null then null else count(o.id) end
    from input i left join storage.objects o on o.bucket_id='approval-request-files'
      and split_part(o.name,'/',1)=i.request_id::text group by i.request_id)
) as diagnostic;
rollback;
