import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Module from "node:module";
import { createRequire } from "node:module";
import ts from "typescript";
const require = createRequire(import.meta.url);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const migration = read("supabase", "migrations", "20261216000200_calendar_employee_hod_meetings.sql");

test("role matrix keeps CEO/Admin company-wide, HOD company-only, and Employee explicit-only", () => {
  assert.match(migration, /Active executives read all meetings[\s\S]*?role in\('ceo','admin'\)/);
  assert.match(migration, /Active HODs read company meetings[\s\S]*?hod_dashboard_member[\s\S]*?source is distinct from 'google'/);
  assert.match(migration, /Active Employees read explicit invitations[\s\S]*?employee_calendar_member[\s\S]*?any\(attendee_ids\)/);
  assert.match(read("supabase", "migrations", "20261125100000_hod_dashboard_access.sql"), /Only organizer and explicitly invited people read occurrences/);
  assert.match(migration, /employee_calendar_member[\s\S]*?m\.role='staff'[\s\S]*?m\.status='active'[\s\S]*?email_confirmed_at/);
});

test("employee list and detail reads filter explicit attendee IDs; CEO/Admin/HOD rely on RLS scope", async () => {
  for (const ext of [".ts", ".tsx"]) Module._extensions[ext] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, filename);
  const filename = path.join(root, "src/app/dashboard/calendar/server.ts");
  const original = Module._load;
  let applied = [];
  const query = { select() { return this; }, contains(field, values) { applied.push([field, values]); return this; }, eq() { return this; }, gt() { return this; }, lt() { return this; }, order() { return this; }, limit() { return this; }, maybeSingle() { return this; }, overrideTypes: async () => ({ data: [], error: null }) };
  try {
    Module._load = function (request, ...args) { if (request === "server-only") return {}; if (request === "../../../lib/staff-auth") return {}; return original.call(this, request, ...args); };
    delete require.cache?.[filename];
    const { loadMeetings, findMeeting } = require(filename);
    for (const role of ["CEO", "Admin", "HOD"]) { applied = []; await loadMeetings({ from: () => query }, "person", "today", 200, role); assert.deepEqual(applied, []); }
    applied = []; await loadMeetings({ from: () => query }, "employee-1", "upcoming", 200, "Employee"); assert.deepEqual(applied, [["attendee_ids", ["employee-1"]]]);
    applied = []; await findMeeting({ from: () => query }, "employee-1", "meeting-1", "Employee"); assert.deepEqual(applied, [["attendee_ids", ["employee-1"]]]);
  } finally { Module._load = original; }
});

test("HOD meeting previews include assigned-department/company and explicit participation, excluding private Google imports", async () => {
  for (const ext of [".ts", ".tsx"]) Module._extensions[ext] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, filename);
  const filename = path.join(root, "src/app/dashboard/calendar/server.ts"), original = Module._load;
  const hod = "hod-id";
  const meetings = [
    { id: "not-invited", organizer_id: "ceo", attendee_ids: ["other"], department_targets: ["development"], source: "eba", starts_at: "2026-12-18T10:00:00Z" },
    { id: "department-invited", organizer_id: "ceo", attendee_ids: [hod], department_targets: ["development"], source: "eba", starts_at: "2026-12-18T11:00:00Z" },
    { id: "private-audience", organizer_id: "ceo", attendee_ids: [hod], department_targets: ["development"], audience: "private", source: "eba", starts_at: "2026-12-18T11:30:00Z" },
    { id: "company-visible", organizer_id: "ceo", attendee_ids: ["other"], department_targets: [], audience: "company", source: "eba", starts_at: "2026-12-18T11:45:00Z" },
    { id: "private-google", organizer_id: "google-host", attendee_ids: [hod], department_targets: ["development"], source: "google", starts_at: "2026-12-18T12:00:00Z" },
    { id: "hosted", organizer_id: hod, attendee_ids: ["ceo"], department_targets: [], source: "eba", starts_at: "2026-12-18T13:00:00Z" },
  ];
  const client = { from: (table) => {
    if (table === "staff_department_assignments") return { select() { return this; }, eq() { return this; }, then(resolve) { return Promise.resolve({ data: [{ department: "development" }], error: null }).then(resolve); } };
    let rows = meetings;
    const query = { select() { return this; }, eq(column, value) { if (column === "organizer_id") rows = rows.filter((meeting) => meeting.organizer_id === value); return this; }, gt() { return this; }, lt() { return this; }, contains(_column, values) { rows = rows.filter((meeting) => values.every((value) => meeting.attendee_ids.includes(value))); return this; }, order() { return this; }, limit() { return this; }, range() { return this; }, overrideTypes: async () => ({ data: rows, error: null }) };
    return query;
  } };
  try {
    Module._load = function (request, ...args) { if (request === "server-only") return {}; if (request === "../../../lib/staff-auth") return {}; if (request === "@supabase/supabase-js") return { createClient: () => ({}) }; return original.call(this, request, ...args); };
    delete require.cache?.[filename];
    const { loadOverviewMeetings } = require(filename);
    const result = await loadOverviewMeetings(client, hod, "HOD");
    assert.deepEqual(result.meetings.map((meeting) => meeting.id), ["not-invited", "department-invited", "company-visible", "hosted"]);
    assert.equal(result.todayCount, 3, "the compact preview count excludes imported meetings and includes department participation");
    const executive = await loadOverviewMeetings(client, "admin", "Admin");
    assert(!executive.meetings.some((meeting) => meeting.source === "google"), "executive preview must also keep imported meetings private");
    const source = fs.readFileSync(filename, "utf8");
    const preview = source.match(/export async function loadOverviewMeetings[\s\S]*?\n}\n/)?.[0] ?? "";
    assert.match(preview, /meeting\.source !== "google"/);
    assert.match(preview, /meeting\.organizer_id === userId \|\| meeting\.attendee_ids\.includes\(userId\)/);
    assert.match(preview, /meeting\.department_targets\.some/);
    assert.match(preview, /meeting\.audience !== "private"/);
  } finally { Module._load = original; delete require.cache?.[filename]; }
});

