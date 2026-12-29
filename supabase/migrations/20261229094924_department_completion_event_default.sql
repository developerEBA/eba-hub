begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

-- Both the assigned-task status RPC and employee plan submission insert
-- completion history without naming event_kind. The existing NOT NULL and
-- CHECK constraints allow only employee_reported. Supply that exact value
-- for omitted columns without altering any rows, RLS, grants or RPC guards.
alter table public.department_plan_item_completion_events
  alter column event_kind set default 'employee_reported';

commit;
