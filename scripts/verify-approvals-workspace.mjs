import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const management = read("src", "app", "dashboard", "approvals", "page.tsx");
const employee = read("src", "app", "dashboard", "requests", "page.tsx");
const dialog = read("src", "app", "dashboard", "approvals", "request-submit-dialog.tsx");
const detail = read("src", "app", "dashboard", "approvals", "approval-detail.tsx");
const hodForm = read("src", "app", "dashboard", "approvals", "hod-request-form.tsx");
const employeeForm = read("src", "app", "dashboard", "requests", "request-form.tsx");

test("Approvals exposes each workflow status with counts from complete role scopes", () => {
  for (const label of ["All", "Pending", "Approved", "Rejected", "Changes requested"]) {
    assert.ok(management.includes(`"${label}"`), `management tab includes ${label}`);
    assert.ok(employee.includes(`"${label}"`), `Employee tab includes ${label}`);
  }
  assert.match(management, /select\("id", \{ count: "exact", head: true \}\)/);
  assert.match(employee, /select\("id", \{ count: "exact", head: true \}\)/);
  assert.match(management, /\.range\(offset, offset \+ listSize - 1\)/);
  assert.match(employee, /\.range\(offset, offset \+ listSize - 1\)/);
});

test("Employee list, counts, details, and files stay limited to their own requests", () => {
  assert.match(employee, /requireEmployeeDashboardAccess\(\)/);
  assert.match(employee, /\.eq\("requester_id", user\.id\)/);
  assert.match(employee, /\.eq\("id", selected\)\.eq\("requester_id", user\.id\)/);
  assert.match(employee, /attachmentBase="\/dashboard\/requests\/attachments"/);
  assert.match(detail, /attachmentBase = "\/dashboard\/approvals\/attachments"/);
});

test("Shared request details use compact metadata, state panels, conditional content, and responsive sizing", () => {
  assert.doesNotMatch(employee, /eba-approvals__back/);
  assert.match(detail, /eba-approvals__metadata-grid/);
  assert.match(detail, /data-status-kind=\{statusKind\}/);
  assert.match(detail, /role="status" aria-label=\{`Approval status:/);
  assert.match(detail, /request\.message\.trim\(\)/);
  assert.match(detail, /externalUrl &&/);
  assert.match(detail, /files\.length > 0/);
  assert.match(detail, /canDecide && request\.status === "pending"/);
  assert.match(detail, /request\.decision_note/);
  const dashboardCss = read("src", "app", "dashboard", "dashboard.css");
  assert.match(dashboardCss, /\.eba-approvals__status-panel\[data-status-kind="approved"\]/);
  assert.match(dashboardCss, /\.eba-approvals__status-panel\[data-status-kind="declined"\]/);
  assert.match(dashboardCss, /\.eba-approvals__status-panel\[data-status-kind="pending"\]/);
  assert.match(dashboardCss, /@media \(max-width:68rem\)[\s\S]*?\.eba-approvals__metadata-grid/);
  assert.match(dashboardCss, /@media \(max-width:48rem\)[\s\S]*?\.eba-approvals__detail-heading/);
  assert.match(dashboardCss, /:has\(#request-details\) #request-details\s*\{\s*padding-bottom:/);
});

test("HOD requests, explicitly routed reviews, details and attachments retain separate access scopes", () => {
  assert.match(management, /\.eq\(review \? "assigned_reviewer_id" : "requester_id", workspace\.user\.id\)/);
  assert.match(management, /if \(review\) ownQuery = ownQuery\.in\("request_type", \["leave", "sick", "absence"\]\)/);
  assert.match(management, /selectedQuery = selectedQuery\.in\("request_type", \["leave", "sick", "absence"\]\)/);
  assert.match(management, /canDecide=\{review\}/);
  const scope = read("supabase", "migrations", "20261218000400_hod_overview_scopes.sql");
  assert.match(scope, /Assigned HODs read explicitly routed approval requests[\s\S]*?hod_can_review_approval/);
  assert.match(scope, /Assigned HODs read explicitly routed approval documents[\s\S]*?hod_can_review_approval/);
});

test("Submission forms remain dialog-only and preserve successful reset/retry behavior", () => {
  assert.match(dialog, /dialog\.showModal\(\)/);
  assert.match(dialog, /aria-label="New approval request"/);
  assert.match(hodForm, /const formElement=event\.currentTarget/);
  assert.match(hodForm, /formElement\.reset\(\)/);
  assert.match(employeeForm, /requestId\.current\s*\?\?=\s*crypto\.randomUUID\(\)/);
  assert.match(employeeForm, /formElement\.reset\(\)/);
  assert.match(employeeForm, /onSubmitted\?\.\(\)/);
  assert.match(hodForm, /if\(!response\.ok\)[\s\S]*?onSubmitted\?\.\(\)/);
  assert.match(dialog, /Request submitted successfully\./);
  assert.match(dialog, /setTimeout\(\(\) => setFading\(true\), 9_700\)/);
  assert.match(dialog, /setTimeout\(\(\) => setSuccess\(false\), 10_000\)/);
  assert.match(dialog, /aria-label="Dismiss notification"/);
  assert.doesNotMatch(dialog, /eba-approvals__submission-success/);
  const dashboardCss = read("src", "app", "dashboard", "dashboard.css");
  assert.match(dashboardCss, /\.eba-approvals__toast\s*\{\s*position:fixed/);
  assert.match(dashboardCss, /\.eba-approvals__toast\[data-state="exiting"\]/);
  assert.doesNotMatch(dashboardCss, /\.eba-approvals__submission-success/);
});

test("HOD review status tabs, search, pages, details and back links preserve the review workspace", () => {
  assert.match(management, /function baseQuery\(tab: Tab, search: string, type: string, review = false\)[\s\S]*?review \? \{ view: "review" \} : \{\}/);
  assert.match(management, /function statusHref\(tab: Tab, search: string, type: string, review = false\)[\s\S]*?query: baseQuery\(tab, search, type, review\)/);
  assert.match(management, /href=\{statusHref\(key, search, type, review\)\}/);
  assert.match(management, /<RequestTabs[^>]*review=\{review\}/);
  assert.match(management, /baseQuery\(tab, search, type, review\), page, request: id/);
  assert.match(management, /baseQuery\(tab, search, type, review\), page: n/);
  assert.match(management, /canDecide=\{review\} backHref=\{pageHref\(page\)\}/);
  assert.match(management, /const href = backHref \?\?/);
  assert.match(management, /review && <input type="hidden" name="view" value="review"/);
  const mobile = read("src", "app", "dashboard", "approvals", "mobile-filters.tsx");
  assert.match(mobile, /review&&<input type="hidden" name="view" value="review"/);
});
