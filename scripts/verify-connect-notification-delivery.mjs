import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import vm from "node:vm";

const bridge = readFileSync(new URL("../src/app/dashboard/connect/notification-delivery.ts", import.meta.url), "utf8");
const route = readFileSync(new URL("../src/app/dashboard/connect/delivery/route.ts", import.meta.url), "utf8");
const controls = readFileSync(new URL("../src/app/dashboard/notifications/controls.tsx", import.meta.url), "utf8");
const worker = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const exports = {};
vm.runInNewContext(ts.transpileModule(bridge,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports});
const {acknowledgeNotificationDelivery} = exports;
const json = (value,ok=true) => ({ok,json:async()=>value});

test("foreground application acknowledges retrieved message envelopes, never notification IDs", async () => {
  const calls=[];
  const result=await acknowledgeNotificationDelivery(async (url,init)=>{
    calls.push({url,init});
    return calls.length===1?json({userId:"recipient",messages:[{id:81,body:"hello"},{id:82,kind:"voice"},{id:81},{id:-1}]}):json({ok:true});
  },[11,12,11,-1],"recipient");
  assert.equal(result,true);
  assert.equal(calls[0].url,"/dashboard/connect/delivery?notifications=11,12&recipient=recipient");
  assert.equal(calls[0].init.credentials,"same-origin");
  assert.equal(calls[1].url,"/dashboard/connect/receipts");
  assert.deepEqual(JSON.parse(calls[1].init.body),{kind:"delivered",messageIds:[81,82],expectedUserId:"recipient"});
});

test("unavailable envelopes, empty authorized rows and failed receipt do not become false success",async()=>{
  let hits=0;
  assert.equal(await acknowledgeNotificationDelivery(async()=>{hits++;return json({},false)},[11],"recipient"),false);
  assert.equal(hits,1);
  hits=0;
  assert.equal(await acknowledgeNotificationDelivery(async()=>{hits++;return json({userId:"recipient",messages:[]})},[11],"recipient"),true);
  assert.equal(hits,1);
  hits=0;
  assert.equal(await acknowledgeNotificationDelivery(async()=>++hits===1?json({userId:"recipient",messages:[{id:81}]}):json({ok:false}),[11],"recipient"),false);
});

test("actual worker push receives envelope even with no open window, and acknowledges only the retrieved message",async()=>{
  const handlers={},calls=[],shown=[];
  let allowEnvelope=true;
  const self={registration:{getNotifications:async()=>[],showNotification:async(...args)=>shown.push(args),clearAppBadge:async()=>{}},clients:{matchAll:async()=>[]},addEventListener:(name,callback)=>handlers[name]=callback};
  const fetch=async(url,init)=>{
    calls.push({url,init});
    if(url.includes("delivery?"))return allowEnvelope?json({userId:"recipient",messages:[{id:104,body:"device received"}]}):json({},false);
    if(url.endsWith("/receipts"))return json({ok:true});
    return json({unreadCount:0});
  };
  vm.runInNewContext(worker,{self,fetch,URL,Promise,Number,String,Math,Date,MessageChannel,setTimeout,clearTimeout});
  const push=async data=>{let pending;handlers.push({data:{json:()=>data},waitUntil:p=>pending=p});await pending;};
  await push({id:1,kind:"message",notificationId:42,recipientId:"recipient",body:"New work message"});
  assert.equal(shown.length,1);
  const ack=calls.find(call=>call.url.endsWith("/receipts"));
  assert.deepEqual(JSON.parse(ack.init.body),{kind:"delivered",messageIds:[104],expectedUserId:"recipient"});
  calls.length=0;
  allowEnvelope=false;
  await push({id:2,kind:"message",notificationId:43,recipientId:"recipient"});
  assert.ok(calls.some(call=>call.url.includes("delivery?")));
  assert.ok(!calls.some(call=>call.url.endsWith("/receipts")));
  calls.length=0;
  await push({id:3,kind:"approval",notificationId:44});
  assert.ok(!calls.some(call=>call.url.includes("delivery?")||call.url.endsWith("/receipts")));
});

test("delivery envelope is current-user and conversation scoped, never cached, and bridge is on all dashboard pages",()=>{
  assert.match(route,/requireOverviewAccess\(\)/);
  assert.match(route,/\.eq\("recipient_id", user\.id\)\.in\("id", ids\)/);
  assert.match(route,/\.neq\("sender_id", user\.id\)\.is\("deleted_at", null\)/);
  assert.match(route,/pairs\.has/);
  assert.match(route,/private, no-store/);
  assert.match(controls,/acknowledgeNotificationDelivery\(fetch, ids, userId\)/);
  assert.match(controls,/document\.hidden/);
});

test("delivery endpoint returns only matching, current recipient message envelopes",async()=>{
  const log=[];
  let actor="recipient",authFailure=false,alertFailure=false,messageFailure=false;
  const query=(table)=>{
    const entry={table,calls:[]};log.push(entry);
    const chain={};
    for(const name of ["select","eq","in","not","neq","is","returns"])chain[name]=(...args)=>{entry.calls.push([name,...args]);return chain;};
    chain.then=(resolve)=>resolve(table==="hub_notifications"
      ?{error:alertFailure,data:[{message_id:81,conversation_id:"room-a"},{message_id:82,conversation_id:"room-b"}]}
      :{error:messageFailure,data:[{id:81,conversation_id:"room-a",body:"allowed"},{id:82,conversation_id:"other-room",body:"mismatch"}]});
    return chain;
  };
  const exports={};
  const code=ts.transpileModule(route,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(code,{exports,require:(name)=>name==="../../access"?{requireOverviewAccess:async()=>{
    if(authFailure)throw Error("not authenticated");return {user:{id:actor},client:{from:query}};
  }}:name==="../history-data"?{messageFields:"id,body"}:{},URL,Response});
  const call=path=>exports.GET(new Request("https://hub.example/dashboard/connect/delivery?"+path));
  let result=await call("notifications=11,12&recipient=recipient");
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{userId:"recipient",messages:[{id:81,conversation_id:"room-a",body:"allowed"}]});
  assert.equal(result.headers.get("cache-control"),"private, no-store");
  assert.ok(log[0].calls.some(call=>call[0]==="eq"&&call[1]==="recipient_id"&&call[2]==="recipient"));
  assert.ok(log[1].calls.some(call=>call[0]==="neq"&&call[1]==="sender_id"&&call[2]==="recipient"));
  actor="other";log.length=0;
  result=await call("notifications=11&recipient=recipient");assert.equal(result.status,403);assert.equal(log.length,0);
  actor="recipient";authFailure=true;
  result=await call("notifications=11");assert.equal(result.status,401);
  authFailure=false;alertFailure=true;
  result=await call("notifications=11");assert.equal(result.status,503);
  alertFailure=false;messageFailure=true;
  result=await call("notifications=11");assert.equal(result.status,503);
  result=await call("notifications=abc");assert.equal(result.status,400);
});
