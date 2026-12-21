import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const migration = read("supabase", "migrations", "20261218001600_good_vibes_automation.sql");

test("all 200 attached messages are represented as uniquely identified seed rows", () => {
  const ids = [...migration.matchAll(/\(\s*'(gv-\d+)'\s*,/g)].map(match => match[1]);
  assert.equal(ids.length, 200);
  assert.equal(new Set(ids).size, 200);
  assert.equal(ids[0], "gv-001");
  assert.equal(ids.at(-1), "gv-200");
});

test("daily message selection is Lagos-day scoped and rotation is per-user", () => {
  assert.match(migration, /now\(\) at time zone 'Africa\/Lagos'\)\:\:date/);
  assert.match(migration, /daily_cycle/);
  assert.match(migration, /good_vibes_message_usage/);
  assert.match(migration, /daily_eligible/);
  assert.match(migration, /first_entry/);
});

test("server scheduler uses configurable work windows and non-burst follow-up timing", () => {
  assert.match(migration, /first_delay_minutes integer not null default 10/);
  assert.match(migration, /second_delay_minutes integer not null default 50/);
  assert.match(migration, /followup_min_minutes integer not null default 100/);
  assert.match(migration, /good_vibes_next_work_time\(now\(\)\+make_interval/);
  assert.match(migration, /for update of s skip locked/);
  assert.match(migration, /not exists\(select 1 from public\.good_vibes_push_outbox q where q\.recipient_id=s\.user_id and q\.status in\('pending','leased'\)\)/);
  assert.match(migration, /good_vibes_next_work_time\(now\(\)\+make_interval\(mins=>case when deliveries_today=0 then c\.second_delay_minutes/);
  assert.match(migration, /good_vibes_set_settings/);
  assert.match(read("src", "app", "api", "calendar", "sync", "route.ts"), /deliverGoodVibesBatch/);
  assert.match(read("src", "lib", "web-push", "delivery.ts"), /good_vibes_schedule_due/);
});

test("push is muted independently, active membership is checked, and delivery is deduplicated", () => {
  assert.match(migration, /good_vibes_preferences[^;]*muted boolean not null default false/s);
  assert.match(migration, /not eba_private\.connect_is_active\(q\.recipient_id\)/);
  assert.match(migration, /unique\(recipient_id,sequence\)/);
  assert.match(migration, /order by sub\.updated_at desc limit 1/);
});

test("dashboard popup is dismissible, ten seconds long, and not repeated across tabs", () => {
  assert.match(read("src", "app", "dashboard", "dashboard.css"), /eba-good-vibes-life 10s/);
  assert.match(read("src", "app", "dashboard", "good-vibes.tsx"), /Dismiss message of the day/);
  assert.match(read("src", "app", "dashboard", "good-vibes.tsx"), /localStorage/);
  assert.match(read("src", "app", "dashboard", "good-vibes.tsx"), /result\?\.show[\s\S]*?localStorage\.setItem/);
  assert.match(migration, /'show',first_entry/);
  const shell = read("src", "app", "dashboard", "dashboard-shell.tsx");
  assert.match(shell, /GoodVibesDashboardEntry/);
  for (const role of ["CEO", "Admin", "HOD", "Employee"]) assert.ok(shell.includes(`"${role}"`));
});

test("Good Vibes settings use a compact accessible switch and preserve the saved schedule controls", () => {
  const component = read("src", "app", "dashboard", "good-vibes.tsx");
  const page = read("src", "app", "dashboard", "settings", "page.tsx");
  const css = read("src", "app", "dashboard", "dashboard.css");
  assert.match(component, /role="switch" aria-label="Good Vibes notifications" aria-checked=\{muted === false\}/);
  assert.match(component, /muted \? "Off" : "On"/);
  assert.match(component, /Notification Schedule/);
  assert.match(component, /value=\{timing\.workStart\}/);
  assert.match(component, /value=\{timing\.workEnd\}/);
  assert.match(component, /JSON\.stringify\(timing\)/);
  assert.match(page, /canManageWorkspace \? <GoodVibesTimingSettings \/>/);
  assert.match(page, /Notification Schedule/);
  assert.doesNotMatch(page, /Games notifications|Automated reminders|Notification timings and working hours/);
  assert.match(css, /--eba-theme-panel:\s*#203B32;/);
  assert.match(css, /--eba-theme-input:\s*#061E17;/);
  assert.match(css, /--eba-theme-text:\s*#F5F7F5;/);
  assert.match(css, /--eba-theme-secondary:\s*#C1D2CA;/);
  assert.match(css, /\.eba-good-vibes-switch__track/);
  assert.match(css, /var\(--eba-theme-input\)/);
  assert.match(css, /\[data-theme="dark"\] \.eba-dashboard \.eba-good-vibes-timing__fields input \{ color-scheme:dark; \}/);
});

test("scheduling requires an active subscription before consuming sequence, quota, or rotation", () => {
  const scheduler = migration.slice(migration.indexOf("create function public.good_vibes_schedule_due"), migration.indexOf("create function public.good_vibes_claim_push"));
  assert.match(scheduler, /exists\(select 1 from public\.web_push_subscriptions sub where sub\.user_id=s\.user_id\)/);
  assert.match(scheduler, /insert into public\.good_vibes_push_outbox[\s\S]*?if not found then continue; end if;[\s\S]*?insert into public\.good_vibes_message_usage/);
  assert.match(scheduler, /sequence=sequence\+1/);
  assert.match(scheduler, /deliveries_today=deliveries_today\+1/);
  assert.match(scheduler, /next_delivery_at=case when deliveries_today\+1>=c\.max_daily_notifications/);
});

test("dispatch and retries are restricted to the same Lagos workday and working hours", () => {
  const claim = migration.slice(migration.indexOf("create function public.good_vibes_claim_push"), migration.indexOf("create function public.good_vibes_finish_push"));
  const finish = migration.slice(migration.indexOf("create function public.good_vibes_finish_push"));
  assert.match(claim, /q\.scheduled_day=\(now\(\) at time zone 'Africa\/Lagos'\)::date/);
  assert.match(claim, /work_start/);
  assert.match(claim, /work_end/);
  assert.match(claim, /extract\(isodow/);
  assert.match(finish, /q\.scheduled_day=\(now\(\) at time zone 'Africa\/Lagos'\)::date/);
  assert.match(finish, /available_at=case when p_result='retry' then eba_private\.good_vibes_next_work_time/);
  assert.match(finish, /work_start/);
  assert.match(finish, /work_end/);
  assert.match(finish, /extract\(isodow/);
  assert.match(migration, /scheduled_day date not null/);
});

test("mute and unmute preserve the Lagos-day notification quota and lock state before outbox", () => {
  const mute = migration.slice(migration.indexOf("create function public.good_vibes_set_muted"), migration.indexOf("create function public.good_vibes_schedule_due"));
  assert.match(mute, /perform 1 from public\.good_vibes_state where user_id=u for update;[\s\S]*?insert into public\.good_vibes_preferences/);
  assert.match(mute, /deliveries_today=case when schedule_day is distinct from today then 0 else deliveries_today end/);
  assert.match(mute, /deliveries_today=case when schedule_day is distinct from today then 0 else deliveries_today end/);
  assert.match(mute, /update public\.good_vibes_push_outbox/);
  const finish = migration.slice(migration.indexOf("create function public.good_vibes_finish_push"));
  assert.match(finish, /perform 1 from public\.good_vibes_state where user_id=u for update;[\s\S]*?update public\.good_vibes_push_outbox/);
  const staff = read("src", "lib", "staff-access", "server.ts");
  assert.match(staff, /Match Good Vibes RPC lock order: state first, then outbox/);
});

test("rotation tracks morning and afternoon cycles independently and keeps all seeded messages", () => {
  assert.match(migration, /daily_morning_cycle/);
  assert.match(migration, /daily_afternoon_cycle/);
  assert.match(migration, /push_morning_cycle/);
  assert.match(migration, /push_afternoon_cycle/);
  assert.match(migration, /period text not null default 'any'/);
  const ids = [...migration.matchAll(/\(\s*'(gv-\d+)'\s*,/g)].map(match => match[1]);
  assert.equal(ids.length, 200);
});

test("Good Vibes work dispatch runs after priority alerts with lower concurrency", () => {
  const worker = read("src", "app", "api", "calendar", "sync", "route.ts");
  assert.match(worker, /Complete urgent\/work alerts before optional Good Vibes/);
  assert.match(worker, /const webPush=await deliverWebPushBatch\(50\);[\s\S]*?const goodVibes=await deliverGoodVibesBatch\(10\)/);
  assert.match(read("src", "lib", "web-push", "delivery.ts"), /mapBoundedSettled\(data\?\?\[\],2,/);
});

test("read-only SQL checks cover base columns, all six tables, permissions, safeguards, and the full seed count", () => {
  const preflight = read("supabase", "checks", "good_vibes_preflight.sql");
  const verification = read("supabase", "checks", "good_vibes_verification.sql");
  for (const table of ["good_vibes_messages", "good_vibes_settings", "good_vibes_preferences", "good_vibes_state", "good_vibes_message_usage", "good_vibes_push_outbox"]) {
    assert.ok(preflight.includes(`public.${table}`));
    assert.ok(verification.includes(`public.${table}`));
  }
  assert.match(preflight, /information_schema\.columns/);
  assert.match(verification, /information_schema\.columns/);
  assert.match(verification, /has_function_privilege/);
  assert.match(verification, /has_table_privilege/);
  assert.match(verification, /n<>200/);
  assert.match(verification, /good_vibes_claim_push/);
  assert.match(verification, /scheduled_day/);
  assert.match(verification, /work_start/);
  assert.match(verification, /work_end/);
});
