-- Read-only post-migration verification.
select policyname,tablename,cmd,roles from pg_policies
 where (schemaname='public' and tablename='approval_requests')
    or (schemaname='storage' and tablename='objects' and policyname ilike '%approval%')
 order by tablename,policyname;
select request_type,status,count(*) as total,
       count(*) filter(where status='changes_requested' and nullif(trim(decision_note),'') is not null) as with_feedback
from public.approval_requests group by request_type,status order by request_type,status;
select count(*) as missing_leave_files
from public.approval_requests r
where r.request_type='leave' and not exists (
  select 1 from unnest(r.attachment_names) f(name)
  join storage.objects o on o.bucket_id='approval-request-files'
    and o.name=r.id::text||'/'||f.name
);
select to_regprocedure('public.decide_approval(uuid,text,text)') as existing_decision_rpc;
