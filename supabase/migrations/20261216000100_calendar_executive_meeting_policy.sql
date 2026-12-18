-- Keep the broad calendar read limited to active executives after calendar_access()
-- also began admitting assigned HODs. Organizer/invitee visibility stays separate.
begin;

do $$ begin
  if to_regclass('public.calendar_occurrences') is null
    or to_regclass('public.staff_memberships') is null
    or to_regprocedure('public.calendar_access()') is null then
    raise exception 'Calendar executive meeting policy prerequisites are missing';
  end if;
end $$;

drop policy if exists "Active executives read all meetings" on public.calendar_occurrences;
create policy "Active executives read all meetings" on public.calendar_occurrences
  for select to authenticated
  using (
    (select public.calendar_access())
    and exists (
      select 1 from public.staff_memberships m
      where m.user_id=(select auth.uid())
        and m.status='active'
        and m.role in('ceo','admin')
    )
  );

commit;
