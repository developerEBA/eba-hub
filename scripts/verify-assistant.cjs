/* eslint-disable @typescript-eslint/no-require-imports*/
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");

test("same floating read-only helper is mounted in the shared shell for every role", () => {
  const shell = read("src", "app", "dashboard", "dashboard-shell.tsx");
  const ui = read("src", "app", "dashboard", "assistant", "assistant.tsx");
  assert.match(shell, /<EbaAssistant role=\{role\} userId=\{userId\} section=\{section\} employeeCalendarAvailable=\{employeeCalendarAvailable\}\/\>/);
  assert.match(shell, /<AnnouncementPrompt\s*\/>/);
  assert.match(ui, /aria-label="EBA Assistant"/);
  assert.match(ui, /data-announcement-block/);
  assert.match(ui, /node\.showModal\(\)/);
  assert.match(ui, /onCancel/);
  assert.match(ui, /requestAnimationFrame\(\(\) => launcher\.current\?\.focus\(\)\)/);
  assert.match(ui, /Quick workspace guidance · read-only/);
  assert.match(ui, /role: "CEO" \| "Admin" \| "HOD" \| "Employee"/);
  assert.match(ui, /className="eba-assistant-launcher"/);
  assert.match(ui, /data-section=\{section\}/);
  assert.match(ui, /preferredPosition = useRef/);
  assert.match(ui, /preferredPosition\.current = preferred/);
  assert.match(ui, /eba-assistant-robot-176\.webp/);
  assert.match(ui, /eba-assistant-position:\$\{userId/);
  assert.match(ui, /setPointerCapture/);
  assert.match(ui, /requestAnimationFrame/);
  assert.match(ui, /data-dragging/);
  assert.match(ui, /positionKey = userId \? `eba-assistant-position:\$\{userId\}` : null/);
  assert.match(ui, /section === "connect"[\s\S]*?\.eba-connect__compose-box/);
  assert.match(ui, /new MutationObserver\(reconcile\)/);
  assert.match(ui, /querySelectorAll<HTMLElement>\("\.eba-install"\)/);
  assert.match(ui, /next\.x - current\.x/);
  assert.match(ui, /window\.addEventListener\("resize", reconcile\)/);
  assert.match(ui, /window\.visualViewport\?\.addEventListener\("resize", reconcile\)/);
  assert.match(ui, /dragged\.current = false/);
  assert.match(ui, /onPointerMove=/);
  assert.match(ui, /aria-keyshortcuts=/);
  assert.match(ui, /Alt\+ArrowLeft/);
  assert.match(ui, /Reset position/);
  const styles = read("src", "app", "dashboard", "dashboard.css");
  assert.match(styles, /\.eba-assistant-launcher\s*\{[^}]*touch-action:\s*none/s);
  assert.match(styles, /\.eba-assistant-launcher\[data-dragging="true"\]\s*\{\s*animation:\s*none/s);
  assert.doesNotMatch(styles, /\[data-section="connect"\][^{}]*\.eba-assistant-launcher\s*\{[^}]*display:\s*none/s);
  assert.doesNotMatch(styles, /(?:connect[^{}]*\s)?\.eba-assistant-launcher\s*\{[^}]*opacity:\s*0;\s*pointer-events:\s*none/s);
  assert.match(styles, /\.eba-assistant-launcher\[data-section="connect"\]\s*\{[^}]*z-index:\s*4/s);
});

test("data endpoint checks active dashboard access and returns minimal uncached results", () => {
  const route = read("src", "app", "dashboard", "assistant", "api", "route.ts");
  assert.match(route, /createStaffClient\(\)/);
  assert.match(route, /client\.auth\.getUser\(\)/);
  assert.match(route, /getStaffRole\(client, data\.user\)/);
  assert.match(route, /getHodDashboardAccess\(client, data\.user\)/);
  assert.match(route, /getEmployeeDashboardAccess\(client, data\.user\)/);
  assert.match(route, /getEmployeeCalendarAccess\(client, data\.user\)/);
  assert.match(route, /Cache-Control": "private, no-store/);
  assert.match(route, /select\("id,title,request_type,department,submitted_at,status"/);
  assert.match(route, /loadMeetings\(client, data\.user\.id, "upcoming", 5, role\)/);
  assert.doesNotMatch(route, /service_role|SUPABASE_SECRET_KEY|agenda|join_url/);
});

test("Employee assistant only offers own Projects, own Requests and eligible invited meetings", () => {
  const route = read("src", "app", "dashboard", "assistant", "api", "route.ts");
  const ui = read("src", "app", "dashboard", "assistant", "assistant.tsx");
  assert.match(ui, /role === "Employee" \? <>[\s\S]*?load\("projects"\)[\s\S]*?load\("requests"\)/);
  assert.match(ui, /employeeCalendarAvailable && <button type="button" onClick=\{\(\) => void load\("meetings"\)\}/);
  assert.match(ui, /navigationForRole\(role, employeeCalendarAvailable\)/);
  assert.match(ui, /role !== "HOD" && role !== "Employee"/);
  assert.match(ui, /view === "approvals" && role !== "Employee"/);
  assert.match(ui, /view === "meetings" && \(role !== "Employee" \|\| employeeCalendarAvailable\)/);
  assert.match(route, /kind === "approvals"\)[\s\S]*?role === "Employee"[\s\S]*?status: 403/);
  assert.match(route, /client\.rpc\("employee_project_list"\)/);
  assert.match(route, /\.eq\("requester_id", data\.user\.id\)/);
  assert.match(route, /kind === "meetings"[\s\S]*?getEmployeeCalendarAccess/);
  assert.doesNotMatch(route, /admin\.from\(|service_role|SUPABASE_SECRET_KEY/);
  const employeeHelpStart = ui.indexOf('{role === "Employee" ? <ul className="eba-assistant__help">');
  const employeeHelpEnd = ui.indexOf(' : <ul className="eba-assistant__help">', employeeHelpStart);
  const employeeHelp = ui.slice(employeeHelpStart, employeeHelpEnd);
  assert.doesNotMatch(employeeHelp, /monthly recognition|reviews remain private|Only Admin can change staff access/);
});
