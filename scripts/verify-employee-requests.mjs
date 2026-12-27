import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=(...parts)=>fs.readFileSync(path.join(root,...parts),"utf8");
const migration=read("supabase","migrations","20261217000200_employee_approval_requests.sql");
const api=read("src","app","dashboard","requests","api","route.ts");
const page=read("src","app","dashboard","requests","page.tsx");
const attachment=read("src","app","dashboard","requests","attachments","[id]","route.ts");
const attachmentValidation=read("src","app","dashboard","approvals","attachment-validation.ts");
const form=read("src","app","dashboard","requests","request-form.tsx");

test("Employee request data is session-bound and limited by current assignment",()=>{
 assert.match(api,/requireEmployeeDashboardAccess\(\)/);
 assert.match(api,/requester_id:\s*user\.id/);
 assert.match(api,/staff_department_assignments/);
 assert.match(migration,/requester_id=auth\.uid\(\)/);
 assert.match(migration,/employee_request_member\(auth\.uid\(\),department\)/);
 assert.match(migration,/m\.role='staff' and m\.status='active'/);
 assert.match(migration,/u\.deleted_at is null and \(u\.banned_until is null/);
});
test("Cross-employee reads and private attachments require own request ownership",()=>{
 assert.match(page,/\.eq\("requester_id",\s*user\.id\)/);
 assert.match(migration,/Employees read only their own linked approval documents/);
 assert.match(migration,/r\.requester_id=auth\.uid\(\)/);
 assert.match(attachment,/requireEmployeeDashboardAccess\(\)/);
 assert.match(attachment,/client\.storage\.from\("approval-request-files"\)\.download/);
});
test("Leave documents, allowed file formats, and duplicate retry token are enforced",()=>{
 assert.match(api,/type === "leave" && !files\.length/);
 assert.match(attachmentValidation,/maxFileBytes = 10 \* 1024 \* 1024/);
 assert.match(api,/validateApprovalAttachments\(files\)/);
 assert.ok(api.indexOf("validateApprovalAttachments(files)") < api.indexOf("persistApprovalSubmission({"));
 assert.match(api,/files:\s*validatedFiles/);
 assert.match(api,/contentType:\s*file\.type/);
 assert.match(api,/requester_id:\s*user\.id/);
 assert.match(api,/eq\("id", id\)\.eq\("requester_id", user\.id\)/);
 assert.match(api,/if \(prior\.data\)[\s\S]*?replayed: true/);
 assert.match(api,/validApprovalDateRange\(start, end\)/);
 assert.match(api,/sameApprovalSubmission/);
 assert.match(form,/requestId\.current\s*\?\?=\s*crypto\.randomUUID\(\)/);
 assert.match(form,/requestId\.current\s*=\s*null/);
});
test("Existing review decision fields are shown without adding unsupported resubmission",()=>{
 assert.match(page,/ApprovalDetail request=\{detail\.data\} canDecide=\{false\}/);
 assert.match(page,/Corrections and resubmission are not available/);
 assert.match(read("src","app","dashboard","approvals","approval-detail.tsx"),/request\.decision_note/);
 assert.match(read("src","app","dashboard","approvals","actions.ts"),/client\.rpc\("decide_approval"/);
});

test("Approvals dark theme keeps request states distinct and omits the review subtitle",()=>{
 const reviewPage=read("src","app","dashboard","approvals","page.tsx");
 const styles=read("src","app","dashboard","dashboard.css");
 assert.doesNotMatch(reviewPage,/Review workspace/);
 for (const state of ["pending","approved","declined","changes-requested"]) {
  assert.match(styles,new RegExp(`eba-approvals__status-panel\\[data-status-kind=\\"${state}\\"\\]`));
 }
 for (const state of ["pending","approved","rejected","changes_requested"]) {
  assert.match(styles,new RegExp(`eba-approvals__badge\\[data-status=\\"${state}\\"\\]`));
 }
 assert.match(styles,/input:not\(\[type="checkbox"\]\)[\s\S]*?--eba-theme-input/);
 assert.ok(styles.includes(".eba-approvals__files li"));
 assert.ok(styles.includes("var(--eba-theme-panel-raised)"));
 assert.match(styles,/eba-approvals__actions \[data-action="rejected"\]/);
});
