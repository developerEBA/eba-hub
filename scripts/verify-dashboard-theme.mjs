import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = fs.readFileSync(path.join(root, "src/app/dashboard/dashboard.css"), "utf8");
const recognition = fs.readFileSync(path.join(root, "src/app/dashboard/insights/insights.css"), "utf8");

function luminance(hex) {
  const channels = hex.slice(1).match(/.{2}/g).map((part) => parseInt(part, 16) / 255).map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(first, second) {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test("shared theme tokens define readable light and dark surfaces", () => {
  for (const token of ["--eba-theme-page", "--eba-theme-panel", "--eba-theme-panel-raised", "--eba-theme-input", "--eba-theme-text", "--eba-theme-secondary", "--eba-theme-accent", "--eba-theme-primary", "--eba-theme-border"]) {
    assert.match(css, new RegExp(`${token}:`));
  }
  assert.match(css, /--eba-theme-page:\s*#061E17/i);
  assert.match(css, /--eba-theme-panel:\s*#203B32/i);
  assert.match(css, /--eba-theme-text:\s*#F5F7F5/i);
  assert.match(css, /--eba-theme-secondary:\s*#C1D2CA/i);
  assert.match(css, /--eba-theme-accent:\s*#E9C574/i);
  assert.match(css, /--eba-theme-primary:\s*#146C43/i);
  const darkThemeStyles = css.slice(css.indexOf('/* Theme-safe shared surfaces'));
  assert.doesNotMatch(darkThemeStyles, /#f2f6f2|#c3d4ca|#bdccc3|#355448|#527263|#102b21/i);
});

test("approved theme text and action pairs meet WCAG AA contrast", () => {
  for (const [foreground, background] of [
    ["#14261e", "#ffffff"], ["#486052", "#ffffff"],
    ["#f5f7f5", "#203b32"], ["#c1d2ca", "#203b32"],
    ["#061e17", "#e9c574"], ["#ffffff", "#146c43"],
  ]) {
    assert.ok(contrast(foreground, background) >= 4.5, `${foreground} on ${background} must meet WCAG AA`);
  }
});

test("dark token rules cover custom module surfaces without recoloring game squares", () => {
  for (const selector of [".period-recognition__activity", ".cal-week", ".cal-dialog", ".lounge-card", ".lounge-panel", ".chess-panel__history", ".eba-google", ".staff-access", ".eba-approvals__detail"]) {
    assert.ok(css.includes(selector), `expected shared dark theme coverage for ${selector}`);
  }
  assert.match(recognition, /--recognition-surface:\s*var\(--eba-theme-panel\)/);
  assert.match(recognition, /--recognition-ink:\s*var\(--eba-theme-text\)/);
  assert.doesNotMatch(css.slice(css.lastIndexOf("/* Module surfaces")), /\.lounge-board--squares/);
});

test("module styles defer dark surfaces and selected choices to shared theme tokens", () => {
  assert.doesNotMatch(recognition, /#f2f6f2|#102b21|#527263|#174b3b|#34765e/i);
  assert.match(css, /\[class\*="__avatar"\][\s\S]*?var\(--eba-theme-panel-raised\)/);
  assert.match(css, /\[class\*="choices"\] label:has\(input:checked\)[\s\S]*?var\(--eba-theme-accent\)/);
});

test("Announcements, Projects, and Department Plans use shared surfaces and text tokens", () => {
  for (const selector of [
    ".eba-dashboard .eba-announcements :is(",
    ".eba-announcements__toolbar",
    ".eba-announcements__record",
    ".eba-announcement-prompt",
    ".eba-projects-tabs",
    ".eba-plans__controls",
    ".eba-project-task-row",
    ".eba-project-task-row__history-panel",
    ".eba-project-dialog",
  ]) assert.ok(css.includes(selector), `expected shared token coverage for ${selector}`);
  assert.match(css, /\.eba-dashboard \.eba-announcements[\s\S]*?background: var\(--eba-theme-panel\)/);
  assert.match(css, /\.eba-dashboard \.eba-plans[\s\S]*?--plans-surface: var\(--eba-theme-panel\)/);
  assert.match(css, /\.eba-dashboard \.eba-plans[\s\S]*?\.eba-project-task-row__title h3[\s\S]*?color: var\(--eba-theme-text\)/);
});

test("theme and primary control interactions retain transition and focus behavior", () => {
  assert.match(css, /transition:[^;]*600ms|transition:[\s\S]{0,180}600ms/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /\.eba-button--primary[\s\S]*?background-color:\s*var\(--eba-brand-primary\)/);
  assert.match(css, /\.eba-button--primary[\s\S]*?:hover:not\(:disabled\)[\s\S]*?color:\s*var\(--eba-brand-gold\)/);
  assert.match(css, /:focus-visible[\s\S]{0,200}outline:\s*3px solid var\(--eba-brand-gold\)/);
});

test("overview cards and game artwork stay legible and contained in dark mode", () => {
  assert.match(css, /\[data-theme="dark"\] \.eba-dashboard__main :is\([\s\S]*?\.eba-overview__card:not\(\[data-featured="true"\]\)/);
  assert.match(css, /\.overview-game-shortcuts__visual img \{[^}]*width: min\(42%,9rem\)/);
  assert.match(css, /\.overview-game-shortcuts__visual img \{[^}]*pointer-events:none/);
  assert.match(css, /\.eba-overview__card[^\n]*color:/);
});

test("page headings follow the shared pure black and white theme token", () => {
  assert.match(css, /--eba-theme-heading:\s*#000000/i);
  assert.match(css, /\[data-theme="dark"\] \.eba-dashboard\s*\{[\s\S]*?--eba-theme-heading:\s*#FFFFFF/i);
  assert.match(css, /\.eba-dashboard :is\(\.eba-dashboard__main h1, \.eba-dashboard__section-banner h1\)[\s\S]*?color:\s*var\(--eba-theme-heading\)/);
  assert.match(css, /\.eba-dashboard \.eba-announcements__hero,[\s\S]*?\.eba-announcements__page-heading\s*\{\s*background:\s*transparent;\s*border:\s*0;\s*box-shadow:\s*none;/);
  assert.match(css, /\.eba-dashboard \.eba-announcements :is\([\s\S]*?\.eba-announcements__hero h1[\s\S]*?color:\s*var\(--eba-theme-heading\)/);
  assert.match(css, /\.eba-dashboard \.eba-announcements :is\(\.eba-announcements__history-button, \.eba-announcements__back-button\)[\s\S]*?background:\s*var\(--eba-theme-panel-raised\)[\s\S]*?color:\s*var\(--eba-theme-heading\)/);
  assert.match(css, /\[class\*="__hero"\][\s\S]*?:not\(\.eba-announcements__hero\)/);
});

test("shared dashboard tab containers are transparent while selected states remain intact", () => {
  const sharedTabs = css.slice(css.lastIndexOf("/* Shared dashboard tab rows stay transparent"));
  for (const selector of [
    ".eba-projects-tabs", ".eba-plans__tabs", ".eba-announcements__tabs",
    ".eba-announcements__top-tabs", ".eba-approvals__tabs",
    ".eba-client-workspace__tabs", ".period-recognition__tabs", ".cal-layout-tabs",
    ".eba-approvals__filter", ".eba-plans__filters", ".eba-announcements__toolbar",
    ".eba-project-plan-toolbar", ".cal-toolbar", ".eba-clients__search",
  ]) assert.ok(sharedTabs.includes(selector), `expected transparent shared tab container ${selector}`);
  assert.match(sharedTabs, /background:\s*transparent;\s*border:\s*0;\s*box-shadow:\s*none;/);
  assert.match(sharedTabs, /min-height:\s*2\.5rem;[\s\S]*?border-radius:\s*11px;[\s\S]*?background:\s*transparent !important;[\s\S]*?color:\s*var\(--eba-theme-heading\) !important/);
  assert.match(sharedTabs, /background:\s*var\(--eba-theme-accent\) !important;\s*border-color:\s*var\(--eba-theme-accent\) !important;\s*color:\s*#000 !important/);
  assert.match(sharedTabs, /border-radius:\s*999px;[\s\S]*?font-size:\s*\.72rem/);
  assert.match(sharedTabs, /:focus-visible\s*\{\s*outline:\s*3px solid var\(--eba-theme-accent\)/);
  assert.match(sharedTabs, /\[data-theme="dark"\][\s\S]*?color:\s*#FFFFFF !important/);
  assert.match(css, /:not\(\.eba-announcements__tabs > a\)/);
  assert.doesNotMatch(css.slice(css.indexOf("/* Older module selectors"), css.indexOf("[data-theme=\"dark\"] .eba-dashboard__main :is(h1)")), /\[class\*="__tabs"\]/);
  assert.doesNotMatch(css.slice(css.indexOf("/* Older module selectors"), css.indexOf("[data-theme=\"dark\"] .eba-dashboard__main :is(h1)")), /\[class\*="__(?:filters|toolbar|search)"\]|\[class\$="-toolbar"\]/);
  assert.doesNotMatch(css.slice(css.indexOf(".eba-dashboard .eba-projects-page :is("), css.indexOf(".eba-dashboard .eba-plans :is(.eba-plans__tabs a")), /\.eba-projects-tabs a/);
  assert.match(css, /\.eba-dashboard \.eba-plans \.eba-plans__tabs a\[aria-current\],[\s\S]*?background-color:\s*var\(--eba-theme-accent\)/);
  assert.match(css, /\.eba-dashboard \.eba-announcements :is\([\s\S]*?\.eba-announcements__top-tabs a\[aria-current="page"\][\s\S]*?background:\s*var\(--eba-theme-accent\)/);
  assert.match(css, /\.eba-dashboard__main \.eba-approvals__tabs a\[aria-current\][\s\S]*?background:\s*var\(--eba-theme-accent\) !important/);
  assert.match(sharedTabs, /\.eba-approvals__tab-count, span\s*\)\s*\{[\s\S]*?color:\s*#000 !important/);
});

test("Calendar toolbar uses transparent shared containers and preserves the selected view", () => {
  const calendar = fs.readFileSync(path.join(root, "src/app/dashboard/calendar/calendar.css"), "utf8");
  const sharedTabs = css.slice(css.lastIndexOf("/* Shared dashboard tab rows stay transparent"));
  assert.match(sharedTabs, /\.cal-toolbar/);
  assert.match(sharedTabs, /\.cal-layout-tabs/);
  assert.match(calendar, /\.cal-toolbar__range[^{]*\{[^}]*color:\s*var\(--eba-theme-heading\)/);
  assert.doesNotMatch(calendar, /\.cal-toolbar\s*\{[^}]*border(?:-block|-bottom)?:/);
  assert.doesNotMatch(calendar, /\.cal-layout-tabs\s*\{[^}]*background:/);
  const darkControls = calendar.slice(calendar.indexOf(".cal-control, .cal-arrow, .cal-refresh, .cal-upcoming-link,") );
  assert.doesNotMatch(darkControls.slice(0, darkControls.indexOf(".cal-control[aria-pressed=\"true\"]")), /\.cal-layout-tabs|\.cal-toolbar nav/);
  assert.match(calendar, /\.cal-layout-tabs button\[aria-pressed="true"\][\s\S]*?background:#fff/);
  assert.match(calendar, /\.cal-layout-tabs button\[aria-pressed="true"\][\s\S]*?background-color:\s*var\(--eba-theme-accent\) !important/);
  assert.match(sharedTabs, /\.cal-layout-tabs button\[aria-pressed="true"\][\s\S]*?background:\s*var\(--eba-theme-accent\)/);
  assert.match(css, /\.eba-dashboard__main \.cal-toolbar__range\s*\{\s*color:\s*var\(--eba-theme-heading\) !important/);
  assert.doesNotMatch(css, /\.chess-result__actions > button, \.cal-toolbar nav/);
});

test("Messages dark theme covers navigation, identities, bubbles, receipts, and composer", () => {
  const connect = fs.readFileSync(path.join(root, "src/app/dashboard/connect/page.tsx"), "utf8");
  for (const selector of [
    ".eba-connect__landing-heading h1",
    ".eba-connect__landing-card-heading",
    ".eba-connect__room-list > :is(a, button)",
    ".eba-connect__channel-mark",
    ".eba-connect__unread",
    ".eba-connect__header-back",
    ".eba-connect__messages li[data-own=\"false\"]",
    ".eba-connect__bubble-name",
    ".eba-connect__receipt",
    ".eba-connect__composer textarea",
    ".eba-connect__attachment-picker",
  ]) assert.ok(css.includes(selector), `expected Messages dark theme coverage for ${selector}`);
  assert.doesNotMatch(connect, /<small>Private department room<\/small>/);
  assert.doesNotMatch(connect, /Shared and assigned department rooms|Conversations and teammates/);
});

test("Calendar dark theme uses shared tokens for dates, controls, meetings, dialogs, and statuses", () => {
  const calendar = fs.readFileSync(path.join(root, "src/app/dashboard/calendar/calendar.css"), "utf8");
  for (const selector of [
    ".cal-week, .cal-day",
    ".cal-day[data-today=\"true\"] > header",
    ".cal-meeting-wrap",
    ".cal-layout-tabs button[aria-pressed=\"true\"]",
    ".cal-upcoming-link[aria-pressed=\"true\"]",
    ".cal-dialog",
    ".cal-field input",
    ".cal-empty, .cal-upcoming",
    ".cal-meet__badge[data-ready=\"true\"]",
    ".cal-meet__badge[data-ended=\"true\"]",
    ".cal-personal",
    ".cal-danger-link, .cal-danger",
  ]) assert.ok(calendar.includes(selector), `expected Calendar dark theme coverage for ${selector}`);
  assert.match(calendar, /--cal-paper:\s*var\(--eba-theme-panel\)/);
  assert.match(calendar, /color:\s*var\(--eba-theme-accent\) !important/);
  assert.match(calendar, /@media \(max-width:64rem\) and \(min-width:48\.01rem\)/);
  assert.match(calendar, /@media \(max-width:48rem\)/);
});

test("Games Lounge heading and module surfaces follow shared theme tokens", () => {
  const games = fs.readFileSync(path.join(root, "src/app/dashboard/games/games.css"), "utf8");
  assert.match(games, /\.lounge\s*\{[\s\S]*?background:\s*var\(--eba-theme-panel\);[\s\S]*?color:\s*var\(--eba-theme-text\);/);
  assert.match(games, /\.lounge \.lounge-heading h1\s*\{[\s\S]*?var\(--font-geist-sans\)[\s\S]*?color:\s*var\(--eba-theme-heading\);/);
  assert.match(games, /\.lounge \.lounge-heading\s*\{\s*background:\s*transparent;\s*border:\s*0;\s*box-shadow:\s*none;/);
  assert.match(games, /\.lounge-heading h1 > span\s*\{\s*color:\s*var\(--eba-theme-accent\);/);
  assert.match(css, /\.eba-dashboard__main :is\(h1\)\s*\{\s*color:\s*var\(--eba-theme-heading\) !important/);
});
