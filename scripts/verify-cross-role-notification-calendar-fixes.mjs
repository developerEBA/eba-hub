import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import ts from "typescript";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const require=createRequire(import.meta.url);
for(const ext of [".ts",".tsx"])require.extensions[ext]=(module,filename)=>module._compile(ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,filename);
const load=(file)=>require(path.join(root,file)),read=(file)=>fs.readFileSync(path.join(root,file),"utf8");
test("Inbox notifications map task, request and workflow events to truthful authorized destinations",()=>{
 const {notificationDestination:map}=load("src/app/dashboard/notifications/destination-model.ts");
 assert.deepEqual(map({employee_task_completion_event_id:3},{id:"task-1",recordType:"employee_task",href:"/dashboard/projects?tab=assigned-to-me#task-task-1"}),{title:"Task completed",href:"/dashboard/projects?tab=assigned-to-me#task-task-1"});
 assert.deepEqual(map({department_task_completion_event_id:4},{id:"plan-item",recordType:"department_plan",href:"/dashboard/projects?tab=department-plans&department=communications&period=week&date=2026-12-14&plan=plan-id#task-plan-item"}),{title:"Task completed",href:"/dashboard/projects?tab=department-plans&department=communications&period=week&date=2026-12-14&plan=plan-id#task-plan-item"});
 assert.deepEqual(map({workflow_event_id:5,workflow_notification_events:{event_type:"task_assigned",target_path:"/dashboard/projects?tab=assigned-to-me#task-x"}}),{title:"New task assigned",href:"/dashboard/projects?tab=assigned-to-me#task-x"});
 assert.equal(map({workflow_event_id:5,workflow_notification_events:{event_type:"unknown",target_path:"https://evil.test"}}).title,"Hub update");
 assert.deepEqual(map({}),{title:"Hub update",href:"/dashboard"});
 assert.equal(map({conversation_id:"dm",is_mention:false}).title,"New direct message");
 const data=read("src/app/dashboard/notifications/data.ts");assert.match(data,/notification_task_completion_targets/);assert.match(data,/if \(item\.conversation_id\)/);assert.match(data,/role === "Employee" \? "\/dashboard\/requests"/);
 const readApi=read("src/app/dashboard/notifications/api/route.ts");assert.match(readApi,/hub_notifications/);assert.doesNotMatch(readApi,/connect_conversation_messages|message_reads|mark.*message/i);
});
test("task completion destinations are recipient scoped and point to the exact Projects view",()=>{
 const sql=read("supabase/migrations/20261218001000_private_personal_calendar_entries.sql");
 assert.match(sql,/n\.recipient_id=person/);assert.match(sql,/t\.assigned_by=person/);assert.match(sql,/department_task_recipient_access\(i\.id,person\)/);
 assert.match(sql,/tab=%s#task-%s/);assert.match(sql,/period=%s&date=%s&plan=%s#task-%s/);
 assert.match(sql,/revoke all on function public\.notification_task_completion_targets/);
 assert.match(sql,/Web Push replacement % expected exactly one match/);assert.match(sql,/task completion label/);assert.match(sql,/task completion destination/);assert.match(sql,/workflow notification label/);assert.match(sql,/approval notification label/);assert.match(sql,/approval notification destination/);
 assert.match(sql,/Task completed/);assert.match(sql,/#task-/);assert.match(sql,/New task assigned/);
 assert.equal((sql.match(/\('(?:task completion label|task completion destination|workflow notification label|approval notification label|approval notification destination)'/g)||[]).length,5);
 const diagnostic=read("supabase/checks/approval_submission_diagnostic.sql");assert.match(diagnostic,/current_setting\('eba\.approval_request_id',true\)/);assert.match(diagnostic,/as diagnostic/);assert.doesNotMatch(diagnostic,/r\.(?:title|message|external_url)|jsonb_build_object\('(?:filename|secret|token)'/i);
 const projects=read("src/app/dashboard/projects/page.tsx");assert.match(projects,/selectedPlanId\(query\.plan\)/);assert.match(projects,/planQuery\.eq\("id", planId\)/);assert.match(projects,/plansQuery\.eq\("id", planId\)/);
});
test("approval retry identity includes file contents and rejects changed payloads",async()=>{
 const {sameApprovalSubmission:same,fingerprintApprovalAttachments:fingerprint}=load("src/app/dashboard/approvals/submission-idempotency.ts");
 const file=(name,body)=>({name,arrayBuffer:async()=>new TextEncoder().encode(body).buffer});
 const [names,changedNames]=await Promise.all([fingerprint([file("proof.pdf","same bytes")]),fingerprint([file("proof.pdf","changed bytes")])]);
 const saved={title:"Annual leave",request_type:"leave",department:"communications",message:"Details",external_url:null,start_date:"2026-12-20",end_date:"2026-12-21",attachment_names:names};
 const request={title:saved.title,request_type:saved.request_type,department:saved.department,message:saved.message,external_url:null,start_date:saved.start_date,end_date:saved.end_date,attachmentNames:names};
 assert.equal(same(saved,request),true);assert.equal(same(saved,{...request,message:"Changed"}),false);assert.equal(same(saved,{...request,attachmentNames:changedNames}),false);
 const employee=read("src/app/dashboard/requests/api/route.ts"),hod=read("src/app/dashboard/approvals/api/route.ts"),form=read("src/app/dashboard/approvals/hod-request-form.tsx");
 for(const source of [employee,hod]){assert.match(source,/sameApprovalSubmission/);assert.match(source,/stage: result\.stage, code: result\.code/);assert.match(source,/approval-request-files/);assert.doesNotMatch(source,/status:\s*"pending"/)}
 assert.match(form,/requestId\.current\s*\?\?=\s*crypto\.randomUUID\(\)/);assert.match(hod,/requester_id:\s*user\.id/);
});
test("declined outgoing challenge is visible briefly, pauses in background, then persists per user and invite",()=>{
 const model=load("src/app/dashboard/games/challenge-model.ts");const pending={invited_by:"host",status:"pending"},declined={...pending,status:"declined"};
 assert.equal(model.shouldShowChallenge(declined,"host",false),true);assert.equal(model.shouldShowChallenge(declined,"host",true),false);assert.equal(model.shouldShowChallenge(declined,"guest",false),true);
 let elapsed=0;elapsed=model.advanceDeclineVisibleTime(elapsed,5000,false);assert.equal(elapsed,0);elapsed=model.advanceDeclineVisibleTime(elapsed,2000,true);assert.equal(model.shouldDismissDeclined(elapsed,false),false);elapsed=model.advanceDeclineVisibleTime(elapsed,1600,true);assert.equal(model.shouldDismissDeclined(elapsed,false),true);
 assert.notEqual(model.declinedChallengeKey("u1","r1","i1"),model.declinedChallengeKey("u2","r1","i1"));assert.notEqual(model.declinedChallengeKey("u1","r1","i1"),model.declinedChallengeKey("u1","r2","i1"));
 const ui=read("src/app/dashboard/games/lounge-overview.tsx");assert.match(ui,/document\.visibilityState===\"visible\"&&document\.hasFocus\(\)/);assert.match(ui,/localStorage\.setItem\(storageKey\(key\)/);
});
test("personal Calendar migration isolates private entries from meetings and applies owner-only RLS",()=>{
 const sql=read("supabase/migrations/20261218001000_private_personal_calendar_entries.sql"),api=read("src/app/dashboard/calendar/personal/api/route.ts"),client=read("src/app/dashboard/calendar/personal-entries.tsx");
 const entriesTable=sql.slice(sql.indexOf("create table public.personal_calendar_entries"),sql.indexOf("create index personal_calendar_entries_owner_start_idx"));
 assert.match(sql,/create table public\.personal_calendar_entries/);assert.match(sql,/for all to authenticated using\(owner_id=auth\.uid\(\) and eba_private\.personal_calendar_owner_member/);assert.match(sql,/with check\(owner_id=auth\.uid\(\)/);assert.match(sql,/\('auth','users','email_confirmed_at'\)/);assert.match(sql,/\('auth','users','banned_until'\)/);assert.doesNotMatch(entriesTable,/\b(?:from|join|insert into|update|delete from) public\.(?:calendar_occurrences|hub_notifications|calendar_reminders)\b/i);
 assert.equal((sql.match(/^begin;$/gm)||[]).length,1);assert.equal((sql.match(/^commit;$/gm)||[]).length,1);
 assert.match(api,/eq\("owner_id",auth\.user\.id\)/);assert.match(api,/role\)/);assert.match(api,/request_id/);assert.match(api,/\.delete\(\)/);
 assert.match(client,/Your private entries/);assert.match(client,/Add multiple/);assert.match(client,/retry the same form/i);assert.match(client,/Africa\/Lagos/);
});
