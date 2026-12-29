-- New accounts claim automatic onboarding once. Existing signed-in accounts
-- keep their current experience and can replay the tour manually.
create table public.dashboard_onboarding_tours (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state text not null check (state in ('legacy','started','completed','skipped')),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint dashboard_onboarding_finish_check check (
    (state in ('completed','skipped')) = (finished_at is not null)
  )
);
alter table public.dashboard_onboarding_tours enable row level security;
revoke all on public.dashboard_onboarding_tours from public, anon, authenticated, service_role;
grant select, insert, update on public.dashboard_onboarding_tours to service_role;
insert into public.dashboard_onboarding_tours(user_id,state)
select id,'legacy' from auth.users where last_sign_in_at is not null
on conflict (user_id) do nothing;
