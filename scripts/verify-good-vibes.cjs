const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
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
  assert.match(read("src", "app", "dashboard", "good-vibes.tsx"), /sessionStorage/);
  assert.match(migration, /'show',first_entry/);
});
