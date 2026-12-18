begin;

do $$ begin
  if to_regclass('public.department_plan_items') is null
    or to_regclass('public.department_plans') is null
    or to_regclass('public.employee_project_tasks') is null
    or to_regclass('public.hub_notifications') is null
    or to_regclass('public.staff_memberships') is null
    or to_regclass('public.staff_department_assignments') is null
    or to_regclass('auth.users') is null
    or not exists(select 1 from pg_constraint where conrelid=to_regclass('public.hub_notifications') and conname='hub_notifications_check') then
    raise exception 'Task reminder prerequisites are missing; run task_deadline_reminders_preflight.sql first';
  end if;
  if exists(select 1 from (values
    ('public','department_plan_items','id'),('public','department_plan_items','plan_id'),('public','department_plan_items','assignee_user_id'),('public','department_plan_items','due_date'),('public','department_plan_items','status'),
    ('public','department_plans','id'),('public','department_plans','status'),
    ('public','employee_project_tasks','id'),('public','employee_project_tasks','assignee_user_id'),('public','employee_project_tasks','due_date'),('public','employee_project_tasks','status'),
    ('public','hub_notifications','id'),('public','hub_notifications','recipient_id'),('public','hub_notifications','approval_id'),('public','hub_notifications','message_id'),('public','hub_notifications','conversation_id'),('public','hub_notifications','client_message_id'),('public','hub_notifications','calendar_occurrence_id'),('public','hub_notifications','calendar_revision'),('public','hub_notifications','calendar_lead_minutes'),
    ('public','staff_memberships','user_id'),('public','staff_memberships','role'),('public','staff_memberships','status'),
    ('public','staff_department_assignments','user_id'),('public','staff_department_assignments','department'),
    ('auth','users','id'),('auth','users','email'),('auth','users','email_confirmed_at'),('auth','users','deleted_at'),('auth','users','banned_until')
  ) required(table_schema,table_name,column_name)
  where not exists(select 1 from information_schema.columns c where c.table_schema=required.table_schema and c.table_name=required.table_name and c.column_name=required.column_name)) then
    raise exception 'Task reminder columns are missing; run task_deadline_reminders_preflight.sql first';
  end if;
end $$;

-- One persistent reminder per task assignment/deadline revision and recipient.
create table public.task_deadline_reminders (
  id bigint generated always as identity primary key,
  task_kind text not null check(task_kind in('department_plan','employee_task')),
  task_id uuid not null,
  task_revision integer not null check(task_revision>0),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  due_date date not null,
  scheduled_for timestamptz not null,
  status text not null default 'scheduled' check(status in('scheduled','sent','cancelled','skipped')),
  created_at timestamptz not null default statement_timestamp(),
  sent_at timestamptz,
  invalidated_at timestamptz,
  unique(task_kind,task_id,task_revision,recipient_id,due_date)
);
create index task_deadline_reminders_due_idx on public.task_deadline_reminders(scheduled_for,id) where status='scheduled';
create index task_deadline_reminders_recipient_idx on public.task_deadline_reminders(recipient_id,id desc);
alter table public.task_deadline_reminders enable row level security;
revoke all on public.task_deadline_reminders from public,anon,authenticated;
grant all on public.task_deadline_reminders to service_role;
grant select(id,task_kind,task_id,task_revision,recipient_id,due_date,scheduled_for,status,created_at,sent_at,invalidated_at)
  on public.task_deadline_reminders to authenticated;
grant usage,select on sequence public.task_deadline_reminders_id_seq to service_role;

alter table public.department_plan_items add column if not exists deadline_reminder_revision integer not null default 1 check(deadline_reminder_revision>0);
alter table public.employee_project_tasks add column if not exists deadline_reminder_revision integer not null default 1 check(deadline_reminder_revision>0);
alter table public.hub_notifications add column if not exists task_reminder_id bigint references public.task_deadline_reminders(id) on delete cascade;

