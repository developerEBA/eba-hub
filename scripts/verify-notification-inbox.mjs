import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const require=createRequire(import.meta.url);
require.extensions[".ts"]=(module,filename)=>module._compile(ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,filename);
const read=(...parts)=>fs.readFileSync(path.join(root,...parts),"utf8");
const model=require(path.join(root,"src/app/dashboard/notifications/inbox-model.ts"));
const categories=require(path.join(root,"src/app/dashboard/notifications/category-model.ts"));
const item=(id)=>({id,createdAt:`2026-12-18T10:00:0${id}Z`,readAt:null,title:`N${id}`,href:"/dashboard"});

test("mark all removes only IDs the server confirms, and updates the exact unread count",async()=>{
 const current=[item(4),item(3),item(2),item(1)];
 const response=await model.requestNotificationRead(async(_url,init)=>{
  assert.equal(JSON.parse(init.body).id,"all");
  return Response.json({ok:true,markedIds:[1,2,3],unreadCount:2});
 },"all");
 assert.deepEqual(model.removeConfirmedUnread(current,response.markedIds).map(x=>x.id),[4]);
 assert.equal(response.unreadCount,2);
});

test("failed mark-all retains rows for retry",async()=>{
 const current=[item(2),item(1)];
 await assert.rejects(()=>model.requestNotificationRead(async()=>Response.json({error:"temporary failure"},{status:503}),"all"),/temporary failure/);
 assert.deepEqual(current.map(x=>x.id),[2,1]);
 const bell=read("src","app","dashboard","notifications","bell-client.tsx");
 assert.match(bell,/setActionError\(error instanceof Error/);
 assert.match(bell,/actionError &&/); assert.match(bell,/onClick=\{retry\}/);
});

test("individual read opens the item destination only after the read API succeeds",async()=>{
 const requested=[];
 await model.requestNotificationRead(async(_url,init)=>{
  requested.push(JSON.parse(init.body));
  return Response.json({ok:true,markedIds:[7],unreadCount:0});
 },7);
 assert.deepEqual(requested,[{id:7}]);
 const bell=read("src","app","dashboard","notifications","bell-client.tsx");
 assert.match(bell,/void mark\(item\.id, item\.href\)/);
 assert.match(bell,/if \(navigate\) \{ setOpen\(false\); router\.push\(navigate\); \}/);
});

test("outside pointer and Escape close the dropdown; inside pointer does not",()=>{
 assert.equal(model.closesForOutsidePointer(false),true);
 assert.equal(model.closesForOutsidePointer(true),false);
 assert.equal(model.closesForKey("Escape",true),true);
 assert.equal(model.closesForKey("Enter",true),false);
 assert.equal(model.closesForKey("Escape",false),false);
 const bell=read("src","app","dashboard","notifications","bell-client.tsx");
 assert.match(bell,/root\.current\?\.contains\(event\.target as Node\)/);
 assert.match(bell,/button\.current\?\.focus\(\)/);
 assert.match(bell,/aria-expanded=\{open\}/);
});

test("history is recipient scoped, newest first, paginated, and GET does not mark anything read",()=>{
 const data=read("src","app","dashboard","notifications","data.ts");
 const api=read("src","app","dashboard","notifications","history","api","route.ts");
 const page=read("src","app","dashboard","notifications","history","page.tsx");
 assert.match(data,/\.eq\("recipient_id", userId\)/);
 assert.match(data,/\.order\("id", \{ ascending: false \}\)/);
 assert.match(api,/requireOverviewAccess\(\)/);
 assert.match(api,/before/);
 assert.doesNotMatch(api,/\.update\(|\.delete\(/);
 assert.match(page,/NotificationHistoryClient/);
});

test("new notifications during mark-all survive unless their IDs are returned by the server",()=>{
 const confirmed=[1,2];
 const current=[item(3),item(2),item(1)];
 assert.deepEqual(model.removeConfirmedUnread(current,confirmed).map(x=>x.id),[3]);
 const merged=model.mergeUnreadSnapshot([item(3)],[],new Set(),2);
 assert.deepEqual(merged.map(x=>x.id),[3]);
 const bell=read("src","app","dashboard","notifications","bell-client.tsx");
 assert.match(bell,/id === "all" \? result\.markedIds : \[id\]/);
});

test("Needs action filter shows only server-classified actionable notifications",()=>{
 const matches=model.matchesNotificationFilter;
 assert.equal(matches({...item(1),category:"game",actionable:true},"needs-action"),true);
 assert.equal(matches({...item(2),category:"game",actionable:false},"needs-action"),false);
 assert.equal(matches({...item(3),category:"game"},"needs-action"),false);
 assert.equal(matches({...item(4),category:"task",actionable:true},"task"),true);
 assert.equal(matches(item(5),"all"),true);
 const bell=read("src","app","dashboard","notifications","bell-client.tsx");
 const data=read("src","app","dashboard","notifications","data.ts");
 assert.match(bell,/Needs action/);
 assert.match(bell,/matchesNotificationFilter\(item, filter\)/);
 assert.match(data,/actionable: workflowStatus === "pending" && !expired/);
});

test("category icons are presentational and follow only the authorized notification destination",()=>{
 assert.equal(categories.notificationCategory("/dashboard/connect?conversation=mine"),"message");
 assert.equal(categories.notificationCategory("/dashboard/approvals/123"),"approval");
 assert.equal(categories.notificationCategory("/dashboard/projects"),"task");
 assert.equal(categories.notificationCategory("/dashboard/my-tasks"),"task");
 assert.equal(categories.notificationCategory("/dashboard/calendar/abc"),"meeting");
 assert.equal(categories.notificationCategory("/dashboard/games"),"game");
 assert.equal(categories.notificationCategory("/dashboard/announcements"),"announcement");
 assert.equal(categories.notificationCategory("/dashboard/insights"),"recognition");
 assert.equal(categories.notificationCategory("/dashboard/clients"),"client");
 assert.equal(categories.notificationCategory("/dashboard"),"hub");
 assert.equal(categories.notificationRecordCategory({employee_task_completion_event_id:4,conversation_id:"x"},"/dashboard/connect?chat=x"),"task");
 assert.equal(categories.notificationRecordCategory({task_reminder_id:4},"/dashboard/connect"),"task");
 assert.equal(categories.notificationRecordCategory({workflow_notification_events:{event_type:"unrecognized_event"}},"/dashboard/connect"),"hub");
 assert.equal(categories.notificationRecordCategory({conversation_id:"x"},"/dashboard/connect?chat=x"),"message");
 const bell=read("src","app","dashboard","notifications","bell-client.tsx");
 const history=read("src","app","dashboard","notifications","history","client.tsx");
 assert.match(bell,/data-category=\{item\.category \?\? notificationCategory\(item\.href\)\}/);
 assert.match(history,/data-category=\{notificationCategory\(item\.href\)\}/);
 assert.match(bell,/item\.href/); assert.match(history,/item\.href/);
});

test("shared inbox and history styles pin readable colors and responsive unread states",()=>{
 const css=read("src","app","dashboard","dashboard.css");
 const shell=read("src","app","dashboard","dashboard-shell.tsx");
 assert.match(shell,/<NotificationBell role=\{role\}/);
 assert.match(css,/\.eba-notifications__inbox\s*\{[^}]*color:#202a24/s);
 assert.match(css,/\.eba-notifications__header\s*\{[^}]*background:transparent; color:inherit/s);
 assert.match(css,/\.eba-notifications__header strong\s*\{[^}]*color:#111/s);
 assert.match(css,/\.eba-notifications__body time,\.eba-notification-history time\s*\{[^}]*color:#4c5b52/s);
 assert.match(css,/\.eba-notifications__body li\[data-unread="true"\],\.eba-notifications__body li\[data-unread="true"\]:hover \{ background:transparent; \}/);
 assert.match(css,/\.eba-notifications__unread-dot[^}]*background:#e6bd4a/s);
 assert.match(css,/@media \(max-width:44rem\)[\s\S]*?\.eba-notifications__inbox\s*\{ position:fixed/);
 assert.match(css,/\.eba-notification-history__list li > a \{[^}]*color:#202a24/s);
 const luminance=(hex)=>{
  const rgb=hex.replace("#","").match(/../g).map((part)=>parseInt(part,16)/255).map((value)=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
  return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
 };
 const contrast=(a,b)=>{const values=[luminance(a),luminance(b)].sort((x,y)=>y-x);return (values[0]+.05)/(values[1]+.05);};
 for(const [foreground,background] of [["#ffffff","#064432"],["#ffdf89","#064432"],["#202a24","#edf6ef"],["#064432","#edf6ef"],["#4c5b52","#ffffff"]])
  assert.ok(contrast(foreground,background)>=4.5,`${foreground} on ${background} must meet WCAG AA text contrast`);
});

test("compact notifications put links, meeting actions and metadata in the same flexible column",()=>{
 const bell=read("src","app","dashboard","notifications","bell-client.tsx");
 const history=read("src","app","dashboard","notifications","history","client.tsx");
 const join=read("src","app","dashboard","calendar","notification-join.tsx");
 const css=read("src","app","dashboard","notifications","inbox.css");
 const layout=read("src","app","dashboard","layout.tsx");
 for(const component of [bell,history]){
  assert.match(component,/className="eba-notification-row"/);
  assert.match(component,/className="eba-notification-row__copy"[\s\S]*?className="eba-notification-row__link"[\s\S]*?className="eba-notification-row__actions"[\s\S]*?<NotificationJoin meeting=\{item\.meeting\}/);
 }
 assert.match(history,/eba-notification-row__meta[\s\S]*?eba-notification-history__unread-label/);
 assert.match(join,/href=\{\u0060\/dashboard\/calendar\/api\/\$\{meeting\.id\}\/join\u0060\}/);
 assert.match(join,/className="eba-notification-row__meeting-status"/);
 assert.match(join,/joining\.state === "expired" \? "Meeting ended"/);
 assert.match(css,/grid-template-columns:1\.75rem minmax\(0,1fr\) \.55rem/);
 assert.match(css,/\.eba-notification-row__join \{[^}]*white-space:nowrap; overflow-wrap:normal/s);
 assert.match(css,/@media\(max-width:48rem\)[\s\S]*?\.eba-notifications__filters \{ display:none; \}/);
 assert.match(css,/\.eba-notification-history__unread-label \{ color:var\(--eba-theme-accent\) !important; \}/);
 assert.match(layout,/import "\.\/notifications\/inbox\.css";/);
});
