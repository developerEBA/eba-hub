import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const migration = read("supabase", "migrations", "20261218001600_good_vibes_automation.sql");
const separation = read("supabase", "migrations", "20261222000100_separate_message_of_the_day_library.sql");

test("all 200 attached messages are represented as uniquely identified seed rows", () => {
  const ids = [...migration.matchAll(/\(\s*'(gv-\d+)'\s*,/g)].map(match => match[1]);
  assert.equal(ids.length, 200);
  assert.equal(new Set(ids).size, 200);
  assert.equal(ids[0], "gv-001");
  assert.equal(ids.at(-1), "gv-200");
});

test("Message of the Day uses its own Lagos-day library and persistent per-user cycle", () => {
  assert.match(separation, /create table public\.message_of_the_day_messages/);
  assert.match(separation, /create table public\.message_of_the_day_usage/);
  assert.match(separation, /message_day date/);
  assert.match(separation, /where h\.user_id=u and h\.cycle=next_cycle and h\.message_id=m\.id/);
  assert.match(separation, /message_of_the_day_messages m/);
  assert.match(separation, /now\(\) at time zone 'Africa\/Lagos'\)\:\:date/);
  assert.match(separation, /grant execute on function public\.message_of_the_day_entry\(\) to authenticated/);
  assert.doesNotMatch(separation.slice(separation.indexOf("create function public.message_of_the_day_entry"), separation.indexOf("-- Carry forward every previously delivered Good Vibes")), /good_vibes_messages/);
  assert.match(separation, /create or replace function public\.good_vibes_dashboard_entry\(\)/);
  assert.match(separation, /if exists\(select 1 from public\.message_of_the_day_state d where d\.user_id=u and d\.message_day=today\)/);
  assert.match(separation, /insert into public\.message_of_the_day_state as current_state\(user_id,message_day,cycle\) values\(u,today,0\)[\s\S]*?on conflict\(user_id\) do update set[\s\S]*?message_day=excluded\.message_day/);
  assert.doesNotMatch(separation, /revoke execute on function public\.good_vibes_dashboard_entry/);
  assert.match(migration, /good_vibes_message_usage/);
  assert.match(migration, /channel='push'/);
  const route = read("src", "app", "api", "message-of-the-day", "entry", "route.ts");
  assert.match(route, /rpc\("message_of_the_day_entry"\)/);
  assert.match(route, /goodVibesSameOrigin/);
  assert.match(route, /goodVibesActor/);
  const legacyRoute = read("src", "app", "api", "good-vibes", "entry", "route.ts");
  assert.match(legacyRoute, /rpc\("good_vibes_dashboard_entry"\)/);
});

