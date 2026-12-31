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
 vm.runInNewContext(code,{self,URL,Response,Set,AbortController,setTimeout,clearTimeout,fetch:async ()=>{count++;if(networkError)throw Error("aborted");return response??new Response("authorized page",{headers:{"Cache-Control":"private, no-store"}});}});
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

test("cold-start navigation preload uses original response once, including unmodified private file and OAuth responses",async()=>{
 const code=fs.readFileSync(new URL("../public/sw.js",import.meta.url),"utf8"), handlers={};let enabled=0,claims=0,failEnable=false,requests=[];
 const self={location:{origin:"https://eba.example"},addEventListener:(name,fn)=>{handlers[name]=fn},registration:{navigationPreload:{enable:async()=>{enabled++;if(failEnable)throw Error("unsupported");}}},clients:{claim:async()=>{claims++;}}};
 vm.runInNewContext(code,{self,URL,Response,Set,AbortController,setTimeout,clearTimeout,fetch:async(request,init)=>{requests.push({request,init});return new Response("live",{headers:{"Cache-Control":"private, no-store"}});}});
 let activation; handlers.activate({waitUntil:value=>activation=value});await activation;assert.deepEqual([enabled,claims],[1,1]);
 failEnable=true;handlers.activate({waitUntil:value=>activation=value});await activation;assert.deepEqual([enabled,claims],[2,2],"preload unavailable must not stop worker claim");
 function navigate(path,{preloadResponse,method="GET",mode="navigate",destination="document"}={}){
  const request={url:path.startsWith("http")?path:"https://eba.example"+path,method,mode,destination,credentials:"include",headers:{Accept:"text/html"}};
  let result;handlers.fetch({request,preloadResponse,respondWith:value=>{result=value}});return {request,result};
 }
 const original=new Response("already authenticated",{headers:{"Cache-Control":"private, no-store"}});
 const streamed=await navigate("/dashboard",{preloadResponse:Promise.resolve(original)}).result;
 assert.equal(streamed,original,"a real response must be returned untouched");assert.equal(requests.length,0);
 const redirect=new Response(null,{status:303,headers:{Location:"https://eba.example/dashboard"}});
 for(const path of ["/api/google/callback","/dashboard/calendar/api/123/join","/dashboard/approvals/attachments/private"]){
  const returned=await navigate(path,{preloadResponse:Promise.resolve(redirect)}).result;
  assert.equal(returned,redirect);assert.equal(requests.length,0,"no duplicate side-effectful GET navigation");
 }
 const absent=navigate("/dashboard",{preloadResponse:Promise.resolve(undefined)});
 assert.equal(await (await absent.result).text(),"live");assert.equal(requests.length,1);assert.equal(requests[0].request,absent.request);assert.ok(requests[0].init.signal);
 for(const options of [{method:"POST"},{mode:"cors",destination:""}])assert.equal(navigate("/dashboard",options).result,undefined);
 assert.equal(navigate("https://other.example/dashboard").result,undefined);
 const unavailable=await navigate("/dashboard",{preloadResponse:Promise.reject(Error("network"))}).result;
 assert.equal(unavailable.status,503);assert.match(await unavailable.text(),/Connection interrupted/);
 await assert.rejects(navigate("/api/google/callback",{preloadResponse:Promise.reject(Error("network"))}).result,/network/);
 assert.equal(requests.length,1,"rejecting preload never repeats the request");
});

test("unresponsive navigation releases the Android launch screen after a bounded wait without caching or replay",async()=>{
 const code=fs.readFileSync(new URL("../public/sw.js",import.meta.url),"utf8"),handlers={};let timer,fetches=0,signal;
 const self={location:{origin:"https://eba.example"},addEventListener:(name,fn)=>{handlers[name]=fn},registration:{navigationPreload:{}},clients:{}};
 vm.runInNewContext(code,{self,URL,Response,Set,AbortController,setTimeout:(fn,ms)=>{assert.equal(ms,12000);timer=fn;return 1;},clearTimeout:()=>{timer=null;},fetch:(_req,init)=>{fetches++;signal=init.signal;return new Promise((_,reject)=>signal.addEventListener("abort",()=>reject(Error("aborted"))));}});
 function navigate(preloadResponse){let result;handlers.fetch({request:{url:"https://eba.example/dashboard",method:"GET",mode:"navigate",destination:"document"},preloadResponse,respondWith:value=>{result=value}});return result;}
 const never=navigate(Promise.resolve(undefined));await new Promise(resolve=>setImmediate(resolve));
 assert.equal(fetches,1);assert.equal(signal.aborted,false);timer();
 const result=await never;assert.equal(result.status,503);assert.match(await result.text(),/Try again/);assert.equal(signal.aborted,true);assert.equal(timer,null);
 let release;
 const pending=navigate(new Promise(resolve=>{release=resolve;}));timer();assert.equal((await pending).status,503);
 release(undefined);await new Promise(resolve=>setImmediate(resolve));assert.equal(fetches,1,"late preload cannot start another navigation");
});
