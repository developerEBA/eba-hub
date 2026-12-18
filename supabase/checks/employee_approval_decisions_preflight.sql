-- Read-only preflight for 20261217000500_employee_approval_decision_notifications.sql
select to_regclass('public.approval_requests') as approval_requests,
       to_regclass('public.hub_notifications') as hub_notifications,
       to_regprocedure('eba_private.employee_request_member(uuid,text)') as employee_request_member,
       to_regprocedure('eba_private.notify_request_decision()') as existing_decision_trigger_function;
select table_name,column_name,data_type,is_nullable
from information_schema.columns
where table_schema='public' and table_name in ('approval_requests','hub_notifications')
  and column_name in ('id','requester_id','department','status','recipient_id','approval_id','read_at')
order by table_name,ordinal_position;
select conname,pg_get_constraintdef(oid) as definition
from pg_constraint where conrelid='public.hub_notifications'::regclass and contype='u';
select policyname,cmd,permissive,qual,with_check
from pg_policies where schemaname='public' and tablename='hub_notifications'
order by policyname;
select tgname,pg_get_triggerdef(oid) as definition
from pg_trigger where tgrelid='public.approval_requests'::regclass and not tgisinternal
order by tgname;