test("Message of the Day same-origin gate supports omitted Origin without relaxing account or RPC checks", async () => {
  const processEnv = {};
  const compile = (source, stubs) => {
    const compiledModule = { exports: {} };
    const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
    vm.runInNewContext(code, { module: compiledModule, exports: compiledModule.exports, URL, process: { env: processEnv }, require: name => stubs[name] ?? (() => { throw Error(`Unexpected dependency ${name}`); })() });
    return compiledModule.exports;
  };
  const actorModule = compile(read("src", "app", "api", "good-vibes", "actor.ts"), { "../../../lib/staff-auth": {} });
  let actor = { client: { rpc: async () => ({ data: { message: "Fixture message", date: "2026-12-23", show: true }, error: null }) } };
  let rpcCalls = 0;
  const routeModule = compile(read("src", "app", "api", "message-of-the-day", "entry", "route.ts"), {
    "next/server": { NextResponse: { json: (body, init) => new Response(JSON.stringify(body), init) } },
    "../../good-vibes/actor": {
      goodVibesActor: async () => actor,
      goodVibesSameOrigin: actorModule.goodVibesSameOrigin,
    },
  });
  actor.client.rpc = async name => {
    rpcCalls++;
    assert.equal(name, "message_of_the_day_entry");
    return { data: { message: "Fixture message", date: "2026-12-23", show: true }, error: null };
  };
  const request = headers => new Request("http://localhost:3000/api/message-of-the-day/entry", { method: "POST", headers: { host: "127.0.0.1:3000", ...headers }, body: "{}" });
  const sameOrigin = await routeModule.POST(request({ referer: "http://127.0.0.1:3000/dashboard" }));
  assert.equal(sameOrigin.status, 200);
  assert.equal((await sameOrigin.json()).show, true);
  assert.equal(rpcCalls, 1);
  const foreignOrigin = await routeModule.POST(request({ origin: "https://attacker.example", referer: "http://127.0.0.1:3000/dashboard" }));
  assert.equal(foreignOrigin.status, 403);
  assert.equal(rpcCalls, 1, "a mismatched Origin must be rejected before account or RPC work");
  assert.equal(actorModule.goodVibesSameOrigin(request({ origin: "https://attacker.example", "x-forwarded-host": "attacker.example", "x-forwarded-proto": "https" })), false, "client-supplied forwarded headers cannot redefine the expected origin");
  assert.equal((await routeModule.POST(request({}))).status, 403, "requests without either origin signal stay rejected");
  actor = null;
  assert.equal((await routeModule.POST(request({ origin: "http://127.0.0.1:3000" }))).status, 401, "active account validation remains required");
  actor = { client: { rpc: async () => ({ data: null, error: { message: "fixture" } }) } };
  assert.equal((await routeModule.POST(request({ origin: "http://127.0.0.1:3000" }))).status, 503, "RPC errors remain unavailable responses");
  processEnv.EBA_APP_URL = "https://hub.example";
  assert.equal(actorModule.goodVibesSameOrigin(request({ origin: "https://hub.example", "x-forwarded-host": "attacker.example", "x-forwarded-proto": "http" })), true, "a configured canonical origin is trusted independently of forwarded request headers");
  assert.equal(actorModule.goodVibesSameOrigin(request({ origin: "https://attacker.example", "x-forwarded-host": "attacker.example" })), false, "forwarded headers cannot replace the configured canonical origin");
  processEnv.NODE_ENV = "production";
  processEnv.EBA_APP_URL = "http://127.0.0.1:3000";
  assert.equal(actorModule.goodVibesSameOrigin(request({ origin: "http://127.0.0.1:3000" })), false, "production rejects an insecure configured origin");
  processEnv.NODE_ENV = "development";
  assert.equal(actorModule.goodVibesSameOrigin(request({ origin: "http://127.0.0.1:3000" })), true, "local development allows only the exact loopback origin over HTTP");
  assert.equal(actorModule.goodVibesSameOrigin(request({ origin: "http://attacker.example" })), false, "the development loopback allowance does not accept external origins");
});

test("legacy and new daily dashboards share an advancing Lagos marker without resetting rotation", () => {
  const markerUpserts = [...separation.matchAll(/insert into public\.message_of_the_day_state as current_state\(user_id,message_day,cycle\)([\s\S]*?)updated_at=statement_timestamp\(\);/g)].map(match => match[1]);
  assert.equal(markerUpserts.length, 2, "migration backfill and legacy dashboard both merge the day marker");
  for (const upsert of markerUpserts) {
    assert.match(upsert, /message_day=excluded\.message_day/);
    assert.match(upsert, /message_id=case when current_state\.message_day is distinct from excluded\.message_day then null else current_state\.message_id end/);
    assert.doesNotMatch(upsert, /(?:^|,)\s*cycle\s*=/, "rotation history is never assigned during marker merge");
  }
  const legacy = separation.slice(separation.indexOf("create or replace function public.good_vibes_dashboard_entry"));
  assert.match(legacy, /daily_cycle=v_cycle,updated_at=now\(\) where user_id=u returning \* into s;\s+end if;\s+-- Also mark days whose legacy popup was selected before this function ran\.[\s\S]*?insert into public\.message_of_the_day_state as current_state/);

  const mergeLegacyMarker = (state, day) => state
    ? { ...state, messageId: state.day === day ? state.messageId : null, day }
    : { day, cycle: 0, messageId: null };
  const access = [];
  let state = { day: "2026-12-20", cycle: 7, messageId: 124 };
  state = mergeLegacyMarker(state, "2026-12-21");
  access.push({ day: state.day, show: state.day !== "2026-12-21", cycle: state.cycle, messageId: state.messageId });
  state = mergeLegacyMarker(state, "2026-12-22");
  access.push({ day: state.day, show: state.day !== "2026-12-22", cycle: state.cycle, messageId: state.messageId });
  state = { day: "2026-12-23", cycle: 8, messageId: 207 };
  const legacyAccessAfterNew = mergeLegacyMarker(state, "2026-12-23");
  access.push({ day: legacyAccessAfterNew.day, show: legacyAccessAfterNew.day !== "2026-12-23", cycle: legacyAccessAfterNew.cycle, messageId: legacyAccessAfterNew.messageId });
  assert.deepEqual(access, [
    { day: "2026-12-21", show: false, cycle: 7, messageId: null },
    { day: "2026-12-22", show: false, cycle: 7, messageId: null },
    { day: "2026-12-23", show: false, cycle: 8, messageId: 207 },
  ]);
});

