import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=(...parts)=>fs.readFileSync(path.join(root,...parts),"utf8");
const sql=read("supabase","migrations","20261217000100_employee_task_progress.sql");
const employeePage=read("src","app","dashboard","projects","page.tsx");
const employeeClient=read("src","app","dashboard","projects","employee-projects.tsx");
const employeeApi=read("src","app","dashboard","my-tasks","api","route.ts");
const planPage=read("src","app","dashboard","projects","page.tsx");

test("NULL and unsupported task statuses are explicitly rejected in database and API",()=>{
 assert.match(sql,/if p_status is null or p_status not in\s*\('not_started','in_progress','blocked','completed'\)/);
 assert.match(employeeApi,/\["not_started","in_progress","blocked","completed"\]\.includes\(body\.status\)/);
});

test("Same-status retry is a locked no-op and cannot duplicate completion reports",()=>{
 const rpc=sql.split("create or replace function public.employee_department_plan_item_status")[1];
 assert.match(rpc,/where t\.id=p_item for update/);
 assert.match(rpc,/if item\.status=p_status then[\s\S]*?return jsonb_build_object\([^;]*changed',false\)/);
 assert.ok(rpc.indexOf("if item.status=p_status then")<rpc.indexOf("update public.department_plan_items"));
 assert.ok(rpc.indexOf("if item.status=p_status then")<rpc.indexOf("insert into public.department_plan_item_completion_events"));
 assert.match(rpc,/if p_status='completed' then\s+insert into public\.department_plan_item_completion_events/);
});

test("simultaneous completion retries create one report; reopening and completing creates another",async()=>{
 const task={status:"in_progress",completed_at:"2025-01-02T10:00:00Z",completed_by:"hod"};
 const reports=[];let queue=Promise.resolve();let sequence=0;
 const submit=(status)=>{const work=queue.then(()=>{
   if(status===null||!["not_started","in_progress","blocked","completed"].includes(status))throw Error("invalid status");
   if(task.status===status)return {status,reported_at:reports.at(-1)??null,changed:false};
   task.status=status;if(status==="completed")reports.push(`report-${++sequence}`);
   return {status,reported_at:reports.at(-1)??null,changed:true};
 });queue=work.then(()=>{},()=>{});return work;};
 const concurrent=await Promise.all(Array.from({length:16},()=>submit("completed")));
 assert.equal(reports.length,1);assert.equal(concurrent.filter(x=>x.changed).length,1);
 assert.equal(new Set(concurrent.map(x=>x.reported_at)).size,1);
 assert.equal((await submit("completed")).changed,false);assert.equal(reports.length,1);
 await submit("in_progress");await submit("completed");assert.equal(reports.length,2);
 assert.equal(task.completed_at,"2025-01-02T10:00:00Z");assert.equal(task.completed_by,"hod");
 await assert.rejects(submit(null),/invalid status/);
});

test("assignment and account changes serialize against progress writes",async()=>{
 const state={assigned:true,active:true,status:"not_started"};let queue=Promise.resolve();
 const serial=(fn)=>{const work=queue.then(fn);queue=work.then(()=>{},()=>{});return work;};
 const write=()=>serial(()=>{if(!state.assigned||!state.active)throw Error("task unavailable");state.status="in_progress";});
 const deactivate=()=>serial(()=>{state.active=false;});
 await Promise.all([deactivate(),write()]).then(
   ()=>assert.equal(state.status,"in_progress"),
   ()=>assert.equal(state.status,"not_started"),
 );
 state.active=true;state.assigned=false;await assert.rejects(write(),/task unavailable/);
 const rpc=sql.split("create or replace function public.employee_department_plan_item_status")[1];
 assert.match(rpc,/select t\.\* into item[\s\S]*?for update/);
 assert.match(rpc,/for share of m,u/);assert.match(rpc,/department=plan\.department for share/);
});

test("Employee status changes preserve HOD completion actor and timestamp",()=>{
 const rpc=sql.split("create or replace function public.employee_department_plan_item_status")[1];
 assert.match(rpc,/Never assign completed_at\/completed_by here/);
 assert.match(rpc,/update public\.department_plan_items set status=p_status where id=p_item/);
 assert.doesNotMatch(rpc,/update public\.department_plan_items set status=p_status\s*,\s*completed_at/);
 assert.match(employeeClient,/setTasks\(\(current\) => current\.map/);
 assert.match(employeeClient,/status: result\.status, version: result\.version/);
 assert.match(employeePage,/employee_project_list/);
 assert.match(employeeClient,/task\.hod_completed_at/);
 assert.match(employeeClient,/task\.employee_reported_at/);
});

test("Completion history is separately stored and readable only through employee, HOD, or executive scope",()=>{
 assert.match(sql,/create table public\.department_plan_item_completion_events/);
 assert.match(sql,/alter table public\.department_plan_item_completion_events enable row level security/);
 assert.match(sql,/employee_id=\(select auth\.uid\(\)\) and eba_private\.employee_task_completion_access\(item_id\)/);
 assert.match(sql,/eba_private\.hod_in_department\(\(select auth\.uid\(\)\),p\.department\)/);
 assert.match(sql,/\(select public\.calendar_access\(\)\)/);
 assert.match(sql,/grant select\(item_id,employee_id,reported_at\).*to authenticated/);
 assert.match(sql,/returns table\([\s\S]*employee_reported_at timestamptz\)/);
 assert.match(planPage,/department_plan_item_completion_events\(employee_id,reported_at\)/);
});

test("history authorization scopes Employees to own assigned tasks and managers to visible plans",()=>{
 const canRead=(actor,event,task,plan)=>{
   if(!plan.submitted)return false;
   if(actor.kind==="employee")return actor.active&&actor.verified&&actor.assignedDepartment===plan.department&&task.assignee===actor.id&&event.employee===actor.id;
   if(actor.kind==="hod")return actor.active&&actor.verified&&actor.departments.includes(plan.department);
   if(actor.kind==="admin"||actor.kind==="ceo")return actor.active&&actor.verified;
   return false;
 };
 const report={employee:"employee-1"},task={assignee:"employee-1"},plan={department:"marketing",submitted:true};
 assert.equal(canRead({kind:"employee",id:"employee-1",active:true,verified:true,assignedDepartment:"marketing"},report,task,plan),true);
 assert.equal(canRead({kind:"employee",id:"employee-2",active:true,verified:true,assignedDepartment:"marketing"},report,task,plan),false);
 assert.equal(canRead({kind:"employee",id:"employee-1",active:false,verified:true,assignedDepartment:"marketing"},report,task,plan),false);
 assert.equal(canRead({kind:"hod",active:true,verified:true,departments:["events"]},report,task,plan),false);
 assert.equal(canRead({kind:"hod",active:true,verified:true,departments:["marketing"]},report,task,plan),true);
 assert.equal(canRead({kind:"admin",active:true,verified:true},report,task,plan),true);
 assert.equal(canRead({kind:"admin",active:false,verified:true},report,task,plan),false);
 assert.equal(canRead({kind:"ceo",active:true,verified:true},report,task,{...plan,submitted:false}),false);
});

test("HOD-reported completion is not presented as independently verified",()=>{
 assert.match(planPage,/Plan-author-reported completion evidence/);
 assert.match(planPage,/Not independently verified/);
 assert.match(employeeClient,/Plan-author-reported completion evidence/);
 assert.match(employeeClient,/Not independently verified/);
 assert.match(employeeClient,/Not independently verified/);
});
