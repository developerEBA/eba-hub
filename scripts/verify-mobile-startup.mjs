import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
const require=createRequire(import.meta.url);
const source=fs.readFileSync(new URL("../src/app/mobile-startup.tsx",import.meta.url),"utf8");
const exports={};
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require});
const {MobileStartupSplash,mobileStartupScript,mobileStartupStyles,mobileLaunchMedia}=exports;

function browser({mobile=true,path="/dashboard",ready=false}={}){
  let marked=ready,robot=false,obs,raf,timeout,disconnected=false,timeoutMs;
  const root={dataset:{}},events=new Map();
  const document={documentElement:root,readyState:"loading",querySelectorAll:selector=>(marked||(robot&&selector.includes(".eba-dashboard-loading")))?[{closest:()=>null,getClientRects:()=>[{}]}]:[],querySelector:()=>null,addEventListener:(type,fn)=>events.set(type,fn),removeEventListener:type=>events.delete(type)};
  const window={addEventListener:(type,fn)=>events.set(type,fn),removeEventListener:type=>events.delete(type)};
  const ctx={document,window,matchMedia:q=>({matches:mobile&&q===mobileLaunchMedia}),location:{pathname:path},MutationObserver:class{constructor(fn){obs=fn}observe(){}disconnect(){disconnected=true}},requestAnimationFrame:fn=>{raf=fn;return 1},cancelAnimationFrame:()=>{raf=null},setTimeout:(fn,ms)=>{timeout=fn;timeoutMs=ms;return 2},clearTimeout:()=>{timeout=null}};
  vm.runInNewContext(mobileStartupScript,ctx);
  return {root,events,get timeoutMs(){return timeoutMs},get disconnected(){return disconnected},frame(){const f=raf;raf=null;f?.()},ready(){marked=true;obs?.()},showRobot(){robot=true;obs?.()},failOpen(){timeout?.()}};
}
test("desktop and unrelated routes never enable the mobile startup overlay",()=>{
  for(const b of [browser({mobile:false}),browser({path:"/api/private"}),browser({path:"/client"})])assert.equal(b.root.dataset.ebaLaunch,undefined);
});
test("actual startup script releases immediately on core shell readiness, without minimum timer",()=>{
  const b=browser();assert.equal(b.root.dataset.ebaLaunch,"loading");
  b.frame();assert.equal(b.root.dataset.ebaLaunch,"loading");
  b.ready();b.frame();assert.equal(b.root.dataset.ebaLaunch,undefined);assert.equal(b.disconnected,true);
  assert.equal(b.timeoutMs,3000,"only a fail-open guard, never a minimum delay");
});
test("the vector splash hands off to the visible existing robot rather than covering it for seconds",()=>{
  const b=browser();b.frame();assert.equal(b.root.dataset.ebaLaunch,"loading");b.showRobot();b.frame();assert.equal(b.root.dataset.ebaLaunch,undefined);assert.equal(b.disconnected,true);
});
test("already available screen never waits on loader; bfcache and timeout clear overlay",()=>{
  const quick=browser({ready:true});quick.frame();assert.equal(quick.root.dataset.ebaLaunch,undefined);
  const delayed=browser();delayed.failOpen();assert.equal(delayed.root.dataset.ebaLaunch,undefined);
  const replay=browser();replay.events.get("pageshow")({persisted:true});assert.equal(replay.root.dataset.ebaLaunch,undefined);
});
test("launch art is vector-only, brand yellow, reduced motion and mobile guarded",()=>{
  const markup=renderToStaticMarkup(React.createElement(MobileStartupSplash));
  assert.match(markup,/id="eba-mobile-startup"/);
  assert.match(markup,/aria-label="Loading EBA Hub"/);
  assert.match(markup,/eba-startup__track/);
  assert.doesNotMatch(markup,/<img|<video|https?:\/\/[^"]+\.(?:webp|png|gif)/);
  assert.match(mobileStartupStyles,/#E9C574/);
  assert.match(mobileStartupStyles,/prefers-reduced-motion:reduce/);
  assert.match(mobileStartupStyles,/pointer: coarse/);
  assert.match(mobileStartupStyles,/ebaStartupFailOpen 3s step-end forwards/);
  assert.match(mobileStartupStyles,/@keyframes ebaStartupFailOpen.*visibility:hidden;pointer-events:none/);
  assert.ok(Buffer.byteLength(markup+mobileStartupStyles+mobileStartupScript)<10000);
});
test("manifest preserves standalone install identity and the normal robot loader is unchanged",()=>{
  const manifest=fs.readFileSync(new URL("../src/app/manifest.ts",import.meta.url),"utf8");
  const root=fs.readFileSync(new URL("../src/app/layout.tsx",import.meta.url),"utf8");
  const fallback=fs.readFileSync(new URL("../src/app/dashboard/loading.tsx",import.meta.url),"utf8");
  const worker=fs.readFileSync(new URL("../public/sw.js",import.meta.url),"utf8");
  assert.match(manifest,/id: "\/dashboard"/);assert.match(manifest,/start_url: "\/dashboard"/);assert.match(manifest,/display: "standalone"/);assert.match(manifest,/background_color: "#052d24"/);
  assert.match(root,/<MobileStartupSplash\/>\{children\}/);
  assert.match(fallback,/eba-dashboard-loading__robot/);
  assert.match(fallback,/eba-assistant-robot\.webp/);
  assert.match(fallback,/eba-dashboard-loading__eyelid--left/);
  assert.match(fallback,/eba-dashboard-loading__thought/);
  assert.doesNotMatch(fallback,/StartupE|mobileLaunchMedia|eba-startup__track|<picture/);
  assert.doesNotMatch(mobileStartupStyles,/eba-dashboard-loading/);
  assert.doesNotMatch(worker,/caches\.open|caches\.match|cache\.put/,"Never cache private dashboard responses");
  assert.match(worker,/request.mode!=="navigate"/);
});


test("installed Android launch metadata uses newly versioned brand icons and a matching background",()=>{
  const path=new URL("../src/app/manifest.ts",import.meta.url);
  const output={};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:output});
  const value=output.default();
  assert.equal(value.id,"/dashboard");assert.equal(value.start_url,"/dashboard");
  assert.equal(value.display,"standalone");assert.equal(value.background_color,"#052d24");assert.equal(value.theme_color,value.background_color);
  for(const icon of value.icons){
    assert.match(icon.src,/launch-(?:maskable-)?(?:192|512)-20261228\.png$/);
    const image=fs.readFileSync(new URL("../public"+icon.src,import.meta.url));
    const size=Number(icon.sizes.split("x")[0]);
    assert.equal(image.readUInt32BE(16),size);assert.equal(image.readUInt32BE(20),size);
    assert.ok(image.length<30000,"small native launch icon");
  }
  assert.equal(value.icons.filter(icon=>icon.purpose==="maskable").length,2);
  const config=fs.readFileSync(new URL("../next.config.ts",import.meta.url),"utf8");
  assert.match(config,/max-age=0, s-maxage=300, must-revalidate/);
});
