-- Add structured private client profiles without replacing or deleting existing records.
alter table public.client_directory
  add column client_type text not null default 'unclassified' check (client_type in ('personal','company','unclassified')),
  add column client_status text not null default 'active' check (client_status in ('active','inactive','archived')),
  add column founder text check (length(founder) <= 160),
  add column brand_colours text check (length(brand_colours) <= 1000),
  add column brand_fonts text check (length(brand_fonts) <= 1000),
  add column services text check (length(services) <= 4000),
  add column assigned_team text check (length(assigned_team) <= 4000),
  add column hod_visible boolean not null default false;
grant select (client_type,client_status,founder,brand_colours,brand_fonts,services,assigned_team,hod_visible),
      insert (client_type,client_status,founder,brand_colours,brand_fonts,services,assigned_team,hod_visible),
      update (client_type,client_status,founder,brand_colours,brand_fonts,services,assigned_team,hod_visible)
      on public.client_directory to authenticated;
-- A specifically authorized editor may update profile content, not broaden its audience.
create function eba_private.guard_client_hod_visibility() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.hod_visible is distinct from old.hod_visible
     and auth.uid() is not null and not eba_private.client_reference_manage() then
    raise insufficient_privilege using message='Management controls HOD visibility';
  end if;
  return new;
end; $$;
revoke all on function eba_private.guard_client_hod_visibility() from public,anon,authenticated;
create trigger guard_client_hod_visibility before update of hod_visible on public.client_directory
for each row execute function eba_private.guard_client_hod_visibility();
-- The explicit toggle shares a profile with active, verified HOD accounts only.
-- Retain all existing person/department read grants and the existing edit function.
create or replace function eba_private.client_reference_can_read(p_client uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select eba_private.client_reference_manage() or
    (eba_private.connect_is_active(auth.uid()) and (
      exists(select 1 from public.client_reference_grants g where g.client_id=p_client and
        (g.user_id=auth.uid() or exists(select 1 from public.staff_department_assignments d
          where d.user_id=auth.uid() and d.department=g.department)))
      or (exists(select 1 from public.staff_memberships m where m.user_id=auth.uid() and m.role='hod' and m.status='active')
        and exists(select 1 from public.client_directory c where c.id=p_client and c.hod_visible and c.deleted_at is null))
    ));
$$;
-- Extend the asset types; retain exact object path, size and MIME validation.
alter table public.client_reference_assets drop constraint client_reference_assets_asset_type_check;
alter table public.client_reference_assets add constraint client_reference_assets_asset_type_check
  check (asset_type in ('logo','background','brand_guide','brand_asset','media_kit','portfolio','reference','photo','design_file'));
-- New RPC, leaving the historic RPC signature intact for deployed clients.
create function public.search_client_directory_profiles(p_query text, p_type text, p_status text, p_offset integer)
returns table(id uuid,name text,primary_contact text,client_type text,client_status text,avatar_id uuid)
language sql stable security invoker set search_path='' as $$
  select c.id,c.name,c.primary_contact,c.client_type,c.client_status,
    (select a.id from public.client_reference_assets a
      where a.client_id=c.id and a.asset_type in ('logo','photo') and a.content_type in ('image/jpeg','image/png','image/webp')
      order by (a.asset_type=case when c.client_type='personal' then 'photo' else 'logo' end) desc,a.created_at desc,a.id limit 1)
  from public.client_directory c
  where c.deleted_at is null
    and (coalesce(p_type,'')='' or c.client_type=p_type)
    and (coalesce(p_status,'')='' or c.client_status=p_status)
    and (coalesce(p_query,'')='' or strpos(lower(c.name),lower(left(p_query,160)))>0
      or strpos(lower(coalesce(c.primary_contact,'')),lower(left(p_query,160)))>0
      or strpos(lower(coalesce(c.founder,'')),lower(left(p_query,160)))>0
      or strpos(lower(coalesce(c.contacts,'[]'::jsonb)::text),lower(left(p_query,160)))>0
      or strpos(lower(coalesce(c.social_handles,'[]'::jsonb)::text),lower(left(p_query,160)))>0)
  order by case c.client_type when 'personal' then 0 when 'company' then 1 else 2 end, lower(c.name),c.id
  limit 26 offset greatest(0,least(coalesce(p_offset,0),250000));
$$;
revoke all on function public.search_client_directory_profiles(text,text,text,integer) from public,anon,authenticated;
grant execute on function public.search_client_directory_profiles(text,text,text,integer) to authenticated;
notify pgrst,'reload schema';