-- Preserve every installed alert shape while adding a mutually exclusive task alert shape.
do $$ declare old_check text; game_room_check text:=''; has_game_room boolean;
begin
  select pg_get_expr(conbin,conrelid) into old_check from pg_constraint
  where conrelid='public.hub_notifications'::regclass and conname='hub_notifications_check';
  if old_check is null then raise exception 'Notification payload constraint missing; inspect preflight'; end if;
  select exists(select 1 from information_schema.columns where table_schema='public' and table_name='hub_notifications' and column_name='game_room_id') into has_game_room;
  if has_game_room then game_room_check:='and game_room_id is null'; end if;
  alter table public.hub_notifications drop constraint hub_notifications_check;
  execute format($constraint$
    alter table public.hub_notifications add constraint hub_notifications_check check (
      (task_reminder_id is null and (%s))
      or (task_reminder_id is not null
        and coalesce(to_jsonb(hub_notifications)->>'approval_id','')=''
        and coalesce(to_jsonb(hub_notifications)->>'message_id','')=''
        and coalesce(to_jsonb(hub_notifications)->>'conversation_id','')=''
        and coalesce(to_jsonb(hub_notifications)->>'client_message_id','')=''
        and coalesce(to_jsonb(hub_notifications)->>'calendar_occurrence_id','')=''
        and coalesce(to_jsonb(hub_notifications)->>'calendar_revision','')=''
        and coalesce(to_jsonb(hub_notifications)->>'calendar_lead_minutes','')=''
        %s)
    )$constraint$,old_check,game_room_check);
end $$;
-- This independent check survives the Games migration replacing
-- hub_notifications_check. It is safe before game_room_id exists, and starts
-- enforcing task/game alert exclusivity if the Games migration adds the column later.
alter table public.hub_notifications add constraint hub_task_reminder_game_room_exclusive
  check(task_reminder_id is null or coalesce(to_jsonb(hub_notifications)->>'game_room_id','')='');
create unique index hub_task_deadline_reminder_once on public.hub_notifications(recipient_id,task_reminder_id) where task_reminder_id is not null;
create index hub_task_deadline_reminder_ref on public.hub_notifications(task_reminder_id) where task_reminder_id is not null;
grant insert(recipient_id,task_reminder_id,created_at) on public.hub_notifications to service_role;
grant select(task_reminder_id) on public.hub_notifications to authenticated;
do $$ declare seq regclass:=pg_get_serial_sequence('public.hub_notifications','id')::regclass;
begin
  if seq is null then raise exception 'Hub notification identity sequence missing'; end if;
  execute format('grant usage on sequence %s to service_role',seq);
end $$;

create function eba_private.task_deadline_member(p_user uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id
    where m.user_id=p_user and m.status='active' and m.role in('ceo','admin','hod','staff')
      and lower(u.email) ~ '^[^@]+@enibrand[.]com$' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and (m.role<>'hod' or exists(select 1 from public.staff_department_assignments a where a.user_id=m.user_id)))
$$;
revoke all on function eba_private.task_deadline_member(uuid) from public,anon,authenticated;
grant execute on function eba_private.task_deadline_member(uuid) to service_role;

-- Department-plan access follows the same current assignment rules as task
-- reads: executives may see company plans, while HODs and Employees must
-- still belong to the plan's department. Standalone tasks stay with their
-- current active, verified assignee.
create function eba_private.task_deadline_recipient_eligible(
  p_kind text,p_task uuid,p_revision integer,p_recipient uuid,p_due date
)
returns boolean language plpgsql stable security definer set search_path=''
as $$
declare recipient_role text;
begin
  if p_recipient is null or not eba_private.task_deadline_member(p_recipient) then return false; end if;
  select m.role into recipient_role from public.staff_memberships m
    where m.user_id=p_recipient and m.status='active';
  if p_kind='department_plan' then
    return exists(
      select 1 from public.department_plan_items i
      join public.department_plans p on p.id=i.plan_id and p.status='submitted'
      where i.id=p_task and i.assignee_user_id=p_recipient and i.status<>'completed'
        and i.due_date=p_due and i.deadline_reminder_revision=p_revision
        and (
          recipient_role in('ceo','admin')
          or (recipient_role in('hod','staff') and exists(
            select 1 from public.staff_department_assignments a
            where a.user_id=p_recipient and a.department=p.department
          ))
        )
    );
  elsif p_kind='employee_task' then
    return exists(
      select 1 from public.employee_project_tasks t
      where t.id=p_task and t.assignee_user_id=p_recipient and t.status<>'completed'
        and t.due_date=p_due and t.deadline_reminder_revision=p_revision
    );
  end if;
  return false;
