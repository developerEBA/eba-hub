begin;

grant insert (id,title,request_type,department,requester_name,message,external_url,start_date,end_date,attachment_names,requester_id)
  on public.approval_requests to authenticated;

create or replace function eba_private.employee_request_member(person uuid, department_id text)
returns boolean language sql stable security definer set search_path=''
as $$ select person=auth.uid() and exists (
  select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
  join public.staff_department_assignments a on a.user_id=m.user_id and a.department=department_id
  where m.user_id=person and m.role='staff' and m.status='active'
    and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=clock_timestamp())
) $$;
revoke all on function eba_private.employee_request_member(uuid,text) from public,anon,authenticated;
grant execute on function eba_private.employee_request_member(uuid,text) to authenticated;

-- Employee request access is limited to the caller's current active membership
-- and current department assignment. Reviewer policies and decide_approval stay intact.
create policy "Active employees read only their own approval requests"
  on public.approval_requests for select to authenticated
  using (requester_id=auth.uid() and eba_private.employee_request_member(auth.uid(),department));

create policy "Active employees submit requests for themselves"
  on public.approval_requests for insert to authenticated
  with check (requester_id=auth.uid() and reviewer_id is null and reviewer_email is null
    and decided_at is null and decision_note is null and status='pending'
    and eba_private.employee_request_member(auth.uid(),department));

create policy "Employees read only their own linked approval documents"
  on storage.objects for select to authenticated
  using (bucket_id='approval-request-files' and exists (
    select 1 from public.approval_requests r
    where r.requester_id=auth.uid() and eba_private.employee_request_member(auth.uid(),r.department)
      and r.id::text=split_part(storage.objects.name,'/',1)
      and storage.objects.name=r.id::text||'/'||split_part(storage.objects.name,'/',2)
      and split_part(storage.objects.name,'/',2)=any(r.attachment_names)
  ));

notify pgrst,'reload schema';
commit;