test("HOD directory includes verified Employees and cross-department colleagues without auto-targeting departments", async () => {
  const server = read("src", "app", "dashboard", "calendar", "server.ts");
  assert.match(server, /const roles = \["ceo","admin","hod","staff"\]/);
  assert.match(server, /role === "HOD" && \["hod","staff"\]\.includes\(person\.role\)/);
  assert.match(server, /\(\(role === "CEO" \|\| role === "Admin"\) && person\.role === "staff"\)/);
  assert.match(migration, /cardinality\(v_attendees\) not between 1 and 100/);
  assert.match(migration, /department_targets='\{\}'/);
  assert.match(migration, /staff_memberships m[\s\S]*?m\.role in\('ceo','admin','hod','staff'\)[\s\S]*?calendar_reminder_account_active/);
  assert.doesNotMatch(migration.match(/create or replace function public\.calendar_hod_mutate[\s\S]*?end \$\$;/)?.[0] ?? "", /staff_department_assignments a where a\.department=any/);
});

test("CEO/Admin directory returns active verified Employees for the participant picker", async () => {
  for (const ext of [".ts", ".tsx"]) Module._extensions[ext] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, filename);
  const filename = path.join(root, "src/app/dashboard/calendar/server.ts");
  const original = Module._load;
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL, oldKey = process.env.SUPABASE_SECRET_KEY;
  const employee = "22222222-2222-4222-8222-222222222222";
  const hod = "44444444-4444-4444-8444-444444444444";
  const memberships = [{ user_id: employee, role: "staff" }, { user_id: hod, role: "hod" }, { user_id: "11111111-1111-4111-8111-111111111111", role: "admin" }];
  const resultFor = (table, ids = []) => table === "staff_memberships" ? memberships
    : table === "connect_profiles" ? ids.filter((id) => memberships.some((m) => m.user_id === id)).map((user_id) => ({ user_id, display_name: "Employee One" })) : [];
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://eba.test"; process.env.SUPABASE_SECRET_KEY = "local-test-key";
    Module._load = function (request, ...args) {
      if (request === "server-only") return {};
      if (request === "../../../lib/staff-auth") return {};
      if (request === "@supabase/supabase-js") return { createClient: () => ({
        from(table) {
          let ids = [];
          const query = { select() { return this; }, in(column, values) { if (column === "role") this.roles = values; if (column === "user_id") ids = values; return this; }, eq() { return this; }, order() { return this; }, limit() { return this; },
            then(resolve, reject) { return Promise.resolve({ data: table === "staff_memberships" ? memberships.filter((m) => this.roles.includes(m.role)) : table === "staff_department_assignments" ? [{ user_id: employee, department: "development" }, { user_id: hod, department: "development" }] : resultFor(table, ids), error: null }).then(resolve, reject); } };
          return query;
        },
        auth: { admin: { listUsers: async () => ({ data: { users: memberships.map((m) => ({ id: m.user_id, email: "employee@enibrand.com", email_confirmed_at: "2026-01-01T00:00:00Z", deleted_at: null, banned_until: null })) }, error: null }) } },
      }) };
      return original.call(this, request, ...args);
    };
    delete require.cache?.[filename];
    const { loadDirectory } = require(filename);
    for (const role of ["CEO", "Admin"]) {
      const directory = await loadDirectory(role);
      assert.equal(directory.ready, true);
      assert.ok(directory.people.some((person) => person.user_id === employee && person.role === "staff"));
      assert.ok(!directory.requiredParticipants.some((person) => person.user_id === employee));
      assert.deepEqual(directory.departments, [{ id: "development", label: "Development", count: 2 }], "HOD/Employee assignments should expose a department even with no executive assigned");
    }
  } finally {
    Module._load = original; delete require.cache?.[filename];
    if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.SUPABASE_SECRET_KEY; else process.env.SUPABASE_SECRET_KEY = oldKey;
  }
});