end $$;
revoke all on function eba_private.task_deadline_recipient_eligible(text,uuid,integer,uuid,date) from public,anon,authenticated;
grant execute on function eba_private.task_deadline_recipient_eligible(text,uuid,integer,uuid,date) to service_role;

create function eba_private.task_deadline_reminder_visible(p_reminder bigint)
returns boolean language plpgsql stable security definer set search_path=''
as $$
declare r public.task_deadline_reminders; current_status text; current_assignee uuid; current_due date; current_revision integer; submitted boolean:=true;
begin
  if auth.uid() is null then return false; end if;
  select * into r from public.task_deadline_reminders where id=p_reminder and recipient_id=auth.uid() and status='sent';
  if not found or not eba_private.task_deadline_member(auth.uid()) then return false; end if;
  if r.task_kind='department_plan' then
    select t.status,t.assignee_user_id,t.due_date,t.deadline_reminder_revision,(p.status='submitted')
      into current_status,current_assignee,current_due,current_revision,submitted
    from public.department_plan_items t join public.department_plans p on p.id=t.plan_id where t.id=r.task_id;
  else
    select t.status,t.assignee_user_id,t.due_date,t.deadline_reminder_revision
      into current_status,current_assignee,current_due,current_revision
    from public.employee_project_tasks t where t.id=r.task_id;
  end if;
  return found and submitted and current_status<>'completed' and current_assignee=auth.uid()
    and current_due=r.due_date and current_revision=r.task_revision
    and eba_private.task_deadline_recipient_eligible(r.task_kind,r.task_id,r.task_revision,r.recipient_id,r.due_date);
end $$;
revoke all on function eba_private.task_deadline_reminder_visible(bigint) from public,anon;
grant execute on function eba_private.task_deadline_reminder_visible(bigint) to authenticated;

create policy "Read own current task deadline reminders" on public.task_deadline_reminders for select to authenticated
  using(recipient_id=(select auth.uid()) and eba_private.task_deadline_reminder_visible(id));
create policy "Read own task deadline alerts" on public.hub_notifications for select to authenticated
  using(task_reminder_id is not null and recipient_id=(select auth.uid()) and eba_private.task_deadline_reminder_visible(task_reminder_id));
create policy "Mark own task deadline alerts read" on public.hub_notifications for update to authenticated
  using(task_reminder_id is not null and recipient_id=(select auth.uid()) and eba_private.task_deadline_reminder_visible(task_reminder_id))
  with check(task_reminder_id is not null and recipient_id=(select auth.uid()) and read_at is not null and eba_private.task_deadline_reminder_visible(task_reminder_id));
create policy "Task alerts require current assignment" on public.hub_notifications as restrictive for all to authenticated
  using(task_reminder_id is null or eba_private.task_deadline_reminder_visible(task_reminder_id))
  with check(task_reminder_id is null or eba_private.task_deadline_reminder_visible(task_reminder_id));

create function eba_private.bump_task_deadline_revision()
returns trigger language plpgsql set search_path=''
as $$
begin
  if new.assignee_user_id is distinct from old.assignee_user_id or new.due_date is distinct from old.due_date
    or ((new.status='completed') is distinct from (old.status='completed')) then
    new.deadline_reminder_revision:=old.deadline_reminder_revision+1;
  end if;
  return new;
end $$;
revoke all on function eba_private.bump_task_deadline_revision() from public,anon,authenticated;
drop trigger if exists department_task_deadline_revision on public.department_plan_items;
create trigger department_task_deadline_revision before update of assignee_user_id,due_date,status on public.department_plan_items
  for each row execute function eba_private.bump_task_deadline_revision();
