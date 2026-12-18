-- Read-only prerequisites for the full task/workflow notification rollout.
-- Applying 20261218000200 alone is not sufficient: 00300 requires the
-- corrected Games invitation columns from 17000700 and 17001400.
select check_name,available,detail from (
  select 'notification inbox and completion event columns' check_name,
    to_regclass('public.hub_notifications') is not null
      and exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name='employee_task_completion_event_id') available,
    'Requires 20261218000200 pending task completion notification shape' detail
  union all
  select 'department plan submit provenance',
    to_regclass('public.department_plans') is not null
      and exists(select 1 from information_schema.columns where table_schema='public' and table_name='department_plans' and column_name in('status','submitted_by','version') group by table_schema,table_name having count(*)=3),
    'Requires author scoped department plans and versioned submissions'
  union all
  select 'assignment provenance',
    to_regprocedure('eba_private.hod_in_department(uuid,text)') is not null
      and exists(select 1 from information_schema.columns where table_schema='public' and table_name='employee_project_tasks' and column_name in('assigned_by','assigned_by_role','assignment_version','assignee_user_id') group by table_schema,table_name having count(*)=4)
      and exists(select 1 from information_schema.columns where table_schema='public' and table_name='department_plan_items' and column_name in('assigned_by','assigned_by_role','assigned_at','assignee_user_id') group by table_schema,table_name having count(*)=4),
    'Requires recorded assigner roles and assignment versions/timestamps'
  union all
  select 'announcement audience access',
    to_regprocedure('eba_private.announcement_recipient_access(uuid,integer)') is not null
      and to_regclass('public.announcement_revisions') is not null and to_regclass('public.announcement_audit') is not null,
    'Requires revisioned company/department announcement audiences'
  union all
  select 'meeting and game workflows',
    to_regclass('public.calendar_occurrences') is not null
      and exists(select 1 from information_schema.columns where table_schema='public' and table_name='calendar_occurrences' and column_name in('attendee_ids','source','version','status') group by table_schema,table_name having count(*)=4)
      and to_regclass('public.game_invites') is not null
      and exists(select 1 from information_schema.columns where table_schema='public' and table_name='game_invites' and column_name in('room_id','user_id','invited_by','status','responded_at') group by table_schema,table_name having count(*)=5),
    'Requires Calendar scope and both corrected Games migrations (17000700, 17001400)'
  union all
  select 'Web Push fail closed validator',
    to_regprocedure('eba_private.web_push_recipient_is_current(jsonb,uuid,boolean)') is not null
      and to_regprocedure('public.web_push_claim_outbox(integer)') is not null,
    'Requires existing fail-closed validator and claim RPC; 00200/00300 extend them with guarded replacements'
) checks order by check_name;
