import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require=createRequire(import.meta.url),ts=require("typescript"),root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const source=fs.readFileSync(path.join(root,"src/app/dashboard/connect/active-chat-presence.ts"),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const loaded={exports:{}};new Function("module","exports",compiled)(loaded,loaded.exports);
const {createActiveChatPresence}=loaded.exports;
const flush=async()=>{for(let i=0;i<20;i++)await new Promise(resolve=>setImmediate(resolve));};
function delayedCalls(){const calls=[];return {calls,setter(active){return new Promise((resolve,reject)=>calls.push({active,resolve,reject}));}};}

test("focused activation reconciles hidden state after the delayed request",async()=>{
  const log=delayedCalls(),presence=createActiveChatPresence(log.setter.bind(log));
  presence.update(true);presence.update(false);
  assert.deepEqual(log.calls.map(x=>x.active),[true]);
  log.calls[0].resolve();await flush();
  assert.deepEqual(log.calls.map(x=>x.active),[true,false]);
  log.calls[1].resolve();await presence.whenIdle();
  assert.deepEqual(log.calls.map(x=>x.active),[true,false]);
});

test("conversation unmount during activation ends inactive and cannot replay a queued activation",async()=>{
  const oldLog=delayedCalls(),oldPresence=createActiveChatPresence(oldLog.setter.bind(oldLog));
  oldPresence.update(true);oldPresence.update(false);oldPresence.update(true);oldPresence.dispose();
  const nextLog=delayedCalls(),nextPresence=createActiveChatPresence(nextLog.setter.bind(nextLog));nextPresence.update(true);
  oldLog.calls[0].resolve();await flush();
  assert.deepEqual(oldLog.calls.map(x=>x.active),[true,false]);
  oldLog.calls[1].resolve();await oldPresence.whenIdle();
  assert.deepEqual(nextLog.calls.map(x=>x.active),[true],"new conversation is isolated from old cleanup");
  nextLog.calls[0].resolve();await nextPresence.whenIdle();
});

test("rapid blur/focus transitions serialize and end in the latest desired state",async()=>{
  const log=delayedCalls(),presence=createActiveChatPresence(log.setter.bind(log));
  presence.update(true);presence.update(false);presence.update(true);
  log.calls[0].resolve();await flush();assert.deepEqual(log.calls.map(x=>x.active),[true,false]);
  log.calls[1].resolve();await flush();assert.deepEqual(log.calls.map(x=>x.active),[true,false,true]);
  log.calls[2].resolve();await presence.whenIdle();
});

test("a rejected heartbeat does not block the queued inactive reconciliation",async()=>{
  const log=delayedCalls(),presence=createActiveChatPresence(log.setter.bind(log));
  presence.update(true);presence.update(false);
  log.calls[0].reject(Error("temporary failure"));await flush();
  assert.deepEqual(log.calls.map(x=>x.active),[true,false]);
  log.calls[1].resolve();await presence.whenIdle();
});

test("ReadConversation preserves focused visibility gating, heartbeat, and message-read path",()=>{
  const component=fs.readFileSync(path.join(root,"src/app/dashboard/connect/chat-controls.tsx"),"utf8");
  assert.match(component,/!document\.hidden\s*&&\s*document\.hasFocus\(\)/);
  assert.match(component,/15000/);
  assert.match(component,/readConnectChat\(conversation, through\)/);
  assert.match(component,/presence\.dispose\(\)/);
});

test("01700 checks message kind, body, and deleted_at before changing notification behavior",()=>{
  const migration=fs.readFileSync(path.join(root,"supabase/migrations/20261217001700_connect_active_chat_notifications.sql"),"utf8");
  const preflight=fs.readFileSync(path.join(root,"supabase/checks/connect_active_chat_notifications_preflight.sql"),"utf8");
  for(const column of ["kind","body","deleted_at"]){
    assert.match(migration,new RegExp(`connect_messages' and column_name='${column}'`));
    assert.match(preflight,new RegExp(`'connect_messages','${column}'`));
  }
});
