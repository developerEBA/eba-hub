import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import { createRequire } from "node:module";
import vm from "node:vm";
import React from "react";
import { renderToPipeableStream } from "react-dom/server";
import ts from "typescript";
const require=createRequire(import.meta.url);
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const source=read("src/app/dashboard/page.tsx");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
const makeGate=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
const waitFor=async(fn,label)=>{for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error(`Timed out waiting for ${label}`)};
function fixture(role,{eligible=true,denied=false}={}){
 const gates={auth:makeGate(),unread:makeGate(),calendarAuth:makeGate(),core:makeGate(),focus:makeGate(),meetings:makeGate(),recognition:makeGate(),plans:makeGate(),announcements:makeGate()};
 const calls=[];
 const wait=(gate,value,name)=>{calls.push(name);return gates[gate].promise.then(()=>value)};
 const data={data:[],error:null,count:0};
 const client={rpc(name){
  if(name==='connect_unread_counts')return wait('unread',{data:[{unread_count:3}],error:null},name);
  if(name==='announcement_history')return wait('announcements',data,name);
  return wait('core',data,name);
 },from(name){
  let filters={},single=false;
  return {select(){return this},eq(k,v){filters[k]=v;return this},neq(){return this},or(){return this},order(){return this},limit(){return this},not(){return this},overrideTypes(){return this},maybeSingle(){single=true;return this},then(resolve,reject){
   if(name==='period_recognition_results')return wait('recognition',{data:single?null:[],error:null,count:0},name).then(resolve,reject);
   const gate=name==='department_plans'?'plans':'core';
   if(name==='approval_requests'&&role==='Employee')assert.equal(filters.requester_id,'fixture');
   if(name==='approval_requests'&&role==='HOD')assert.equal(filters.assigned_reviewer_id,'fixture');
   return wait(gate,data,name).then(resolve,reject);
  }};
 }};
 const frameExports={};
 const frameSource=ts.transpileModule(read("src/app/dashboard/dashboard-frame.tsx"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const frameImports={'react':React,'react/jsx-runtime':require('react/jsx-runtime'),'next/image':{__esModule:true,default:()=>React.createElement('span')},'./navigation':{DashboardIcon:()=>React.createElement('span')},'./navigation-link':{NavigationLink:({children,...props})=>React.createElement('a',props,children)},'./dashboard-sidebar-state':{},'./theme-preference':{useThemePreference:()=>'light',setThemePreference(){}}};
 vm.runInNewContext(frameSource,{exports:frameExports,require:name=>{if(!Object.hasOwn(frameImports,name))throw Error('Unexpected frame import '+name);return frameImports[name]},console});
 const links=[{key:'overview',label:'Overview',href:'/dashboard',icon:'x'},{key:'connect',label:'Messages',href:'/dashboard/connect',icon:'x'},{key:'calendar',label:'Calendar',href:'/dashboard/calendar',icon:'x'}];
 const shell=({role,focus,children,unreadMessageCount,unreadMessageCountPromise,employeeCalendarAvailablePromise})=>React.createElement('div',{'data-verified-shell':role},React.createElement(frameExports.DashboardFrame,{role,section:'overview',links,unreadMessageCount,unreadMessageCountPromise,employeeCalendarAvailablePromise,brand:'EBA',account:'Account',sidebarAccount:'Profile',focus},children));
 const card=({title,children})=>React.createElement('section',null,React.createElement('h2',null,title),children);
 const comp=(label)=>function FixtureComponent(){return React.createElement('div',null,label)};
 const imports={
  'react':React,'react/jsx-runtime':require('react/jsx-runtime'),'./loading':{__esModule:true,default:comp('original robot fallback')},'next/link':{__esModule:true,default:function TestLink({children}){return React.createElement('a',null,children)}},
  './access':{requireOverviewAccess:async()=>{await gates.auth.promise;if(denied)throw Error('denied');return {role,client,user:{id:'fixture',user_metadata:{name:'Test'}}}}},
  './dashboard-shell':{DashboardShell:shell},'./navigation':{DashboardIcon:()=>React.createElement('span',{'aria-hidden':true}),dashboardNavigation:[{key:'projects',icon:'p'},{key:'connect',icon:'c'}]},
  './overview-card':{OverviewCard:card,OverviewMetrics:({items})=>React.createElement('div',{'data-real-metrics':true},items.map(x=>React.createElement('div',{key:x.label},`${x.label}:${x.value}`)))},
  './calendar/server':{loadOverviewMeetings:()=>wait('meetings',{meetings:[],ready:true,error:null},'upcoming-meetings'),loadTodayFocusMeetings:()=>wait('focus',{meetings:[],ready:true,error:null},'focus-meetings')},
  '../../lib/staff-auth':{getEmployeeCalendarAccess:()=>wait('calendarAuth',eligible?'Employee':null,'calendar-access')},
  './approvals/review':{approvalStatuses:{}},'./approvals/approval-detail':{formatTimestamp:()=>''},'./today-focus':{TodayFocus:comp('real today focus')},
  './today-focus-model':{lagosToday:()=> '2026-12-29',priorityWorkTasks:()=>[],todayFocusAssignedTasks:()=>[]},'./active-projects-model':{activeProjectsHref:()=>'/dashboard/projects'},'./active-projects-query':{loadActiveAssignedProjects:()=>wait('core',{projects:[],error:null},'active-projects')},
  './employee-overview-model':{employeeOverviewTaskBuckets:()=>({assignedToEmployee:[],priorityWork:[]})},'./overview-my-tasks':{OverviewPriorityWork:comp('priority work')},'./calendar/upcoming-meetings':{UpcomingMeetings:comp('real upcoming meetings')},'./games/overview':{GamesOverview:comp('Games')},'./announcements/history-list':{AnnouncementHistoryPreview:comp('real announcements')},'./overview-recognition':{OverviewRecognition:comp('real recognition')},'./hod-overview-model':{assignedHodTasks:()=>[],receivedHodTasks:()=>[]}
 };
 const exports={};vm.runInNewContext(compiled,{exports,require:n=>{if(!Object.hasOwn(imports,n))throw Error('Unexpected import '+n);return imports[n]},Promise,Map,console});
 return {gates,calls,Dashboard:exports.default};
}
for(const role of ['CEO','Admin','HOD','Employee'])test(`${role}: authenticated frame and metrics stream while slow cards remain pending`,async()=>{
 const f=fixture(role),out=new PassThrough();let html='',errors=[];out.on('data',c=>html+=c.toString());
 const finished=new Promise((resolve,reject)=>{out.on('end',resolve);out.on('error',reject)});
 const stream=renderToPipeableStream(React.createElement("div",null,React.createElement(f.Dashboard)),{onShellReady(){stream.pipe(out)},onError(e){errors.push(e)}});
 try{
  await new Promise(r=>setTimeout(r,25));assert.equal(f.calls.length,0,'no queries before access');
  f.gates.auth.resolve();await waitFor(()=>f.calls.includes('connect_unread_counts'),'authenticated unread');
  // Authenticated navigation must paint before either optional count or
  // Employee calendar eligibility is available.
  await waitFor(()=>html.includes(`data-verified-shell="${role}"`),'usable dashboard shell');
  assert.match(html,/aria-label="Messages"/);
  assert.doesNotMatch(html,/3 unread messages/);
  if(role==='Employee')assert.doesNotMatch(html,/aria-label="Calendar"/);
  f.gates.unread.resolve();if(role==='Employee')f.gates.calendarAuth.resolve();
  await waitFor(()=>html.includes('3 unread messages'),'streamed unread badge');
  if(role==='Employee')await waitFor(()=>html.includes('aria-label="Calendar"'),'authorized calendar link');
  assert.match(html,/Loading workspace summary/);assert.match(html,/Loading today’s work/);assert.doesNotMatch(html,/data-real-metrics|real recognition|real upcoming meetings/);
  assert.equal(f.calls.filter(x=>x==='connect_unread_counts').length,1);
  assert.equal(f.calls.filter(x=>x==='employee_project_list').length,1,'task queries shared between focus and metrics');
  f.gates.core.resolve();await waitFor(()=>html.includes('data-real-metrics'),'real metrics before slow cards');
  assert.match(html,/Unread Messages:3/);assert(!html.includes('real recognition'));assert(!html.includes('real upcoming meetings'));
  f.gates.focus.resolve();await waitFor(()=>html.includes('real today focus'),'focus');assert(!html.includes('real recognition'));
  for(const k of ['recognition','meetings','announcements','plans'])f.gates[k].resolve();await finished;
  assert.match(html,/real recognition/);assert.match(html,/real upcoming meetings/);if(role==='HOD')assert.match(html,/real announcements/);
  assert.equal(errors.length,0);
 }finally{for(const gate of Object.values(f.gates))gate.resolve();stream.abort();out.destroy();}
});
test('Employee without Calendar authority never starts either calendar content call',async()=>{
 const f=fixture('Employee',{eligible:false}),out=new PassThrough();let html='';out.on('data',c=>html+=c.toString());const finished=new Promise(r=>out.on('end',r));
 const stream=renderToPipeableStream(React.createElement("div",null,React.createElement(f.Dashboard)),{onShellReady(){stream.pipe(out)}});
 try{for(const g of Object.values(f.gates))g.resolve();await finished;assert.doesNotMatch(html,/aria-label="Calendar"/);assert.match(html,/Calendar is not available/);assert(!f.calls.includes('upcoming-meetings'));assert(!f.calls.includes('focus-meetings'))}finally{stream.abort();out.destroy()}
});
test('shell does not repeat a failed unread-count query and native robot source remains independent',()=>{
 assert.match(read('src/app/dashboard/dashboard-shell.tsx'),/if \(providedUnreadMessageCount === undefined\)/);
 assert.match(read('src/app/dashboard/loading.tsx'),/eba-dashboard-loading__eyelid--left/);
 assert.match(read('src/app/mobile-startup.tsx'),/main\.eba-access,\.eba-dashboard-loading/);
});

test('A rejected access check streams no authenticated frame or private query',async()=>{
 const f=fixture('Employee',{denied:true}),out=new PassThrough();let html='',errors=[];out.on('data',c=>html+=c.toString());
 const done=new Promise(r=>out.on('end',r));const stream=renderToPipeableStream(React.createElement('div',null,React.createElement(f.Dashboard)),{onShellReady(){stream.pipe(out)},onError(e){errors.push(e)}});
 try{f.gates.auth.resolve();await done;assert.equal(f.calls.length,0);assert.doesNotMatch(html,/data-verified-shell|data-real-metrics/);assert(errors.some(e=>e.message==='denied'));}finally{for(const g of Object.values(f.gates))g.resolve();stream.abort();out.destroy();}
});