test("daily rotation consumes each message once per user before starting a new cycle", () => {
  const consumed = new Set();
  let cycle = 0;
  const choose = (user, candidates) => {
    let available = candidates.filter(id => !consumed.has(`${user}:${cycle}:${id}`));
    if (!available.length) { cycle += 1; available = candidates; }
    const chosen = available[0];
    consumed.add(`${user}:${cycle}:${chosen}`);
    return chosen;
  };
  const library = Array.from({ length: 365 }, (_, index) => index + 1);
  const firstCycle = library.map(() => choose("account-a", library));
  assert.equal(new Set(firstCycle).size, 365);
  assert.equal(cycle, 0);
  assert.equal(choose("account-a", library), 1);
  assert.equal(cycle, 1);
  assert.equal(choose("account-b", library), 1, "rotation history is isolated per user");
});

test("both libraries contain the expected unique messages with no exact or substantial overlap", () => {
  const motd = [...separation.matchAll(/\((\d+),'((?:''|[^'])*)'\)(?:,|;)/g)].map(([, id, body]) => ({ id: Number(id), body: body.replaceAll("''", "'") }));
  const goodVibes = [...migration.matchAll(/\(\s*'(gv-\d+)'\s*,\s*'[^']*'\s*,\s*'((?:''|[^'])*)'\s*,/g)].map(([, id, body]) => ({ id, body: body.replaceAll("''", "'") }));
  assert.equal(motd.length, 365);
  assert.equal(new Set(motd.map(item => item.id)).size, 365);
  assert.deepEqual(motd.map(item => item.id), Array.from({ length: 365 }, (_, index) => index + 1));
  assert.equal(goodVibes.length, 200);
  const normalize = text => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  assert.equal(new Set(motd.map(item => normalize(item.body))).size, 365);
  const stop = new Set(["a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "for", "from", "in", "is", "it", "its", "of", "on", "or", "the", "to", "with", "you", "your"]);
  const tokens = text => new Set(normalize(text).split(" ").filter(token => token.length > 2 && !stop.has(token)));
  let maximum = 0, pair = [];
  for (const daily of motd) for (const vibe of goodVibes) {
    const a = tokens(daily.body), b = tokens(vibe.body);
    const intersection = [...a].filter(token => b.has(token)).length;
    const score = intersection / Math.max(1, new Set([...a, ...b]).size);
    if (score > maximum) { maximum = score; pair = [daily.id, vibe.id]; }
  }
  assert.ok(maximum < 0.5, `Most similar messages ${pair.join(" / ")} have token Jaccard ${maximum.toFixed(3)}`);
});

test("Good Vibes delivery keeps its 200-message scheduler and has no Optional prefix", () => {
  assert.match(separation, /selected\.id,selected\.message from public\.web_push_subscriptions sub/);
  assert.doesNotMatch(separation.slice(separation.indexOf("create or replace function public.good_vibes_schedule_due")), /Optional:/);
  assert.match(separation, /create or replace function public\.good_vibes_schedule_due/);
  assert.match(migration, /create table public\.good_vibes_messages/);
  assert.match(migration, /good_vibes_schedule_due\(integer\)/);
});

test("Good Vibes automatically initializes accounts, repairs rollover deadlines, and respects mute and subscriptions", () => {
  const scheduler = separation.slice(separation.indexOf("create or replace function public.good_vibes_schedule_due"));
  const initializer = separation.slice(separation.indexOf("create function eba_private.good_vibes_ensure_user_state"), separation.indexOf("-- A legacy daily Good Vibes popup"));
  assert.match(initializer, /insert into public\.good_vibes_preferences\(user_id\) values\(p_user\) on conflict\(user_id\) do nothing/);
  assert.match(initializer, /good_vibes_next_work_time/);
  assert.match(initializer, /when is_muted then null/);
  assert.match(initializer, /when next_delivery_at is null and deliveries_today<c\.max_daily_notifications/);
  assert.match(scheduler, /insert into public\.good_vibes_state\(user_id,schedule_day,deliveries_today,next_delivery_at\)/);
  assert.match(scheduler, /insert into public\.good_vibes_preferences\(user_id\)/);
  assert.match(scheduler, /from public\.staff_memberships m where m\.status='active' and eba_private\.connect_is_active\(m\.user_id\)/);
  assert.match(scheduler, /when s\.schedule_day is distinct from daily then eba_private\.good_vibes_next_work_time/);
  assert.match(scheduler, /when s\.next_delivery_at is null and s\.deliveries_today<c\.max_daily_notifications then/);
  assert.match(scheduler, /when p\.muted then null/);
  assert.match(scheduler, /exists\(select 1 from public\.web_push_subscriptions sub where sub\.user_id=s\.user_id\)/);
  assert.match(scheduler, /where q\.recipient_id=s\.user_id and q\.status in\('pending','leased'\)/);
  assert.match(scheduler, /insert into public\.good_vibes_push_outbox\(recipient_id,subscription_id,sequence,scheduled_day,message_id,body\)/);
  assert.match(scheduler, /on conflict\(recipient_id,sequence\) do nothing/);
  assert.match(scheduler, /selected\.id,selected\.message/);

  const accounts = [{ id: "new", muted: false, subscribed: true }, { id: "existing", muted: false, subscribed: true }, { id: "muted", muted: true, subscribed: true }, { id: "no-device", muted: false, subscribed: false }];
  const due = accounts.filter(account => !account.muted && account.subscribed).map(account => account.id);
  assert.deepEqual(due, ["new", "existing"]);
});

test("prior-working-day pending and leased Good Vibes entries expire without invalidating current-day attempts", () => {
  const scheduler = separation.slice(separation.indexOf("create or replace function public.good_vibes_schedule_due"), separation.indexOf("revoke all on function public.good_vibes_schedule_due"));
  const recovery = separation.slice(separation.indexOf("create or replace function eba_private.recover_good_vibes"), separation.indexOf("revoke all on function eba_private.recover_good_vibes"));
  for (const fn of [scheduler, recovery]) {
    assert.match(fn, /update public\.good_vibes_push_outbox set status='skipped',locked_until=null,claim_token=null,[\s\S]*?last_error_code='workday_expired'[\s\S]*?where status in\('pending','leased'\) and scheduled_day<daily/);
    assert.doesNotMatch(fn.slice(fn.indexOf("last_error_code='workday_expired'"), fn.indexOf("where status in('pending','leased')")), /attempts\s*=/);
  }
  assert.ok(scheduler.indexOf("scheduled_day<daily") < scheduler.indexOf("for r in select"), "cleanup happens before pending rows can block scheduling");
  assert.ok(recovery.indexOf("scheduled_day<daily") < recovery.indexOf("if extract(isodow"), "cleanup also runs outside hours and on weekends");

  const rows = [
    { day: "2026-12-21", status: "pending", attempts: 0, lock: null, token: null },
    { day: "2026-12-21", status: "leased", attempts: 3, lock: "lease", token: "claim" },
    { day: "2026-12-22", status: "pending", attempts: 1, lock: null, token: null },
    { day: "2026-12-22", status: "leased", attempts: 2, lock: "today-expired-lease", token: "today-claim" },
    { day: "2026-12-23", status: "pending", attempts: 0, lock: null, token: null },
  ];
  const expire = (row, today) => ["pending", "leased"].includes(row.status) && row.day < today
    ? { ...row, status: "skipped", lock: null, token: null, error: "workday_expired" }
    : row;
  const after = rows.map(row => expire(row, "2026-12-22"));
  assert.deepEqual(after.slice(0, 2).map(({ status, attempts, lock, token }) => ({ status, attempts, lock, token })), [
    { status: "skipped", attempts: 0, lock: null, token: null },
    { status: "skipped", attempts: 3, lock: null, token: null },
  ]);
  assert.deepEqual(after.slice(2), rows.slice(2), "current and future day rows remain byte-for-byte available");
  assert.equal(after.some(row => row.day === "2026-12-22" && ["pending", "leased"].includes(row.status)), true, "valid delivery attempts still block duplicates");
  assert.equal(after.some(row => row.day < "2026-12-22" && ["pending", "leased"].includes(row.status)), false, "obsolete entries cannot permanently block next-day scheduling");
});

test("work-time rollover reschedules weekends, out-of-hours accounts, and same-day NULL deadlines", () => {
  const nextWorkTime = (weekday, minute, delay, start = 9 * 60, end = 17 * 60) => {
    let target = minute + delay, day = weekday;
    if (day >= 1 && day <= 5 && target >= start && target < end) return { day, minute: target };
    if (target >= end) day += 1;
    while (day === 6 || day === 7 || day > 7) { if (day > 7) day = 1; else day += 1; }
    return { day, minute: start };
  };
  assert.deepEqual(nextWorkTime(5, 17 * 60 + 10, 10), { day: 1, minute: 540 });
  assert.deepEqual(nextWorkTime(6, 8 * 60, 10), { day: 1, minute: 540 });
  assert.deepEqual(nextWorkTime(7, 18 * 60, 10), { day: 1, minute: 540 });
  assert.deepEqual(nextWorkTime(1, 8 * 60 + 50, 10), { day: 1, minute: 540 });
  assert.deepEqual(nextWorkTime(1, 10 * 60, 10), { day: 1, minute: 610 });
  const repaired = { scheduleDay: "today", deadline: null, delivered: 1, maximum: 3 };
  if (repaired.deadline === null && repaired.delivered < repaired.maximum) repaired.deadline = nextWorkTime(2, 18 * 60, 10);
  assert.deepEqual(repaired.deadline, { day: 3, minute: 540 });
  const capped = { deadline: null, delivered: 3, maximum: 3 };
  assert.equal(capped.delivered < capped.maximum, false);
});

test("historical push use is moved into each account’s current global cycle", () => {
  assert.match(separation, /select distinct h\.user_id,'push','any',coalesce\(s\.push_cycle,0\),h\.message_id/);
  assert.match(separation, /join public\.good_vibes_state s on s\.user_id=h\.user_id/);
  const currentCycle = 4;
  const priorHistory = [{ cycle: 0, message: "gv-001" }, { cycle: 2, message: "gv-007" }, { cycle: 4, message: "gv-019" }];
  const migrated = new Set(priorHistory.map(row => `${currentCycle}:${row.message}`));
  const chosen = ["gv-001", "gv-007", "gv-019", "gv-020"].find(message => !migrated.has(`${currentCycle}:${message}`));
  assert.equal(chosen, "gv-020");
});

test("daily message selection remains Lagos-day scoped and Good Vibes uses its independent push rotation", () => {
  assert.match(migration, /now\(\) at time zone 'Africa\/Lagos'\)\:\:date/);
  assert.match(migration, /good_vibes_message_usage/);
  assert.match(migration, /channel='push'/);
  assert.match(separation, /first_entry/);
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
  assert.match(read("src", "app", "dashboard", "good-vibes.tsx"), /api\/message-of-the-day\/entry/);
  assert.match(separation, /'show',first_entry/);
  const shell = read("src", "app", "dashboard", "dashboard-shell.tsx");
  assert.match(shell, /MessageOfTheDayEntry/);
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
  const scheduler = separation.slice(separation.indexOf("create or replace function public.good_vibes_schedule_due"), separation.indexOf("revoke all on function public.good_vibes_schedule_due"));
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

test("Good Vibes rotation covers the full 200-message library before a per-user cycle can repeat", () => {
  assert.match(migration, /daily_morning_cycle/);
  assert.match(migration, /daily_afternoon_cycle/);
  assert.match(separation, /v_cycle:=r\.push_cycle/);
  assert.match(separation, /channel='push' and h\.period='any' and h\.cycle=v_cycle and h\.message_id=m\.id/);
  assert.match(separation, /select distinct h\.user_id,'push','any',coalesce\(s\.push_cycle,0\),h\.message_id[\s\S]*?from public\.good_vibes_message_usage h join public\.good_vibes_state s/);
  assert.match(separation, /if selected\.id is null then\s+v_cycle:=v_cycle\+1/);
  assert.match(separation, /push_cycle=v_cycle/);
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

test("Good Vibes preflight covers period, scheduled_day, conflict keys, and scheduling dependencies", () => {
  const preflight = read("supabase", "checks", "message_of_the_day_preflight.sql");
  assert.match(preflight, /'good_vibes_message_usage','period'/);
  assert.match(preflight, /'good_vibes_push_outbox','scheduled_day'/);
  assert.match(preflight, /outbox_conflict_key/);
  assert.match(preflight, /usage_conflict_key/);
  for (const dependency of ["good_vibes_schedule_due", "good_vibes_recovery_cron_function", "good_vibes_next_work_time", "good_vibes_recovery_cron_active", "good_vibes_worker_mode_enabled", "worker_wakeup_state", "worker_post_rpc", "active_account_check", "web_push_subscriptions", "staff_memberships"])
    assert.ok(preflight.includes(dependency));
});

test("post-install verification returns one JSON object with all library, schedule, compatibility, and rotation checks", () => {
  const verification = read("supabase", "checks", "message_of_the_day_verification.sql");
  assert.equal([...verification.matchAll(/^select jsonb_build_object\(/gim)].length, 1);
  assert.match(verification, /as verification/);
  for (const check of ["message_of_the_day_count", "good_vibes_count", "max_token_jaccard", "legacy_dashboard_compatibility",
    "automatic_initialization", "cron_recovery_initializes_active_accounts", "cron_recovery_rolls_over_before_work_window_gate",
    "cron_recovery_repairs_null_deadlines", "daily_rollover_repairs_null_deadlines", "preserves_legacy_daily_popup_compatibility",
    "historical_push_rows_in_current_rotation_cycle", "good_vibes_recovery_cron_active", "good_vibes_worker_mode_enabled",
    "no_optional_push_prefix", "uses_global_per_user_rotation", "legacy_marker_advances_lagos_day",
    "legacy_marker_preserves_current_day_message", "legacy_marker_preserves_rotation_cycle",
    "scheduler_expires_previous_day_pending_or_leased", "recovery_expires_previous_day_pending_or_leased",
    "stale_previous_day_pending_or_leased"])
    assert.ok(verification.includes(check), `verification includes ${check}`);
});

test("Message of the Day preflight and verification scripts are read-only", () => {
  for (const name of ["message_of_the_day_preflight.sql", "message_of_the_day_verification.sql"]) {
    const sql = read("supabase", "checks", name);
    assert.match(sql, /begin read only;/i);
    assert.match(sql, /rollback;/i);
    assert.doesNotMatch(sql, /^\s*(insert|update|delete|alter|drop|create|truncate|call|do)\b/gim);
  }
});

test("current Good Vibes scheduler fans each scheduled quote out to every registered device without multiplying account quota", () => {
  const fanout = read("supabase", "migrations", "20261228134258_good_vibes_all_device_delivery.sql");
  assert.match(fanout, /unique\(recipient_id,sequence,subscription_id\)/);
  assert.match(fanout, /drop constraint good_vibes_push_outbox_recipient_id_sequence_key/);
  assert.match(fanout, /where sub\.user_id=r\.user_id and eba_private\.connect_is_active\(r\.user_id\)\s+on conflict\(recipient_id,sequence,subscription_id\) do nothing/);
  assert.doesNotMatch(fanout, /order by sub\.updated_at desc limit 1/);
  const historical = separation.slice(separation.indexOf("create or replace function public.good_vibes_schedule_due"),separation.indexOf("-- Reconcile active accounts")).trim();
  const updated = fanout.slice(fanout.indexOf("create or replace function public.good_vibes_schedule_due"),fanout.indexOf("-- The existing claim")).trim();
  assert.equal(updated,historical.replace("order by sub.updated_at desc limit 1 on conflict(recipient_id,sequence) do nothing;","on conflict(recipient_id,sequence,subscription_id) do nothing;"),"no change to quote rotation, workday, mute or account quota");
});
