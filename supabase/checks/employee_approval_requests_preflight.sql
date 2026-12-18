-- Read-only preflight. No rows or schema are changed.
select to_regclass('public.approval_requests') as approval_requests,
       to_regclass('public.staff_memberships') as staff_memberships,
       to_regclass('public.staff_department_assignments') as department_assignments,
       to_regclass('storage.objects') as storage_objects;
select column_name,data_type,is_nullable from information_schema.columns
 where table_schema='public' and table_name='approval_requests' order by ordinal_position;
select request_type,status,count(*) as requests,
       count(*) filter(where requester_id is not null) as linked_to_account,
       count(*) filter(where request_type='leave' and cardinality(attachment_names)>0) as leave_with_document
from public.approval_requests group by request_type,status order by request_type,status;
select m.role,m.status,a.department,count(*) as active_accounts
from public.staff_memberships m join auth.users u on u.id=m.user_id
join public.staff_department_assignments a on a.user_id=m.user_id
where m.role='staff' and m.status='active' and u.email_confirmed_at is not null
  and u.deleted_at is null and (u.banned_until is null or u.banned_until<=clock_timestamp())
group by m.role,m.status,a.department order by a.department;
select policyname,tablename,cmd from pg_policies
 where schemaname='public' and tablename='approval_requests'
 order by policyname;
