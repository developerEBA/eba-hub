-- READ ONLY. Compare deployed account/department isolation controls with the
-- current staff, Connect, task, calendar and Web Push migration expectations.
-- Returns policy definitions (no user rows, endpoints, tokens or credentials).
begin transaction read only;

with expected(table_name,scope) as (values
  ('staff_memberships','own user_id; active role is checked by server accessors'),
  ('staff_department_assignments','own assignments; CEO/Admin management through protected RPC'),
  ('connect_profiles','own profile row'),
  ('connect_rooms','authorized room membership and role'),
  ('connect_messages','authorized room membership; sender identity is auth.uid()'),
  ('connect_message_reads','own user_id'),
  ('hub_notifications','own recipient_id'),
  ('web_push_subscriptions','own user_id'),
  ('department_plans','own/assigned department with CEO/Admin oversight'),
  ('personal_calendar_entries','own user_id with explicit authorized sharing'),
  ('calendar_occurrences','authorized participant/organizer or CEO/Admin policy'),
  ('game_profiles','own user_id with active membership')
), relation_checks as (
  select e.table_name,e.scope,to_regclass('public.'||e.table_name) as rel
  from expected e
), policy_report as (
  select c.table_name,c.scope,
    coalesce(pc.relrowsecurity,false) as rls_enabled,
    coalesce(pc.relforcerowsecurity,false) as rls_forced,
    count(p.policyname)::integer as policy_count,
    coalesce(jsonb_agg(jsonb_build_object(
      'name',p.policyname,'command',p.cmd,'roles',p.roles,
      'using',p.qual,'with_check',p.with_check
    ) order by p.policyname) filter(where p.policyname is not null),'[]'::jsonb) as policies
  from relation_checks c
  left join pg_class pc on pc.oid=c.rel
  left join pg_policies p on p.schemaname='public' and p.tablename=c.table_name
  group by c.table_name,c.scope,pc.relrowsecurity,pc.relforcerowsecurity
), function_report as (
  select name,coalesce(pg_get_functiondef(to_regprocedure(signature)),'MISSING') as definition
  from (values
    ('staff acceptance','public.staff_access_control(text,uuid,jsonb)'),
    ('active Connect membership','eba_private.connect_is_active(uuid)'),
    ('HOD department membership','eba_private.hod_in_department(uuid,text)'),
    ('employee dashboard access','public.employee_dashboard_access()'),
    ('employee calendar access','public.calendar_employee_access()'),
    ('notification recipient guard','eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)')
  ) v(name,signature)
)
select 'relation' as record_type,table_name as name,
  jsonb_build_object('expected_scope',scope,'exists',rel is not null,
    'rls_enabled',rls_enabled,'rls_forced',rls_forced,'policy_count',policy_count,'policies',policies) as detail
from policy_report
union all
select 'control_function',name,jsonb_build_object('definition',definition)
from function_report
union all
select 'privilege',r||'.'||t,
  jsonb_build_object('select',has_table_privilege(r,'public.'||t,'SELECT'),
    'insert',has_table_privilege(r,'public.'||t,'INSERT'),
    'update',has_table_privilege(r,'public.'||t,'UPDATE'),
    'delete',has_table_privilege(r,'public.'||t,'DELETE'))
from unnest(array['anon','authenticated']) r
cross join unnest(array['staff_access_invites','staff_access_profiles','staff_access_audit',
  'web_push_subscriptions','hub_notifications','personal_calendar_entries']) t
where to_regclass('public.'||t) is not null
order by record_type,name;

rollback;
