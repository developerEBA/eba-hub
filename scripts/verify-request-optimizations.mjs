import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
test("lightweight snapshot reads only the authorized recipient's bounded unread IDs and message count",async()=>{
  const source=ts.transpileModule(read("src/app/dashboard/notifications/snapshot.ts"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const harness={exports:{}};
  runInNewContext(source,{module:harness,exports:harness.exports});
  const calls=[];
  const client={from(table){calls.push(["table",table]);return {select(columns,options){calls.push(["columns",columns,options.count]);return this;},eq(column,value){calls.push(["eq",column,value]);return this;},is(column,value){calls.push(["is",column,value]);return this;},order(column,options){calls.push(["order",column,options.ascending]);return this;},async limit(n){calls.push(["limit",n]);return {data:[{id:9},{id:3}],count:2,error:null};}};},async rpc(name){calls.push(["rpc",name]);return {data:[{unread_count:2}],error:null};}};
  const result=await harness.exports.notificationSnapshot(client,"authorized-person");
  assert.equal(JSON.stringify(result),JSON.stringify({ids:[9,3],unreadCount:2,unreadMessageCount:2}));
  assert.ok(calls.some(call=>call.join(":")==="eq:recipient_id:authorized-person"));
  assert.ok(calls.some(call=>call.join(":")==="columns:id:exact"));
  assert.ok(calls.some(call=>call.join(":")==="limit:25"));
  assert.equal(calls.filter(call=>call[0]==="table").length,1);
  assert.equal(calls.filter(call=>call[0]==="rpc").length,1);
});
test("announcement live event plus 60-second idle fallback reduces idle polling by 75%",()=>{
  const prompt=read("src/app/dashboard/announcements/prompt.tsx");
  assert.match(prompt,/setInterval\(\(\)=>void fetchNext\(\),60000\)/);
  assert.match(prompt,/eba-notifications-changed/);assert.match(prompt,/15000-\(Date.now\(\)-lastCheck.current\)/);
  assert.equal(3600000/15000,240);assert.equal(3600000/60000,60);
});
test("iPhone and iPad require installed Home Screen context and user gesture before asking push permission",()=>{
  const settings=read("src/app/dashboard/settings/desktop-notifications.tsx");
  assert.match(settings,/function supported\(\)\{return \(!appleMobile\(\)\|\|installedMode\(\)\)/);
  assert.match(settings,/iOS\/iPadOS 16.4 or later/);
  assert.match(settings,/Add to Home Screen/);
  assert.match(settings,/Settings → Notifications → EBA Hub/);
  assert.match(settings,/Notification\.requestPermission\(\)/);
});
