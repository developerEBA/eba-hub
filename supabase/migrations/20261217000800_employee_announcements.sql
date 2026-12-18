begin;

do $$ begin
  if to_regclass('public.announcements') is null or to_regclass('public.announcement_revisions') is null
    or to_regclass('public.announcement_acknowledgements') is null
    or to_regclass('public.staff_memberships') is null or to_regclass('public.staff_department_assignments') is null
    or to_regprocedure('eba_private.announcement_recipient_access(uuid,integer)') is null
    or to_regprocedure('public.announcement_next()') is null
    or to_regprocedure('public.announcement_history()') is null
    or to_regprocedure('public.announcement_acknowledge(uuid,integer)') is null
    or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='announcement_revisions' and column_name in ('audience_type','departments','published_at','superseded_at','archived_at','expires_at') group by table_schema,table_name having count(*)=6) then
    raise exception 'Employee Announcements prerequisites are missing; run the read-only preflight first';
  end if;
end $$;

create or replace function eba_private.employee_announcement_member()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
 where m.user_id=(select auth.uid()) and m.role='staff' and m.status='active'
 and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
 and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())) $$;
revoke all on function eba_private.employee_announcement_member() from public,anon,authenticated;
grant execute on function eba_private.employee_announcement_member() to authenticated,service_role;

-- Extend recipient access only; announcement_manage and its CEO/Admin gate are unchanged.
create or replace function eba_private.announcement_recipient_access(record_id uuid,rev integer)
returns boolean language sql stable security definer set search_path=''
as $$ select (eba_private.announcement_active() or eba_private.hod_dashboard_member((select auth.uid()))
  or eba_private.employee_announcement_member()) and exists(
 select 1 from public.announcements a join public.announcement_revisions r
 on r.announcement_id=a.id and r.revision=a.current_revision
 where a.id=record_id and a.status='published' and r.revision=rev and r.published_at is not null
 and r.superseded_at is null and r.archived_at is null
 and (r.expires_at is null or r.expires_at>statement_timestamp())
 and (r.audience_type='company' or exists(select 1 from public.staff_department_assignments d
   where d.user_id=(select auth.uid()) and d.department=any(r.departments)))
 ) $$;

create or replace function public.announcement_next()
returns jsonb language plpgsql security definer set search_path='' as $$
declare person uuid:=(select auth.uid()); result jsonb;
begin
 if not (eba_private.announcement_active() or eba_private.hod_dashboard_member(person)
   or eba_private.employee_announcement_member()) then raise exception 'Active workspace membership required'; end if;
 select jsonb_build_object('id',a.id,'revision',r.revision,'title',r.title,'body',r.body,'published_at',r.published_at)
 into result from public.announcements a join public.announcement_revisions r
 on r.announcement_id=a.id and r.revision=a.current_revision
 where eba_private.announcement_recipient_access(a.id,r.revision)
 and not exists(select 1 from public.announcement_acknowledgements k where k.announcement_id=a.id and k.revision=r.revision and k.user_id=person)
 order by r.published_at,a.id limit 1;
 return result;
end $$;

drop policy if exists "Users read own announcement acknowledgements" on public.announcement_acknowledgements;
create policy "Users read own announcement acknowledgements" on public.announcement_acknowledgements
for select to authenticated using (user_id=(select auth.uid()) and
 (eba_private.announcement_active() or eba_private.hod_dashboard_member((select auth.uid())) or eba_private.employee_announcement_member()));

notify pgrst,'reload schema';
commit;
