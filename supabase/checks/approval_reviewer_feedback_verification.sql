-- Read-only post-application schema/grant check. No staff data is modified.
begin read only;
select
  (select relrowsecurity from pg_class where oid='public.approval_review_feedback'::regclass) as feedback_rls,
  has_table_privilege('authenticated','public.approval_review_feedback','SELECT') as authenticated_read,
  not has_table_privilege('authenticated','public.approval_review_feedback','INSERT')
    and not has_table_privilege('authenticated','public.approval_review_feedback','UPDATE')
    and not has_table_privilege('authenticated','public.approval_review_feedback','DELETE') as no_client_metadata_writes,
  not has_table_privilege('anon','public.approval_review_feedback','SELECT') as anonymous_no_read,
  has_function_privilege('authenticated','public.decide_approval_with_feedback(uuid,text,text,uuid,text,jsonb)','EXECUTE') as authenticated_feedback_rpc,
  not has_function_privilege('anon','public.decide_approval_with_feedback(uuid,text,text,uuid,text,jsonb)','EXECUTE') as anonymous_no_rpc,
  not (select prosecdef from pg_proc where oid='public.decide_approval_with_feedback(uuid,text,text,uuid,text,jsonb)'::regprocedure) as public_invoker,
  exists(select 1 from storage.buckets where id='approval-request-files' and not public
    and file_size_limit=10485760 and cardinality(allowed_mime_types)=7) as original_bucket_unchanged,
  exists(select 1 from storage.buckets where id='approval-review-feedback' and not public
    and file_size_limit=3500000 and cardinality(allowed_mime_types)=14) as feedback_bucket_private_and_bounded;
select policyname,cmd,roles,qual,with_check from pg_policies where
(schemaname='public' and tablename='approval_review_feedback') or
(schemaname='storage' and tablename='objects' and policyname='Read only committed visible approval feedback');
-- Counts only. A network-ambiguous upload may be intentionally retained
-- until its outcome is resolved; report unreferenced files older than a day
-- for authorized cleanup through Storage API (never DELETE storage metadata).
select count(*) as unlinked_feedback_objects_older_than_24h from storage.objects o
where o.bucket_id='approval-review-feedback' and o.created_at<statement_timestamp()-interval '24 hours'
  and not exists(select 1 from public.approval_review_feedback f cross join lateral jsonb_array_elements(f.files) a where a->>'path'=o.name);
rollback;
