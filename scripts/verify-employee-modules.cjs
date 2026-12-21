/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");

test("Employee navigation exposes the confirmed order and Approvals retains own Requests scope", () => {
  const navigation = read("src", "app", "dashboard", "navigation.tsx");
  const page = read("src", "app", "dashboard", "approvals", "page.tsx");
  const requests = read("src", "app", "dashboard", "requests", "page.tsx");
  assert.match(navigation, /\["overview", "announcements", "projects", "approvals", "connect", "clients", "insights", "games", "settings"\]/);
  assert.match(navigation, /key: "insights", label: "Recognition"/);
  assert.match(navigation, /key === "calendar" && employeeCalendarAvailable/);
  assert.match(page, /access\.role === "Employee"[\s\S]*?redirect\("\/dashboard\/requests" \+ request\)/);
  assert.match(requests, /requireEmployeeDashboardAccess\(\)/);
  assert.match(requests, /\.eq\("requester_id",\s*user\.id\)/);
  assert.match(requests, /section="approvals"/);
  assert.match(read("src", "app", "dashboard", "requests", "attachments", "[id]", "route.ts"), /requireEmployeeDashboardAccess\(\)/);
});

test("Approval decisions notify only the eligible requester and are idempotent", () => {
  const migration = read("supabase", "migrations", "20261217000500_employee_approval_decision_notifications.sql");
  const notifications = read("src", "app", "dashboard", "notifications", "data.ts");
  assert.match(migration, /old\.status='pending' and new\.status in \('approved','rejected','changes_requested'\)/);
  assert.match(migration, /values\(new\.requester_id,new\.id\)[\s\S]*?on conflict\(recipient_id,approval_id\) do nothing/);
  assert.match(migration, /Employees read own approval decision alerts[\s\S]*?r\.requester_id=\(select auth\.uid\(\)\)[\s\S]*?employee_request_member/);
  assert.match(migration, /Employees mark own approval decision alerts read[\s\S]*?read_at is not null/);
  assert.match(notifications, /approval_requests"\)\.select\("id,title,status,requester_id,assigned_reviewer_id"\)\.in\("id", approvalIds\)/);
  assert.match(notifications, /role === "Employee" \? "\/dashboard\/requests" : "\/dashboard\/approvals"/);
  assert.match(notifications, /Request approved/);
});

test("Connect Employee requests pass through shared active-membership checks at every server route", () => {
  const migration = read("supabase", "migrations", "20261217000600_employee_connect_access.sql");
  assert.match(migration, /m\.role in\('ceo','admin','hod','staff'\)/);
  assert.match(migration, /u\.email_confirmed_at is not null[\s\S]*?u\.deleted_at is null[\s\S]*?u\.banned_until/);
  assert.match(migration, /create or replace function public\.games_access/);
  for (const file of ["page.tsx", "actions.ts", "events/route.ts", "history/route.ts", "attachments/route.ts", "attachments/[id]/route.ts", "audio/[id]/route.ts"]) {
    const full = path.join(root, "src", "app", "dashboard", "connect", file);
    const source = fs.readFileSync(full, "utf8");
    assert.match(source, /requireOverviewAccess\(\)/, file);
    assert.doesNotMatch(source, /requireHodDashboardAccess/);
  }
});

test("Employee announcement recipient scope does not grant management access", () => {
  const migration = read("supabase", "migrations", "20261217000800_employee_announcements.sql");
  const page = read("src", "app", "dashboard", "announcements", "page.tsx");
  const action = read("src", "app", "dashboard", "announcements", "actions.ts");
  assert.match(migration, /m\.role='staff' and m\.status='active'/);
  assert.match(migration, /r\.audience_type='company' or exists[\s\S]*?staff_department_assignments/);
  assert.match(page, /role==="Employee"[\s\S]*?announcement_history/);
  assert.match(action, /requireDashboardAccess\(\)/);
  const preflight = read("supabase", "checks", "employee_announcements_preflight.sql");
  assert.match(preflight, /employee_gate_installed/);
  assert.match(preflight, /recipient_helper_admits_employees/);
  assert.match(preflight, /history_uses_recipient_scope/);
});

test("Employee Overview reuses Games and displays only the published Employee of the Month result", () => {
  const page = read("src", "app", "dashboard", "page.tsx");
  const recognition = read("src", "app", "dashboard", "overview-recognition.tsx");
  const migration = read("supabase", "migrations", "20261217001100_employee_month_result_visibility.sql");
  assert.match(page, /<GamesOverview \/>[\s\S]*?<OverviewRecognition/);
  assert.doesNotMatch(recognition, /teamwork_month|most_improved_month/);
  assert.match(page, /const types = \["employee_month"\]/);
  assert.match(migration, /award_type='employee_month' and published_at is not null/);
  assert.doesNotMatch(page, /EmployeeMonthVoteCard|Employee of the Month nominations|Voting is not available yet/);
  const insights = read("src", "app", "dashboard", "insights", "page.tsx");
  assert.match(insights, /requireOverviewAccess\(\)/);
  assert.match(insights, /period === current \? <EmployeeMonthVoteCard \/>/);
  assert.match(insights, /employeeView=\{!management\}/);
  assert.match(insights, /management \? client\.from\("period_recognition_nominations"\)/);
  assert.match(insights, /management \? client\.rpc\("period_recognition_employee_month_vote_totals"/);
  assert.match(insights, /<PublishedWinner result=\{result\}/);
  assert.match(insights, /period_recognition_employee_month_vote_totals/);
  assert.match(read("src", "app", "dashboard", "insights", "employee-month-vote-card.tsx"), /fetch\("\/dashboard\/insights\/employee-month-ballot"/);
});

test("Employee Games keeps server validation, invitation rules and Admin-only scheduling", () => {
  const migration = read("supabase", "migrations", "20261217000700_employee_games_access.sql");
  const server = read("src", "app", "dashboard", "games", "server.ts");
  const api = read("src", "app", "dashboard", "games", "api", "route.ts");
  const room = read("src", "app", "dashboard", "games", "api", "[id]", "route.ts");
  assert.match(server, /getEmployeeDashboardAccess\(client, data\.user\)/);
  assert.match(migration, /connect_is_active\(p_actor\)/);
  assert.match(migration, /connect_is_active\(v_target\)/);
  assert.match(migration, /m\.role<>'hod' or eba_private\.hod_dashboard_member/);
  assert.doesNotMatch(migration, /staff_department_assignments/);
  assert.match(migration, /games_commit[\s\S]*connect_is_active/);
  assert.match(api, /auth\.role !== "Admin"/);
  assert.match(room, /games_commit/);
});

test("Calendar and Settings retain existing Employee protections and own-account flows", () => {
  const calendar = read("supabase", "migrations", "20261216000200_calendar_employee_hod_meetings.sql");
  const api = read("src", "app", "dashboard", "calendar", "api", "route.ts");
  assert.match(calendar, /Active Employees read explicit invitations[\s\S]*any\(attendee_ids\)/);
  assert.match(calendar, /calendar_reminder_account_active\(x\)/);
  assert.match(api, /auth\.role === "Employee"\) return Response\.json\(\{error:"Employee accounts can view only meetings/);
  const settings = read("src", "app", "dashboard", "settings", "page.tsx");
  assert.match(settings, /const canManageWorkspace = role === "Admin" \|\| role === "CEO"/);
  assert.match(settings, /const sections = canManageWorkspace \? \[\.\.\.personalSections, "integrations", "staff"\] as SettingsSection\[\] : personalSections/);
  assert.match(settings, /section === "profile" && <AccountProfileForm \/>/);
  assert.match(settings, /section === "security" && <AccountPasswordForm \/>/);
  assert.match(settings, /section === "staff" && canManageWorkspace && <StaffAccessCard/);
  assert.match(read("src", "app", "dashboard", "settings", "staff-access-card.tsx"), /Staff access/);
});
