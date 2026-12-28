-- Read-only: pre-migration checks; no employee records or files read.
begin read only;
select
  to_regprocedure('eba_private.decide_approval(uuid,text,text)') is not null as existing_decision,
  to_regprocedure('eba_private.can_review_approvals()') is not null as executive_guard,
  to_regprocedure('eba_private.hod_can_review_approval(uuid,uuid)') is not null as assigned_hod_guard,
  (select relrowsecurity from pg_class where oid='public.approval_requests'::regclass) as approval_rls,
  (select relrowsecurity from pg_class where oid='storage.objects'::regclass) as storage_rls,
  exists(select 1 from storage.buckets where id='approval-request-files' and not public
    and file_size_limit=10485760 and cardinality(allowed_mime_types)=7) as original_bucket_restricted,
  not exists(select 1 from storage.buckets where id='approval-review-feedback') as new_bucket_available,
  to_regclass('public.approval_review_feedback') is null as new_table_available;
-- Inspect existing Storage policy predicates; every current policy is scoped
-- to a specified bucket other than the new one.
select policyname,cmd,roles,qual,with_check from pg_policies where schemaname='storage' and tablename='objects' order by policyname;
-- Exact original RPC contract and permission guard can be compared to the
-- reviewed definition; migration deliberately does not replace it.
select pg_get_functiondef('eba_private.decide_approval(uuid,text,text)'::regprocedure) as decision_function;
rollback;
