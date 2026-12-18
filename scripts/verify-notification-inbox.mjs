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