drop trigger if exists employee_task_deadline_revision on public.employee_project_tasks;
create trigger employee_task_deadline_revision before update of assignee_user_id,due_date,status on public.employee_project_tasks
  for each row execute function eba_private.bump_task_deadline_revision();

create function eba_private.sync_task_deadline_reminder(p_kind text,p_task uuid,p_revision integer,p_recipient uuid,p_due date,p_active boolean,p_allow_late boolean default true)
returns void language plpgsql security definer set search_path=''
as $$
declare target timestamptz; now_at timestamptz:=clock_timestamp(); today date:=(now_at at time zone 'Africa/Lagos')::date;
begin
  update public.task_deadline_reminders set status='cancelled',invalidated_at=now_at
  where task_kind=p_kind and task_id=p_task and status='scheduled'
    and (not p_active or task_revision is distinct from p_revision or recipient_id is distinct from p_recipient
      or due_date is distinct from p_due
      or not eba_private.task_deadline_recipient_eligible(p_kind,p_task,p_revision,p_recipient,p_due));
  if not p_active or p_recipient is null or p_due is null or p_due<today
    or not eba_private.task_deadline_recipient_eligible(p_kind,p_task,p_revision,p_recipient,p_due) then return; end if;
  target:=((p_due - 1) + time '09:00') at time zone 'Africa/Lagos';
  if target<=now_at then
    if not p_allow_late then return; end if;
    target:=now_at;
  end if;
  insert into public.task_deadline_reminders(task_kind,task_id,task_revision,recipient_id,due_date,scheduled_for)
    values(p_kind,p_task,p_revision,p_recipient,p_due,target)
    on conflict(task_kind,task_id,task_revision,recipient_id,due_date) do nothing;
end $$;
revoke all on function eba_private.sync_task_deadline_reminder(text,uuid,integer,uuid,date,boolean,boolean) from public,anon,authenticated;

create function eba_private.sync_department_item_deadline_reminder()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  perform eba_private.sync_task_deadline_reminder('department_plan',new.id,new.deadline_reminder_revision,new.assignee_user_id,new.due_date,
    new.status<>'completed' and exists(select 1 from public.department_plans p where p.id=new.plan_id and p.status='submitted'));
  return new;
end $$;
revoke all on function eba_private.sync_department_item_deadline_reminder() from public,anon,authenticated;
drop trigger if exists department_item_deadline_reminder on public.department_plan_items;
create trigger department_item_deadline_reminder after insert or update of assignee_user_id,due_date,status on public.department_plan_items
  for each row execute function eba_private.sync_department_item_deadline_reminder();

create function eba_private.sync_employee_task_deadline_reminder()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  perform eba_private.sync_task_deadline_reminder('employee_task',new.id,new.deadline_reminder_revision,new.assignee_user_id,new.due_date,new.status<>'completed');
  return new;
end $$;
revoke all on function eba_private.sync_employee_task_deadline_reminder() from public,anon,authenticated;
drop trigger if exists employee_task_deadline_reminder on public.employee_project_tasks;
create trigger employee_task_deadline_reminder after insert or update of assignee_user_id,due_date,status on public.employee_project_tasks
  for each row execute function eba_private.sync_employee_task_deadline_reminder();

create function eba_private.sync_plan_deadline_reminders()
returns trigger language plpgsql security definer set search_path=''
as $$
declare item public.department_plan_items;
begin
  if new.status is distinct from old.status then
    for item in update public.department_plan_items i set deadline_reminder_revision=i.deadline_reminder_revision+1
      where i.plan_id=new.id returning i.* loop
      perform eba_private.sync_task_deadline_reminder('department_plan',item.id,item.deadline_reminder_revision,item.assignee_user_id,item.due_date,
        new.status='submitted' and item.status<>'completed');
    end loop;
  end if;
  return new;
end $$;
revoke all on function eba_private.sync_plan_deadline_reminders() from public,anon,authenticated;
drop trigger if exists department_plan_deadline_reminders on public.department_plans;
create trigger department_plan_deadline_reminders after update of status on public.department_plans
  for each row execute function eba_private.sync_plan_deadline_reminders();

