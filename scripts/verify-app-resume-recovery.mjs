import assert from "node:assert/strict";
import {test} from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const source=fs.readFileSync(new URL("../src/app/dashboard/resume-refresh.ts",import.meta.url),"utf8");
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {createResumeRefresh}=await import("data:text/javascript;base64,"+Buffer.from(js).toString("base64"));
test("brief app-switch never refreshes; stale, cross-tab task changes, and reconnect are coalesced",()=>{
 let now=1000,visible=true,online=true,runs=0,next=0;
 const timers=new Map();
 const c=createResumeRefresh({run:()=>runs++,visible:()=>visible,online:()=>online,clock:()=>now,schedule:(fn,ms)=>{timers.set(++next,{fn,at:now+ms});return next;},cancel:id=>timers.delete(id)});
 const step=ms=>{now+=ms;for(const [id,t] of [...timers])if(t.at<=now){timers.delete(id);t.fn();}};
 visible=false;c.pause();step(10000);visible=true;c.queue();c.queue();step(2000);assert.equal(runs,0);
 visible=false;c.pause();step(61000);online=false;visible=true;c.queue();c.queue(true);step(2000);assert.equal(runs,0);
 online=true;c.queue();c.queue();assert.equal(timers.size,1);step(1000);assert.equal(runs,1);
 c.queue();step(2000);assert.equal(runs,1);
 c.queue(true);c.queue(true);assert.equal(timers.size,1);step(1000);assert.equal(runs,2);
 c.queue(true);visible=false;c.pause();step(1000);assert.equal(runs,2);visible=true;c.queue();step(1000);assert.equal(runs,3);
 c.stop();c.queue(true);step(5000);assert.equal(runs,3);
});
test("worker retries only network document navigation, never caches or transforms private API/files",async()=>{
 const code=fs.readFileSync(new URL("../public/sw.js",import.meta.url),"utf8");
 const handlers={};let count=0,networkError=false,response;
 const self={location:{origin:"https://eba.example"},addEventListener:(name,fn)=>{handlers[name]=fn},registration:{},clients:{}};
 vm.runInNewContext(code,{self,URL,Response,Set,fetch:async req=>{count++;if(networkError)throw Error("aborted");return response??new Response("authorized page",{headers:{"Cache-Control":"private, no-store"}});}});
 function navigate(path,opts={}){let result;const request={url:path.startsWith("http")?path:"https://eba.example"+path,method:"GET",mode:"navigate",destination:"document",...opts};handlers.fetch({request,respondWith:value=>{result=value}});return result;}
 for(const [path,opts] of [["/dashboard/connect/history",{}],["/dashboard/approvals/attachments/private",{}],["/dashboard/calendar/api/123/join",{}],["/dashboard",{mode:"cors",destination:""}],["/dashboard",{method:"POST"}],["https://other.example/dashboard",{}]])assert.equal(navigate(path,opts),undefined);
 assert.equal(count,0);
 assert.equal(await (await navigate("/dashboard")).text(),"authorized page");
 assert.equal(count,1);
 response=new Response("Forbidden",{status:403});assert.equal((await navigate("/dashboard")).status,403);
 response=new Response("Backend unavailable",{status:503});assert.equal(await (await navigate("/dashboard")).text(),"Backend unavailable");
 response=undefined;networkError=true;
 for(const path of ["/dashboard","/dashboard/projects?tab=my-tasks","/dashboard/clients/fictional-id"]){
  const r=await navigate(path);assert.equal(r.status,503);assert.equal(r.headers.get("cache-control"),"no-store");
  const html=await r.text();assert.match(html,/EBA Hub/);assert.match(html,/Connection interrupted/);assert.match(html,/Try again/);
  assert.doesNotMatch(html,/fictional-id|my-tasks|authorized page/);
 }
 assert.doesNotMatch(code,/caches\.open|caches\.match|cache\.put/);
 assert.match(fs.readFileSync(new URL("../src/app/dashboard/app-recovery.tsx",import.meta.url),"utf8"),/serviceWorker\.register\("\/sw\.js"/);
});
