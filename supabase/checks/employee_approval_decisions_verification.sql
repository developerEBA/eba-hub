-- Read-only verification for Employee decision alerts.
select to_regprocedure('eba_private.notify_request_decision()') as decision_trigger_function,
       exists(select 1 from pg_trigger where tgrelid='public.approval_requests'::regclass
         and tgname='notify_request_decision' and not tgisinternal) as trigger_installed,
       exists(select 1 from pg_policies where schemaname='public' and tablename='hub_notifications'
         and policyname='Employees read own approval decision alerts' and cmd='SELECT') as scoped_read_policy,
       exists(select 1 from pg_policies where schemaname='public' and tablename='hub_notifications'
         and policyname='Employees mark own approval decision alerts read' and cmd='UPDATE') as scoped_update_policy;
select status,count(*) as decision_alert_rows
from public.hub_notifications n join public.approval_requests r on r.id=n.approval_id
where r.status in ('approved','rejected','changes_requested') and n.recipient_id=r.requester_id
group by status order by status;
