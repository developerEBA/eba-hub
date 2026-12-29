/* eslint-disable @typescript-eslint/no-require-imports*/
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript");
const root = path.resolve(__dirname, "..");
function source(file) {
  return fs.readFileSync(path.join(root, file), "utf8");
}
function load(file, mocks = {}) {
  const filename = path.join(root, file),
    js = ts.transpileModule(source(file), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText,
    mod = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${js}\n})`, {
    console,
    Date,
    Intl,
    URL,
    FormData,
    Request,
    Response,
    File,
  })(
    (name) =>
      Object.hasOwn(mocks, name)
        ? mocks[name]
        : name.startsWith(".")
          ? require(path.resolve(path.dirname(filename), name))
          : require(name),
    mod,
    mod.exports,
  );
  return mod.exports;
}

test("dashboard settings use role-scoped sections and shared theme tokens", () => {
  const page = source("src/app/dashboard/settings/page.tsx");
  const css = source("src/app/dashboard/settings/settings.css");
  const google = source("src/app/dashboard/settings/google-connection-card.tsx");
  assert.match(page, /requireOverviewAccess/);
  assert.match(page, /personalSections/);
  assert.match(page, /canManageWorkspace \? \[\.\.\.personalSections, "integrations", "staff"\]/);
  assert.match(page, /section === "security" && <AccountPasswordForm \/>/);
  assert.match(page, /section === "integrations" && canManageWorkspace/);
  assert.match(page, /section === "staff" && canManageWorkspace/);
  assert.match(page, /section === "notifications"/);
  assert.match(google, /Google Calendar &amp; Meet/);
  assert.match(google, /data-state=\{checking \? "checking" : status\?\.state/);
  assert.match(google, /timeStyle: "short", timeZone: "Africa\/Lagos"/);
  assert.match(google, /<summary>Recording requirements<\/summary>/);
  assert.match(google, /<summary>Required participants<\/summary>/);
  assert.match(google, /Disconnect the Google organizer account\?/);
  assert.match(google, />Refresh status<\/button>/);
  assert.doesNotMatch(google, /status\.diagnosticCode|missingVariables/);
  assert.match(css, /--settings-surface: var\(--eba-theme-panel\)/);
  assert.match(css, /\.eba-settings \.account-profile \{ background:var\(--settings-surface\); border-color:var\(--settings-border\); color:var\(--settings-text\); \}/);
  assert.match(css, /\.eba-settings \.account-profile :is\(input,select,textarea\) \{ background:var\(--eba-theme-input\)/);
  assert.match(css, /\[data-theme="dark"\] \.eba-settings \.account-profile__error \{ background:#512b27/);
  assert.match(page, /settings-group--notification-schedule/);
  assert.match(css, /\.eba-settings__nav \{[^}]*background: transparent;[^}]*border: 0/);
  assert.match(css, /\.eba-settings__nav a\[aria-current="page"\][^}]*color: #000/);
  assert.doesNotMatch(source("src/app/dashboard/dashboard.css").match(/\[data-theme="dark"\] \.eba-dashboard__main :is\(([^\n]+)/)?.[0] ?? "", /\.eba-settings/);
});

test("Active Employee/HOD accounts gain profile access while the dashboard role gate remains executive-only", async () => {
  const roles = { staff: "Employee", hod: "HOD", ceo: "CEO", admin: "Admin", inactive: null },
    client = { from: () => query };
  let current = "staff";
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: { role: current }, error: null }),
  };
  const { getActiveAccountRole, getStaffRole } = load("src/lib/staff-auth.ts", {
    "next/headers": {},
    "./supabase-client": {},
  });
  assert.equal(
    await getActiveAccountRole(client, { id: "u", email: "u@enibrand.com" }),
    "Employee",
  );
  current = "hod";
  assert.equal(await getActiveAccountRole(client, { id: "u", email: "u@enibrand.com" }), "HOD");
  for (const [role, label] of Object.entries(roles)) {
    current = role;
    assert.equal(await getActiveAccountRole(client, { id: "u", email: "u@enibrand.com" }), label);
  }
  assert.equal(await getActiveAccountRole(client, { id: "u", email: "u@other.com" }), null);
  current = "staff";
  assert.equal(
    await getStaffRole(client, { id: "u", email: "u@enibrand.com" }),
    null,
    "employees cannot pass the protected dashboard gate",
  );
  assert.match(source("src/app/dashboard/access.ts"), /getStaffRole/);
});

test("Employee sign-in requires verified company email; active roles route to dashboard and logout clears session", async () => {
  let role = "Employee",
    signedOut = false,
    confirmedAt = "confirmed";
  const client = {
    auth: {
      signInWithPassword: async () => ({
        data: { session: {}, user: { id: "fixture", email: "fixture@enibrand.com", email_confirmed_at: confirmedAt } },
        error: null,
      }),
    },
  };
  const action = load("src/app/sign-in/actions.ts", {
    "next/navigation": {
      redirect(url) {
        throw Object.assign(new Error(url), { location: url });
      },
    },
    "../../lib/connect-enrollment": { recordConnectSignIn: async () => {} },
    "../../lib/staff-auth": {
      createStaffClient: async () => client,
      getActiveAccountRole: async () => role,
      getEmployeeDashboardAccess: async () => role === "Employee" ? "Employee" : null,
      clearStaffSession: async () => {
        signedOut = true;
      },
    },
  });
  const form = new FormData();
  form.set("username", "fixture");
  form.set("password", "fixture-password");
  await assert.rejects(
    () => action.signInStaff(null, form),
    (error) => error.location === "/dashboard",
  );
  const employeeWithoutCalendarPrerequisite = load("src/app/sign-in/actions.ts", {
    "next/navigation": { redirect(url) { throw Object.assign(new Error(url), { location: url }); } },
    "../../lib/connect-enrollment": { recordConnectSignIn: async () => {} },
    "../../lib/staff-auth": { createStaffClient: async () => client, getActiveAccountRole: async () => "Employee", getEmployeeDashboardAccess: async () => null, clearStaffSession: async () => {} },
  });
  await assert.rejects(() => employeeWithoutCalendarPrerequisite.signInStaff(null, form), error => error.location === "/account/profile");
  assert.equal(signedOut, false);
  confirmedAt = null;
  assert.equal(await action.signInStaff(null, form), "Unable to sign in. Check your credentials and try again.");
  assert.equal(signedOut, true);
  confirmedAt = "confirmed";
  signedOut = false;
  role = "HOD";
  await assert.rejects(
    () => action.signInStaff(null, form),
    (error) => error.location === "/dashboard",
  );
  role = "CEO";
  await assert.rejects(
    () => action.signInStaff(null, form),
    (error) => error.location === "/dashboard",
  );
  assert.match(
    source("src/app/dashboard/access.ts"),
    /getStaffRole/,
    "the dashboard rechecks authorization for every role",
  );
  await assert.rejects(
    () => action.signOutStaff(),
    (error) => error.location === "/sign-in",
  );
  assert.equal(signedOut, true);
});

test("Profile HTTP handlers update only the authenticated account and require same-origin active access", async () => {
  const id = "12345678-1234-4234-8234-123456789abc",
    writes = [];
  let allowed = true,
    origin = true;
  const table = (name) => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({
          data:
            name === "connect_profiles"
              ? { display_name: "Current Name", avatar_url: null }
              : { name: "Current Name" },
          error: null,
        }),
      }),
    }),
    upsert: async (value) => {
      writes.push([name, value]);
      return { error: null };
    },
  });
  const admin = { from: table };
  const client = {
    auth: {
      updateUser: async (value) => {
        writes.push(["auth", value]);
        return { error: null };
      },
    },
  };
  const route = load("src/app/account/profile/api/route.ts", {
    "../../../../lib/account-profile/server": {
      accountActor: async () =>
        allowed
          ? {
              client,
              user: { id, email: "current@enibrand.com", user_metadata: {} },
              role: "Employee",
            }
          : null,
      accountHeaders: { "Cache-Control": "private, no-store" },
      profileAdmin: () => admin,
      profilePhotoPath: (user) => `/account/profile/photo/${user}`,
      validCompanyEmail: (value) =>
        typeof value === "string" && /^[^@]+@enibrand\.com$/i.test(value.trim()),
      validDisplayName: (value) =>
        typeof value === "string" && value.trim().length > 0 && value.trim().length <= 120,
    },
    "../../../../lib/staff-access/server": { trustedOrigin: () => origin },
  });
  const get = await route.GET();
  assert.equal(get.status, 200);
  assert.equal((await get.json()).email, "current@enibrand.com");
  const post = (body) =>
    route.POST(
      new Request("http://localhost:3000/account/profile/api", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
        body: JSON.stringify(body),
      }),
    );
  assert.equal((await post({ name: "Updated Name", email: "current@enibrand.com" })).status, 200);
  assert(
    writes.every(([, value]) => !value.user_id || value.user_id === id),
    "the request cannot choose another account",
  );
  assert.equal((await post({ name: "Attacker", email: "other@example.com" })).status, 400);
  origin = false;
  assert.equal((await post({ name: "Updated Name", email: "current@enibrand.com" })).status, 403);
  origin = true;
  allowed = false;
  assert.equal((await route.GET()).status, 403);
  assert.equal((await post({ name: "Updated Name", email: "current@enibrand.com" })).status, 403);
});

test("Uploaded profile photos stay in a private bucket behind authenticated server routes", () => {
  const migration = source("supabase/migrations/20261122100000_private_profile_photos.sql");
  assert.match(migration, /values \('hub-profile-photos','hub-profile-photos',false/);
  assert.doesNotMatch(migration, /public\s*=\s*true|create policy/i);
  assert.match(source("src/app/account/profile/photo/route.ts"), /actor\.user\.id\}\/avatar/);
  assert.match(source("src/app/account/profile/photo/[userId]/route.ts"), /accountActor\(\)/);
  assert.match(
    source("src/lib/account-profile/server.ts"),
    /Cache-Control/,
    "photo responses inherit private no-store headers from the shared helper",
  );
});

test("Overview has no rotating quote or Friday Game Night promotion; regular Games and Good Vibes remain", () => {
  const shell = source("src/app/dashboard/dashboard-shell.tsx");
  const lounge = source("src/app/dashboard/games/lounge.tsx");
  assert.doesNotMatch(shell, /OfficeQuote|office-quote/);
  assert.match(shell, /MessageOfTheDayEntry userId=\{userId\}/);
  assert.doesNotMatch(lounge, /Friday Game Night|Join Game Night|Schedule Game Night|lounge-night|lounge-schedule/);
  assert.match(lounge, /GameRoomClient/);
  assert.match(lounge, /Sudoku/);
  assert.match(lounge, /sessionId.*data\.sessions\.find/);
  assert.match(
    source("src/app/dashboard/notifications/notification-chime.tsx"),
    /linearRampToValueAtTime\(0?\.48/,
  );
  assert.match(
    source("src/app/dashboard/notifications/notification-chime.tsx"),
    /context\?\.state!=="running"/,
  );
  assert.match(source("src/app/dashboard/page.tsx"), /<OverviewRecognition/);
  assert.match(source("src/app/dashboard/page.tsx"), /<GamesOverview\s*\/>/);
});
