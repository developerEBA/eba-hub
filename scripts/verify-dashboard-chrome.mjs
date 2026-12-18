import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText, filename);
const stateModule = require(path.join(root, "src/app/dashboard/dashboard-sidebar-state.ts"));

test("sidebar toggles on desktop and mobile and closes after mobile navigation", () => {
  const { toggleDashboardSidebar, closeDashboardSidebar } = stateModule;
  assert.deepEqual(toggleDashboardSidebar({ collapsed: false, mobileOpen: false }, false), { collapsed: true, mobileOpen: false });
  assert.deepEqual(toggleDashboardSidebar({ collapsed: true, mobileOpen: false }, false), { collapsed: false, mobileOpen: false });
  assert.deepEqual(toggleDashboardSidebar({ collapsed: false, mobileOpen: false }, true), { collapsed: false, mobileOpen: true });
  assert.deepEqual(closeDashboardSidebar({ collapsed: false, mobileOpen: true }, true), { collapsed: false, mobileOpen: false });
});

test("shared sidebar puts branding controls and account controls in the rail", () => {
  const frame = fs.readFileSync(path.join(root, "src/app/dashboard/dashboard-frame.tsx"), "utf8");
  const shell = fs.readFileSync(path.join(root, "src/app/dashboard/dashboard-shell.tsx"), "utf8");
  const logout = fs.readFileSync(path.join(root, "src/app/dashboard/logout-control.tsx"), "utf8");
  const css = fs.readFileSync(path.join(root, "src/app/dashboard/dashboard.css"), "utf8");
  assert.match(frame, /aria-expanded=\{expanded\}/);
  assert.match(frame, /aria-controls="dashboard-sidebar"/);
  assert.match(frame, /aria-label=\{mobile \? "Close dashboard navigation"/);
  assert.match(frame, /event\.key !== "Escape"/);
  assert.match(frame, /onClick=\{\(\) => closeMobile\(true\)\}/);
  assert.match(frame, /aria-label="Dashboard navigation"/);
  assert.match(frame, /aria-modal=\{mobile && sidebar\.mobileOpen \? true : undefined\}/);
  assert.match(frame, /workspace\.inert = true/);
  assert.match(frame, /document\.activeElement === first/);
  assert.match(frame, /data-tooltip=\{sidebar\.collapsed && !mobile \? label : undefined\}/);
  assert.match(frame, /className="eba-dashboard__sidebar-account"/);
  assert.match(frame, /className="eba-dashboard__brand-toggle-logo" aria-hidden="true">E/);
  assert.equal((frame.match(/className="eba-dashboard__brand-toggle"/g) ?? []).length, 1);
  assert.match(shell, /className="eba-dashboard__wordmark eba-dashboard__wordmark--sidebar" src="\/images\/eba-hub-wordmark\.webp" alt="EBA Hub" width=\{480\} height=\{182\}/);
  assert.match(shell, /sidebarAccount=\{<DashboardAccount role=\{role\} actor=/);
  assert.match(logout, /className="eba-dashboard__logout"[^>]*aria-label="Sign out"/);
  assert.match(shell, /account=\{<NotificationBell role=\{role\} unreadMessageCount=\{unreadMessageCount\} actor=/);
  assert.match(frame, /data-mobile-open/);
  assert.match(css, /grid-template-columns:var\(--dashboard-sidebar-expanded\) minmax\(0,1fr\)/);
  assert.match(css, /grid-template-columns:var\(--dashboard-sidebar-collapsed\) minmax\(0,1fr\)/);
  assert.match(css, /\.eba-dashboard__sidebar nav \{[\s\S]*?overflow-y:auto/);
  assert.match(css, /\.eba-dashboard\[data-sidebar-collapsed\] \.eba-dashboard__brand-toggle:hover \.eba-dashboard__brand-toggle-logo/);
  assert.match(css, /\.eba-dashboard\[data-sidebar-collapsed\] \.eba-dashboard__brand-toggle:hover svg/);
  assert.match(css, /\.eba-dashboard\[data-sidebar-collapsed\] \.eba-dashboard__brand-toggle-logo \{ opacity:1/);
  assert.match(css, /\.eba-dashboard\[data-sidebar-collapsed\] \.eba-dashboard__brand-toggle svg \{ opacity:0/);
  assert.match(css, /\.eba-dashboard\[data-sidebar-collapsed\] \.eba-dashboard__brand-toggle:hover \.eba-dashboard__brand-toggle-logo,\s*\.eba-dashboard\[data-sidebar-collapsed\] \.eba-dashboard__brand-toggle:focus-visible \.eba-dashboard__brand-toggle-logo \{ opacity:0/);
  assert.match(css, /\.eba-dashboard\[data-sidebar-collapsed\] \.eba-dashboard__brand-toggle:hover svg,\s*\.eba-dashboard\[data-sidebar-collapsed\] \.eba-dashboard__brand-toggle:focus-visible svg \{ opacity:1/);
  assert.match(css, /\.eba-dashboard__brand-toggle \{[\s\S]*?width:2\.5rem;[\s\S]*?height:2\.5rem;[\s\S]*?border:0;/);
  assert.match(css, /\.eba-dashboard__sidebar-account[\s\S]*?margin-top:auto/);
  assert.match(css, /overflow-x:clip/);
  assert.match(css, /data-mobile-open[^\n]*\.eba-dashboard__sidebar/);
  assert.match(css, /\.eba-dashboard__sidebar-overlay/);
  assert.match(css, /\.eba-dashboard\[data-sidebar-collapsed\] \.eba-dashboard__nav-label/);
});

test("shared dashboard restores the top bar and keeps notification access there", () => {
  const frame = fs.readFileSync(path.join(root, "src/app/dashboard/dashboard-frame.tsx"), "utf8");
  const bell = fs.readFileSync(path.join(root, "src/app/dashboard/notifications/bell.tsx"), "utf8");
  const bellClient = fs.readFileSync(path.join(root, "src/app/dashboard/notifications/bell-client.tsx"), "utf8");
  const css = fs.readFileSync(path.join(root, "src/app/dashboard/dashboard.css"), "utf8");
  assert.match(frame, /className="eba-dashboard__masthead"/);
  assert.match(frame, /className="eba-dashboard__topbar"/);
  assert.match(frame, /className="eba-dashboard__account">\{account\}/);
  assert.doesNotMatch(frame, /eba-dashboard__heading-notifications|eba-dashboard__page-heading-actions/);
  assert.match(frame, /className="eba-dashboard__sidebar-account" aria-label="Account controls">\{sidebarAccount\}/);
  assert.match(frame, /className="eba-dashboard__mobile-menu-control">\{mobileMenuControl\}/);
  assert.match(frame, /className="eba-dashboard__overview-layout"/);
  assert.match(bell, /initialCount=\{rows\.count \?\? 0\}/);
  assert.match(bellClient, /aria-label=\{unreadCountError \? "Notifications, count unavailable" : `Notifications, \$\{count\} unread`\}/);
  assert.match(bellClient, /count > 99 \? "99\+" : count/);
  assert.match(css, /\.eba-dashboard__overview-layout \{ display:grid/);
  assert.match(css, /\.eba-dashboard__topbar \{/);
  assert.doesNotMatch(css, /eba-dashboard__heading-notifications|eba-dashboard__page-heading-actions/);
});

test("dashboard uses a phone drawer, a compact tablet rail, safe areas, and touch-sized controls", () => {
  const frame = fs.readFileSync(path.join(root, "src/app/dashboard/dashboard-frame.tsx"), "utf8");
  const css = fs.readFileSync(path.join(root, "src/app/dashboard/dashboard.css"), "utf8");
  const global = fs.readFileSync(path.join(root, "src/app/globals.css"), "utf8");
  const layout = fs.readFileSync(path.join(root, "src/app/layout.tsx"), "utf8");
  assert.match(frame, /matchMedia\("\(max-width: 44rem\)"\)/);
  assert.match(frame, /matchMedia\("\(min-width: 44\.01rem\) and \(max-width: 68rem\)"\)/);
  assert.match(css, /@media \(min-width:44\.01rem\) and \(max-width:68rem\)[\s\S]*?grid-template-columns:var\(--dashboard-sidebar-collapsed\)/);
  assert.match(css, /@media \(max-width:44rem\)[\s\S]*?data-mobile-open\] \.eba-dashboard__sidebar/);
  assert.match(css, /@media \(hover:none\)[\s\S]*?min-height:2\.75rem/);
  assert.match(css, /env\(safe-area-inset-top\)/);
  assert.match(global, /box-sizing: border-box/);
  assert.match(global, /eba-hub-office-mobile\.webp/);
  assert.match(layout, /viewportFit: "cover"/);
});

test("Announcements follows Overview and Employee Announcements use recipient access", () => {
  const navigation = fs.readFileSync(path.join(root, "src/app/dashboard/navigation.tsx"), "utf8");
  const order = [...navigation.matchAll(/key: "([a-z-]+)"/g)].map((match) => match[1]);
  assert.deepEqual(order.slice(0, 4), ["overview", "announcements", "projects", "approvals"]);
  assert.match(navigation, /if \(role === "Employee"\) return dashboardNavigation\.filter\(\(\{ key \}\) => \["overview", "announcements", "projects", "approvals", "connect", "clients", "insights", "games", "settings"\]/);
  assert.match(fs.readFileSync(path.join(root, "src/app/dashboard/announcements/page.tsx"), "utf8"), /role==="Employee"[\s\S]*?announcement_history/);
});

test("all role Overview implementations omit Quick Actions", () => {
  const overview = fs.readFileSync(path.join(root, "src/app/dashboard/page.tsx"), "utf8");
  assert.doesNotMatch(overview, /Quick Actions/);
});