-- Backfill only reminders whose announced time is still ahead; do not surprise users
-- with a wave of alerts when the migration is installed.
do $$ declare t record;
begin
  for t in select i.id,i.deadline_reminder_revision,i.assignee_user_id,i.due_date,i.status
    from public.department_plan_items i join public.department_plans p on p.id=i.plan_id
    where p.status='submitted' and i.status<>'completed' and i.due_date is not null
  loop perform eba_private.sync_task_deadline_reminder('department_plan',t.id,t.deadline_reminder_revision,t.assignee_user_id,t.due_date,true,false); end loop;
  for t in select id,deadline_reminder_revision,assignee_user_id,due_date,status from public.employee_project_tasks
    where status<>'completed' and due_date is not null
  loop perform eba_private.sync_task_deadline_reminder('employee_task',t.id,t.deadline_reminder_revision,t.assignee_user_id,t.due_date,true,false); end loop;
end $$;

create function public.deliver_task_deadline_reminders(p_now timestamptz default null,p_limit integer default 25)
returns jsonb language plpgsql security invoker set search_path='' set lock_timeout='1s'
as $$
declare r public.task_deadline_reminders; current_status text; current_assignee uuid; current_due date; current_revision integer; plan_submitted boolean:=true;
  now_at timestamptz:=coalesce(p_now,clock_timestamp()); started_at timestamptz:=clock_timestamp(); delivered integer:=0; cancelled integer:=0; checked integer:=0; notification_id bigint;
begin
  for r in select * from public.task_deadline_reminders where status='scheduled' and scheduled_for<=now_at
    order by scheduled_for,id limit least(100,greatest(1,coalesce(p_limit,25))) for update skip locked
  loop
    if clock_timestamp()-started_at>interval '3 seconds' then exit; end if;
    now_at:=coalesce(p_now,clock_timestamp()); checked:=checked+1; plan_submitted:=true;
    if r.task_kind='department_plan' then
      select i.status,i.assignee_user_id,i.due_date,i.deadline_reminder_revision,(p.status='submitted')
        into current_status,current_assignee,current_due,current_revision,plan_submitted
      from public.department_plan_items i join public.department_plans p on p.id=i.plan_id where i.id=r.task_id;
    else
      select t.status,t.assignee_user_id,t.due_date,t.deadline_reminder_revision
        into current_status,current_assignee,current_due,current_revision from public.employee_project_tasks t where t.id=r.task_id;
    end if;
    if not found or not plan_submitted or current_status='completed' or current_assignee is distinct from r.recipient_id
      or current_due is distinct from r.due_date or current_revision is distinct from r.task_revision
      or r.due_date<(now_at at time zone 'Africa/Lagos')::date
      or not eba_private.task_deadline_recipient_eligible(r.task_kind,r.task_id,r.task_revision,r.recipient_id,r.due_date) then
      update public.task_deadline_reminders set status='cancelled',invalidated_at=now_at where id=r.id;
      cancelled:=cancelled+1; continue;
    end if;
    notification_id:=null;
    insert into public.hub_notifications(recipient_id,task_reminder_id,created_at)
      values(r.recipient_id,r.id,now_at)
      on conflict(recipient_id,task_reminder_id) where task_reminder_id is not null do nothing
      returning id into notification_id;
    if notification_id is not null then delivered:=delivered+1; end if;
    update public.task_deadline_reminders set status='sent',sent_at=coalesce(sent_at,now_at) where id=r.id;
  end loop;
  return jsonb_build_object('delivered',delivered,'cancelled',cancelled,'checked',checked);
end $$;
revoke all on function public.deliver_task_deadline_reminders(timestamptz,integer) from public,anon,authenticated;
grant execute on function public.deliver_task_deadline_reminders(timestamptz,integer) to service_role;

comment on table public.task_deadline_reminders is 'Recipient-scoped persistent task alerts. Date-only deadlines use 09:00 Africa/Lagos on the preceding calendar day; a newly assigned or rescheduled task after that reminder time is delivered on the next worker cycle if its deadline date has not passed.';
comment on column public.task_deadline_reminders.due_date is 'Date-only task deadline; no task due time is implied.';
notify pgrst,'reload schema';
commit;
