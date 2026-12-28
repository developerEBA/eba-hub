import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";

const ui=readFileSync(new URL("../src/app/dashboard/settings/desktop-notifications.tsx",import.meta.url),"utf8");
const js=ts.transpileModule(ui,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const key=Buffer.alloc(65,7).toString("base64url");
const delay=()=>new Promise(resolve=>setImmediate(resolve));

function harness({permission="default",apple=false,installed=false,offer=true,storage=new Map(),postFails=false}={}){
  const states=[],effects=[],listeners=new Map(),session=new Map(),routes=[],calls=[];
  let first=true,cursor=0,subscription=null;
  const adapter=map=>({getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)});
  const targets={addEventListener(name,fn){listeners.set(name,fn)},removeEventListener(name){listeners.delete(name)}};
  const registration={active:{},pushManager:{getSubscription:async()=>subscription,subscribe:async opts=>{
    calls.push("subscribe");
    subscription={endpoint:"https://fcm.googleapis.com/fcm/send/fixture",options:{applicationServerKey:opts.applicationServerKey.buffer},unsubscribe:async()=>true,toJSON:()=>({endpoint:"https://fcm.googleapis.com/fcm/send/fixture",keys:{p256dh:"x",auth:"y"}})};
    return subscription;
  }}};
  const navigator={userAgent:apple?"iPhone":"Android",standalone:installed,serviceWorker:{getRegistration:async()=>registration,register:async()=>{calls.push("register");return registration;}}};
  const window={...targets,PushManager:function(){},matchMedia:()=>({matches:installed}),location:{assign:path=>routes.push(path)},setTimeout,clearTimeout};
  const notification={permission,requestPermission:async()=>{calls.push("permission");notification.permission="granted";return "granted";}};
  const jsx=(type,props)=>({type,props});
  const react={useState(initial){const i=cursor++;if(first)states[i]=initial;return [states[i],value=>{states[i]=typeof value==="function"?value(states[i]):value;}];},useEffect(effect){if(first)effects.push(effect);}};
  const exports={};
  runInNewContext(js,{exports,require:name=>name==="react"?react:name==="react/jsx-runtime"?{jsx,jsxs:jsx}:name==="next/navigation"?{useRouter:()=>({push:path=>routes.push(path)})}:name==="../notifications/badge"?{}:name==="../notifications/notification-chime"?{}:{},navigator,window,document:{...targets,hidden:false},Notification:notification,localStorage:adapter(storage),sessionStorage:adapter(session),fetch:async()=>{calls.push("post");return {ok:!postFails}},atob,Uint8Array,Date,setTimeout,clearTimeout});
  const render=()=>{cursor=0;const card=exports.AutomaticNotificationSetup({userId:"account-a",publicKey:key,setupAvailable:true,offer});first=false;return card;};
  render();for(const effect of effects)effect();
  const settle=async()=>{await delay();await delay();};
  const buttons=()=>render()?.props.children[2].props.children??[];
  return{render,settle,buttons,storage,calls,routes,focus:()=>listeners.get("focus")?.()};
}
test("first-time enable card requests permission only from user action and remains dismissed on focus/navigation",async()=>{
  const device=harness();await device.settle();
  assert.equal(device.render().props.className,"eba-push-onboarding");
  assert.equal(device.calls.includes("permission"),false);
  device.buttons()[1].props.onClick();
  assert.equal(device.render(),null);
  device.focus();await device.settle();assert.equal(device.render(),null);
  const reopened=harness({storage:device.storage});await reopened.settle();assert.equal(reopened.render(),null);
  const fresh=harness();await fresh.settle();await fresh.buttons()[0].props.onClick();await fresh.settle();
  assert.equal(fresh.render(),null);assert.equal(fresh.calls.filter(call=>call==="permission").length,1);assert.equal(fresh.calls.filter(call=>call==="post").length,1);
});
test("blocked and failed registration cards dismiss once while Settings remains actionable",async()=>{
  const blocked=harness({permission:"denied"});await blocked.settle();assert.equal(blocked.buttons()[0].props.children,"Notification settings");
  blocked.buttons()[0].props.onClick();assert.deepEqual(blocked.routes,["/dashboard/settings?section=notifications#browser-alerts-title"]);
  blocked.buttons()[1].props.onClick();blocked.focus();await blocked.settle();assert.equal(blocked.render(),null);
  const failed=harness({permission:"granted",postFails:true});await failed.settle();assert.equal(failed.buttons()[0].props.children,"Repair");
  failed.buttons()[1].props.onClick();failed.focus();await failed.settle();assert.equal(failed.render(),null);
  assert.ok(failed.calls.filter(call=>call==="post").length>=2,"automatic recovery continues even after invitation dismissed");
});
test("iPhone browser offers a single installation path; separately installed app gets independent permission enrollment",async()=>{
  const browser=harness({apple:true});await browser.settle();assert.equal(browser.buttons()[0].props.children,"Notification settings");assert.equal(browser.calls.length,0);
  browser.buttons()[1].props.onClick();browser.focus();await browser.settle();assert.equal(browser.render(),null);
  const installed=harness({apple:true,installed:true,storage:browser.storage});await installed.settle();assert.equal(installed.buttons()[0].props.children,"Enable");
  const nonOverview=harness({offer:false});await nonOverview.settle();assert.equal(nonOverview.render(),null);
  const automatic=harness({offer:false,permission:"granted"});await automatic.settle();assert.equal(automatic.render(),null);assert.equal(automatic.calls.filter(call=>call==="post").length,1);
});
