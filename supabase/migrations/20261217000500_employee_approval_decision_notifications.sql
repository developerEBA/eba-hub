begin;

do $$ begin
  if to_regclass('public.approval_requests') is null
    or to_regclass('public.hub_notifications') is null
    or to_regprocedure('eba_private.employee_request_member(uuid,text)') is null
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='approval_requests' and column_name in ('id','requester_id','department','status') group by table_schema,table_name having count(*)=4)
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name in ('id','recipient_id','approval_id','read_at') group by table_schema,table_name having count(*)=4)
    or not exists(select 1 from pg_constraint where conrelid='public.hub_notifications'::regclass and contype='u' and pg_get_constraintdef(oid) ilike '%recipient_id, approval_id%') then
    raise exception 'Approval decision notification prerequisites are missing; run the read-only preflight first';
  end if;
end $$;

-- A decision is recorded only on the pending -> final transition. The existing
-- unique (recipient_id,approval_id) key makes retries and duplicate trigger
-- delivery idempotent without creating a second alert.
create or replace function eba_private.notify_request_decision()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if old.status='pending' and new.status in ('approved','rejected','changes_requested')
    and new.requester_id is not null then
    insert into public.hub_notifications(recipient_id,approval_id)
      values(new.requester_id,new.id)
      on conflict(recipient_id,approval_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function eba_private.notify_request_decision() from public,anon,authenticated;
drop trigger if exists notify_request_decision on public.approval_requests;
create trigger notify_request_decision after update of status on public.approval_requests
for each row execute function eba_private.notify_request_decision();

-- Employee notification access is limited to a final decision on that
-- Employee's own request while membership and department eligibility remain.
drop policy if exists "Employees read own approval decision alerts" on public.hub_notifications;
create policy "Employees read own approval decision alerts" on public.hub_notifications
for select to authenticated using (
  recipient_id=(select auth.uid()) and approval_id is not null and exists(
    select 1 from public.approval_requests r where r.id=approval_id and r.requester_id=(select auth.uid())
      and r.status in ('approved','rejected','changes_requested')
      and eba_private.employee_request_member((select auth.uid()),r.department)
  )
);
drop policy if exists "Employees mark own approval decision alerts read" on public.hub_notifications;
create policy "Employees mark own approval decision alerts read" on public.hub_notifications
for update to authenticated using (
  recipient_id=(select auth.uid()) and approval_id is not null and exists(
    select 1 from public.approval_requests r where r.id=approval_id and r.requester_id=(select auth.uid())
      and r.status in ('approved','rejected','changes_requested')
      and eba_private.employee_request_member((select auth.uid()),r.department)
  )
) with check (
  recipient_id=(select auth.uid()) and read_at is not null and approval_id is not null and exists(
    select 1 from public.approval_requests r where r.id=approval_id and r.requester_id=(select auth.uid())
      and r.status in ('approved','rejected','changes_requested')
      and eba_private.employee_request_member((select auth.uid()),r.department)
  )
);

notify pgrst,'reload schema';
commit;