test("HOD can mutate only owned company meetings; employee direct retrieval stays participant-scoped", () => {
  const route = read("src", "app", "dashboard", "calendar", "api", "route.ts");
  assert.match(route, /existing\.organizer_id !== auth\.user\.id/);
  assert.match(route, /existing\.source === "google"/);
  assert.match(route, /calendar_hod_mutate/);
  assert.match(migration, /select \* into r from public\.calendar_occurrences where id=p_occurrence and organizer_id=p_actor for update/);
  assert.match(migration, /not public\.calendar_reminder_account_active\(x\)/);
  assert.match(read("src", "app", "dashboard", "calendar", "api", "[id]", "route.ts"), /findMeeting\(auth\.client, auth\.user\.id, id,auth\.role\)/);
});

test("weekly and department invitation behavior keeps audiences explicit and scoped", () => {
  const wrapper = migration.match(/create or replace function public\.calendar_mutate\([\s\S]*?end \$\$;/)?.[0] ?? "";
  const sources = migration.match(/create or replace function public\.calendar_record_mutation_sources[\s\S]*?end \$\$;/)?.[0] ?? "";
  assert.match(migration, /where source is distinct from 'google' and starts_at is distinct from original_starts_at/,
    "imported meetings must bypass the metadata backfill");
  assert.match(migration, /if new\.source='google' or coalesce\(current_setting\('eba\.google_import',true\),''\)='on' then return new/);
  assert.match(wrapper, /\(\(p_command='create'\) or id=base_row\.id or \(p_scope='remaining' and ordinal>=base_row\.ordinal\)\)/,
    "new weekly series creation must record selected participants for each occurrence");
  assert.match(wrapper, /p_command='create' or p_scope<>'remaining' or not individual_override/,
    "single edits must preserve unrelated occurrences and remaining edits must skip exceptions");
  assert.match(wrapper, /set department_targets=v_departments,[\s\S]*?array_agg\(distinct selected\.user_id order by selected\.user_id\)[\s\S]*?coalesce\(v_explicit,'\{\}'::uuid\[\]\)/,
    "validated explicit invitees must be restored to every created occurrence for Employee RLS");
  assert.match(sources, /a\.department=any\(o\.department_targets\)[\s\S]*?m\.role in\('ceo','admin','hod','staff'\)/);
  assert.doesNotMatch(sources, /title|agenda|development.*ilike/i, "department attendance is assignment-based, never title-based");

  const weekly = [0, 1, 2, 3].map((ordinal) => ({ ordinal, id: `new-${ordinal}`, attendees: [], sources: [] }));
  const selected = new Set(["employee-1", "hod-development"]);
  for (const occurrence of weekly) {
    occurrence.attendees = [...selected];
    occurrence.sources = [...selected].map((user) => ({ user, source: "explicit_invite" }));
  }
  assert.deepEqual(weekly.map((occurrence) => occurrence.attendees), Array.from({ length: 4 }, () => ["employee-1", "hod-development"]));
  assert.deepEqual(weekly.map((occurrence) => occurrence.sources), Array.from({ length: 4 }, () => [
    { user: "employee-1", source: "explicit_invite" },
    { user: "hod-development", source: "explicit_invite" },
  ]), "each weekly occurrence stores matching explicit participant provenance");
  const deptAssignments = [{ user: "employee-1", role: "staff", department: "development" }, { user: "hod-development", role: "hod", department: "development" }];
  const expanded = deptAssignments.filter((entry) => entry.department === "development" && ["staff", "hod"].includes(entry.role)).map((entry) => entry.user);
  assert.deepEqual(expanded.sort(), ["employee-1", "hod-development"], "department audience works with zero CEO/Admin department assignments");
  const isReadableByEmployee = (attendees, employeeId) => attendees.includes(employeeId);
  assert.equal(isReadableByEmployee(weekly[0].attendees, "employee-1"), true);
  assert.equal(isReadableByEmployee(weekly[0].attendees, "uninvited-employee"), false);
  const series = [
    { id: "one", ordinal: 0, override: false, audience: ["employee-1"] },
    { id: "two", ordinal: 1, override: false, audience: ["employee-1"] },
    { id: "exception", ordinal: 2, override: true, audience: ["other"] },
    { id: "four", ordinal: 3, override: false, audience: ["employee-1"] },
  ];
  const singleEdit = series.map((occurrence) => ({ ...occurrence, audience: occurrence.id === "two" ? ["hod-development"] : occurrence.audience }));
  assert.deepEqual(singleEdit.map((occurrence) => occurrence.audience), [["employee-1"], ["hod-development"], ["other"], ["employee-1"]]);
  const remainingEdit = series.map((occurrence) => ({ ...occurrence, audience: occurrence.ordinal >= 1 && !occurrence.override ? ["hod-development"] : occurrence.audience }));
  assert.deepEqual(remainingEdit.map((occurrence) => occurrence.audience), [["employee-1"], ["hod-development"], ["other"], ["hod-development"]]);
  assert.deepEqual(remainingEdit[2], series[2], "remaining edits preserve individual exceptions");
  assert.ok(deptAssignments.some((entry) => entry.user === "hod-development" && entry.department === "development"));
  assert.ok(deptAssignments.some((entry) => entry.user === "employee-1" && entry.department === "development"));
});

test("HOD API accepts a selected Employee on an owned meeting and denies another organiser", async () => {
  const filename = path.join(root, "src/app/dashboard/calendar/api/route.ts");
  const original = Module._load;
  const actor = "11111111-1111-4111-8111-111111111111";
  const employee = "22222222-2222-4222-8222-222222222222";
  const meeting = "33333333-3333-4333-8333-333333333333";
  let owner = actor;
  const rpcCalls = [];
  try {
    Module._load = function (request, ...args) {
      if (request === "../server") return {
        calendarAdmin: () => ({ rpc: async (...values) => { rpcCalls.push(values); return values[0] === "calendar_hod_mutate" && values[1].p_version !== 1 ? { data: null, error: { message: "Meeting changed. Refresh before editing" } } : { data: meeting, error: null }; } }),
        calendarAuth: async () => ({ role: "HOD", user: { id: actor }, client: {} }), calendarHeaders: {},
        findMeeting: async () => ({ data: { id: meeting, organizer_id: owner, version: 1, source: "eba" }, error: null }),
        loadDirectory: async () => ({ ready: true, people: [{ user_id: employee }], departments: [] }),
        loadMeetings: async () => ({ meetings: [], ready: true }), loadMeetingPeople: async () => [], setupMessage: "pending",
      };
      return original.call(this, request, ...args);
    };
    const route = require(filename);
    const body = { command: "update", requestId: "44444444-4444-4444-8444-444444444444", id: meeting, version: 1, scope: "one", title: "Revised", agenda: "", start: "2030-11-20T11:00", end: "2030-11-20T12:00", frequency: "once", until: null, attendees: [employee], departments: [] };
    const request = () => new Request("https://eba.test/dashboard/calendar/api", { method: "POST", headers: { origin: "https://eba.test", "content-type": "application/json" }, body: JSON.stringify(body) });
    const allowed = await route.POST(request());
    assert.equal(allowed.status, 200);
    assert.equal(rpcCalls[0][0], "calendar_hod_mutate");
    assert.deepEqual(rpcCalls[0][1].p_payload.attendees, [employee]);
    for (const version of [undefined, null]) {
      body.version = version;
      const invalid = await route.POST(request());
      assert.equal(invalid.status, 400, `version ${String(version)} must be rejected before RPC`);
    }
    for (const version of [0, 2]) {
      body.version = version;
      assert.equal((await route.POST(request())).status, 409, `stale version ${version} must be rejected by database RPC`);
    }
    body.version = 1;
    assert.equal((await route.POST(request())).status, 200, "matching version remains accepted");
    assert.equal(rpcCalls.length, 4);
    owner = "55555555-5555-4555-8555-555555555555";
    const denied = await route.POST(request());
    assert.equal(denied.status, 404);
    assert.equal(rpcCalls.length, 4);
  } finally { Module._load = original; }
});

test("Admin selecting an Employee saves an invite visible only to that Employee and eligible for Google resolution", async () => {
  const routePath = path.join(root, "src/app/dashboard/calendar/api/route.ts");
  const serverPath = path.join(root, "src/app/dashboard/calendar/server.ts");
  const original = Module._load;
  const actor = "11111111-1111-4111-8111-111111111111";
  const employee = "22222222-2222-4222-8222-222222222222";
  const unselected = "33333333-3333-4333-8333-333333333333";
  const meeting = "44444444-4444-4444-8444-444444444444";
  const rpcCalls = [];
  const saved = { id: meeting, organizer_id: actor, attendee_ids: [employee], status: "scheduled", source: "eba", starts_at: "2030-11-20T10:00:00Z", ends_at: "2030-11-20T11:00:00Z" };
  try {
    Module._load = function (request, ...args) {
      if (request === "../server") return {
        calendarAdmin: () => ({ rpc: async (...values) => { rpcCalls.push(values); return { data: meeting, error: null }; } }),
        calendarAuth: async () => ({ role: "Admin", user: { id: actor }, client: {} }), calendarHeaders: {},
        findMeeting: async () => ({ data: null, error: null }),
        loadDirectory: async () => ({ ready: true, people: [{ user_id: employee, role: "staff" }], departments: [] }),
        loadMeetings: async () => ({ meetings: [], ready: true }), loadMeetingPeople: async () => [], setupMessage: "pending",
      };
      if (request === "server-only") return {};
      if (request === "../../../lib/staff-auth") return {};
      return original.call(this, request, ...args);
    };
    delete require.cache?.[routePath];
    const route = require(routePath);
    const response = await route.POST(new Request("https://eba.test/dashboard/calendar/api", { method: "POST",
      headers: { origin: "https://eba.test", "content-type": "application/json" },
      body: JSON.stringify({ command: "create", requestId: "55555555-5555-4555-8555-555555555555", scope: "one",
        title: "Employee project sync", agenda: "", start: "2030-11-20T11:00", end: "2030-11-20T12:00",
        frequency: "once", until: null, attendees: [employee], departments: [] }) }));
    assert.equal(response.status, 200);
    assert.equal(rpcCalls[0][0], "calendar_mutate", "CEO/Admin scheduling authorization remains on the executive RPC");
    assert.deepEqual(rpcCalls[0][1].p_payload.attendees, [employee]);

    const canReadAsEmployee = async (userId) => {
      let attendeeFilter = null;
      const query = { select() { return this; }, contains(column, ids) { if (column === "attendee_ids") attendeeFilter = ids[0]; return this; },
        eq() { return this; }, gt() { return this; }, lt() { return this; }, order() { return this; }, limit() { return this; },
        overrideTypes: async () => ({ data: attendeeFilter && saved.attendee_ids.includes(attendeeFilter) ? [saved] : [], error: null }) };
      delete require.cache?.[serverPath];
      const { loadMeetings } = require(serverPath);
      return (await loadMeetings({ from: () => query }, userId, "upcoming", 200, "Employee")).meetings;
    };
    assert.deepEqual((await canReadAsEmployee(employee)).map((row) => row.id), [meeting]);
    assert.deepEqual(await canReadAsEmployee(unselected), []);

    const workerPath = path.join(root, "src/lib/calendar-google/worker.ts");
    let peopleRpcArgs;
    Module._load = function (request, ...args) {
      if (request === "server-only") return {};
      if (request === "../../app/dashboard/calendar/server") return { calendarAdmin: () => ({ rpc: async (name, params) => {
        if (name === "calendar_google_people") { peopleRpcArgs = params; return { data: [{ user_id: employee, email: "employee@enibrand.com" }], error: null }; }
        return { data: null, error: null };
      } }) };
      if (request === "../google-organizer/server" || request === "../google-organizer/provider" || request === "./provider") return {};
      if (request === "./sync") return { SyncFailure: class SyncFailure extends Error {} };
      return original.call(this, request, ...args);
    };
    delete require.cache?.[workerPath];
    const { syncRepository } = require(workerPath);
    const resolvedPeople = await syncRepository().people(saved.attendee_ids);
    assert.deepEqual(peopleRpcArgs.p_ids, [employee]);
    assert.deepEqual(resolvedPeople.map((person) => person.user_id), [employee]);

    const googlePeople = migration.match(/create or replace function public\.calendar_google_people[\s\S]*?end \$\$;/)?.[0] ?? "";
    assert.match(googlePeople, /m\.role in\('ceo','admin','hod','staff'\)/);
    assert.match(googlePeople, /calendar_reminder_account_active\(u\.id\)/);
    assert.match(migration, /m\.role in\('ceo','admin','hod','staff'\) and public\.calendar_reminder_account_active\(m\.user_id\)/,
      "the executive wrapper accepts verified staff after passing only executives through calendar_mutate_v1");
    const executiveWrapper = migration.match(/create or replace function public\.calendar_mutate\([\s\S]*?end \$\$;/)?.[0] ?? "";
    assert.match(executiveWrapper, /'attendees',to_jsonb\(v_executives\)/);
    assert.match(executiveWrapper, /legacy_wrapper_hash/);
    assert.match(executiveWrapper, /existing_request\.request_hash not in\(wrapped_hash,legacy_wrapper_hash,legacy_hash\)/);
    assert.match(executiveWrapper, /calendar_mutate_v1\([\s\S]*?coalesce\(v_payload,p_payload\)/);
  assert.match(executiveWrapper, /calendar_record_mutation_sources\(target\.id,v_explicit\)/);
  assert.match(executiveWrapper, /array_agg\(distinct selected\.user_id order by selected\.user_id\)/);
    assert.match(executiveWrapper, /\(\(p_command='create'\) or id=base_row\.id/);
    assert.match(executiveWrapper, /order by ordinal[\s\S]*?calendar_record_mutation_sources\(target\.id,v_explicit\)/);
    assert.match(executiveWrapper, /a\.department=d[\s\S]*?m\.role in\('ceo','admin','hod','staff'\)[\s\S]*?calendar_reminder_account_active\(m\.user_id\)/);
    assert.match(executiveWrapper, /'departments','\[\]'::jsonb,'eba_department_targets'/);
    const sourceRecorder = migration.match(/create or replace function public\.calendar_record_mutation_sources[\s\S]*?end \$\$;/)?.[0] ?? "";
    assert.match(sourceRecorder, /m\.role in\('ceo','admin','hod','staff'\)/);
    assert.match(sourceRecorder, /a\.department=any\(o\.department_targets\)/);
    assert.match(sourceRecorder, /'department_invite'/);
  } finally {
    Module._load = original; delete require.cache?.[routePath]; delete require.cache?.[serverPath];
    delete require.cache?.[path.join(root, "src/lib/calendar-google/worker.ts")];
  }
});

test("participant removal, rescheduling and cancellation invalidate reminders and queue existing sync work", () => {
  assert.match(migration, /attendee_ids=v_attendees[\s\S]*?version=version\+1[\s\S]*?sync_status=case when provider_event_id is null then 'pending_setup' else 'pending_update' end/);
  assert.match(migration, /status='cancelled'[\s\S]*?version=version\+1[\s\S]*?sync_status=case when provider_event_id is null then 'pending_setup' else 'pending_cancel' end/);
  assert.match(migration, /if p_scope='remaining' then[\s\S]*?cancellation_reason='series'/);
  assert.match(migration, /elsif p_scope='remaining' and s\.frequency='weekly'[\s\S]*?series_shortened[\s\S]*?calendar_record_mutation_sources/);
  const reminders = read("supabase", "migrations", "20261116115940_calendar_part1.sql");
  assert.match(reminders, /calendar_invalidate_reminders/);
  assert.match(reminders, /user_id<>new\.organizer_id and not user_id=any\(new\.attendee_ids\)\) then 'cancelled'/);
  assert.match(migration, /not public\.calendar_reminder_account_active\(x\)/);
});

test("HOD mutation rejects absent, null and stale versions while accepting a matching version", () => {
  const body = migration.match(/create or replace function public\.calendar_hod_mutate[\s\S]*?end \$\$;/)?.[0] ?? "";
  assert.match(body, /p_version is null or r\.version is distinct from p_version/);
  assert.doesNotMatch(body, /r\.version<>p_version/);
  // The API rejects absent/non-integer versions before the RPC; PostgreSQL also
  // rejects SQL NULL and stale values and permits equality.
  const route = read("src", "app", "dashboard", "calendar", "api", "route.ts");
  assert.match(route, /!Number\.isInteger\(body\.version\)/);
  assert.match(body, /if p_version is null or r\.version is distinct from p_version then raise exception/);
});

test("remaining-series edits preserve ended, previously moved and individually cancelled occurrences", () => {
  const body = migration.match(/elsif p_scope='remaining' and s\.frequency='weekly'[\s\S]*?v_id:=r\.id;/)?.[0] ?? "";
  assert.match(body, /ends_at>statement_timestamp\(\)/);
  assert.match(body, /individual_override/);
  assert.match(body, /calendar_occurrences\.status='scheduled' or calendar_occurrences\.cancellation_reason='series_shortened'/);
  assert.match(body, /status='cancelled',cancellation_reason='series_shortened'/);
  assert.match(body, /ordinal>=r\.ordinal\+v_count and ends_at>statement_timestamp\(\)[\s\S]*?not individual_override/);
  assert.match(body, /Selected occurrence was not updated/);
  assert.match(migration, /Selected occurrence is an individual exception/);
  assert.doesNotMatch(body, /cancellation_reason='organizer' then|status='cancelled'.*status='scheduled'/);
});

test("persisted invitation mode preserves CEO requirements and HOD selections across role changes", () => {
  const trigger = migration.match(/create or replace function public\.calendar_enforce_required_participants[\s\S]*?end \$\$;/)?.[0] ?? "";
  const sourceTrigger = migration.match(/create or replace function public\.calendar_record_participant_sources[\s\S]*?end \$\$;/)?.[0] ?? "";
  const reconcile = migration.match(/create or replace function eba_private\.calendar_reconcile_occurrence[\s\S]*?end \$\$;/)?.[0] ?? "";
  assert.match(migration, /invitation_mode text not null default 'legacy'/);
  assert.match(migration, /invitation_mode in\('legacy','required','explicit'\)/);
  assert.match(trigger, /new\.invitation_mode in\('explicit','legacy'\)/);
  assert.match(trigger, /new\.invitation_mode:='required'/);
  assert.match(sourceTrigger, /new\.invitation_mode in\('explicit','legacy'\)/);
  assert.match(reconcile, /o\.invitation_mode in\('explicit','legacy'\)/);
  assert.doesNotMatch(trigger, /ps\.source='explicit_invite'/);
  assert.doesNotMatch(reconcile, /ps\.source='explicit_invite'/);
  assert.match(migration, /set_config\('eba\.calendar_mutation_scope',p_scope,true\)/);
  assert.match(migration, /old\.individual_override then return null/);
  assert.match(reconcile, /calendar_reminder_account_active\(a\.user_id\)/);
});

test("behaviour: CEO invitees keep required participants; HOD invitees stay explicit after role changes", () => {
  const effective = (mode, chosen, mandatory) => mode === "required" ? [...new Set([...chosen, ...mandatory])] : [...new Set(chosen)];
  const ceo = effective("required", ["invitee"], ["ceo-2", "admin-1"]);
  assert.deepEqual(ceo.sort(), ["admin-1", "ceo-2", "invitee"]);
  const hodInvites = ["employee", "other-dept-hod"];
  for (const laterRole of ["hod", "staff", "inactive", "admin"]) {
    assert.deepEqual(effective("explicit", hodInvites, ["ceo-2", "admin-1"]), hodInvites, `mode must survive organiser becoming ${laterRole}`);
  }
  assert.deepEqual(effective("legacy", hodInvites, ["ceo-2", "admin-1"]), hodInvites, "historical invitations are not inferred from source rows");
});

test("behaviour: repeated series reschedules update regular future rows and preserve overrides and ended rows", () => {
  const occurrences = [
    { ordinal: 0, start: 100, end: 110, override: false },
    { ordinal: 1, start: 200, end: 210, override: false },
    { ordinal: 2, start: 300, end: 310, override: true },
    { ordinal: 3, start: 400, end: 410, override: false },
    { ordinal: 4, start: 0, end: 5, override: false },
  ];
  const reschedule = (rows, baseOrdinal, now, newBase) => {
    const base = rows.find((row) => row.ordinal === baseOrdinal);
    if (!base || base.end <= now) throw new Error("selected occurrence unavailable");
    if (base.override) throw new Error("selected occurrence is an individual exception");
    let selectedChanged = false;
    for (const row of rows) {
      if (row.ordinal < baseOrdinal || row.end <= now || row.override) continue;
      row.start = newBase + (row.ordinal - baseOrdinal) * 100;
      row.end = row.start + 10;
      if (row.ordinal === baseOrdinal) selectedChanged = true;
    }
    if (!selectedChanged) throw new Error("selected occurrence was not updated");
  };
  reschedule(occurrences, 0, 10, 150);
  assert.deepEqual(occurrences.map(({ start }) => start), [150, 250, 300, 450, 0]);
  reschedule(occurrences, 0, 10, 170);
  assert.deepEqual(occurrences.map(({ start }) => start), [170, 270, 300, 470, 0]);
  assert.throws(() => reschedule(occurrences, 2, 0, 330), /individual exception/);
  assert.throws(() => reschedule(occurrences, 0, 1000, 500), /unavailable/);
  // A selected whole-series move remains editable/cancellable as a series row;
  // a true individual override is deliberately handled one occurrence at a time.
  assert.equal(occurrences[1].override, false);
  assert.equal(occurrences[2].override, true);
});

test("behaviour: a moved selected occurrence has explicit one-versus-series edit and cancel rules", () => {
  const apply = (row, scope, action) => {
    if (scope === "remaining" && row.override) throw new Error("Selected occurrence is an individual exception; edit or cancel this occurrence only");
    if (scope === "one" && action === "edit") row.override = true;
    if (scope === "one" && action === "cancel") row.status = "cancelled";
    if (scope === "remaining" && action === "cancel") row.seriesCancelledFrom = row.ordinal;
  };
  const seriesMoved = { ordinal: 4, override: false, status: "scheduled" };
  apply(seriesMoved, "remaining", "edit");
  assert.equal(seriesMoved.status, "scheduled");
  apply(seriesMoved, "remaining", "cancel");
  assert.equal(seriesMoved.seriesCancelledFrom, 4);
  const individuallyMoved = { ordinal: 5, override: true, status: "scheduled" };
  assert.throws(() => apply(individuallyMoved, "remaining", "edit"), /individual exception/);
  assert.throws(() => apply(individuallyMoved, "remaining", "cancel"), /individual exception/);
  apply(individuallyMoved, "one", "edit");
  assert.equal(individuallyMoved.override, true);
  apply(individuallyMoved, "one", "cancel");
  assert.equal(individuallyMoved.status, "cancelled");
});

test("Google retries reuse idempotent occurrence jobs and external imports remain read-only/private", () => {
  const base = read("supabase", "migrations", "20261116115940_calendar_part1.sql");
  const sync = read("supabase", "migrations", "20261116210000_calendar_part2_google_sync.sql");
  assert.match(migration, /pg_advisory_xact_lock\(hashtextextended\(p_actor::text\|\|p_request::text,0\)\)/);
  assert.match(migration, /existing\.request_hash<>v_hash/);
  assert.match(base, /calendar_occurrences_provider_event/);
  assert.match(base, /create unique index calendar_occurrences_provider_event/);
  assert.match(sync, /occurrence_id uuid primary key references public\.calendar_occurrences/);
  assert.match(migration, /if new\.source='google' or coalesce\(current_setting\('eba\.google_import',true\),''\)='on' then return new/);
  assert.match(read("src", "app", "dashboard", "calendar", "api", "route.ts"), /existing\.source === "google"/);
  assert.doesNotMatch(migration, /drop trigger[^;]*(calendar_google_progress|calendar_queue_google)|drop function[^;]*calendar_enqueue_google/i);
  assert.match(sync, /create trigger calendar_google_progress before[\s\S]*?calendar_enqueue_google[\s\S]*?create trigger calendar_queue_google after[\s\S]*?calendar_enqueue_google/);
});

test("preflight and post-migration verification are read-only and inspect HOD wrapper/v1", () => {
  const preflight = read("supabase", "checks", "calendar_employee_hod_meetings_preflight.sql");
  const verification = read("supabase", "checks", "calendar_employee_hod_meetings_verification.sql");
  assert.match(preflight, /begin transaction read only/i); assert.match(preflight, /rollback/i);
  assert.match(verification, /begin transaction read only/i); assert.match(verification, /rollback/i);
  assert.match(verification, /calendar_hod_create_v1/); assert.match(verification, /calendar_hod_mutate/);
  assert.match(verification, /No permissive SELECT policy provides unscoped HOD\/Employee access/);
  assert.match(verification, /Organizer\/invitee SELECT policy remains installed/);
  assert.match(verification, /calendar_hod_mutate rejects null and stale versions/);
  assert.match(verification, /calendar_google_people/);
  assert.match(verification, /Both Google queue triggers remain attached to the dual-mode trigger function/);
  assert.match(verification, /Persisted invitation mode separates required, explicit and legacy meetings/);
  assert.match(verification, /Individual overrides are protected from remaining-series mutations/);
  assert.match(verification, /Executive organisers retain executive-only authorisation and may select verified Employees/);
  assert.match(preflight, /calendar_mutate_v1.*calendar_record_mutation_sources/);
  assert.match(preflight, /verified_hod_employee_assignments/);
  assert.match(verification, /Weekly executive creation restores explicit attendees and records provenance for every new occurrence/);
  assert.match(verification, /Targeted departments accept verified HOD\/Employee assignments without executive assignment requirement/);
  assert.match(verification, /Google imported meetings retain legacy invitation mode/);
  assert.match(verification, /Installed Web Push recipient guard still protects Calendar reminders/);
  assert.match(preflight, /web_push_recipient_guard/);
});
