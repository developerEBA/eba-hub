/* eslint-disable @typescript-eslint/no-require-imports*/
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const root=path.resolve(__dirname,'..');

test('Tailwind watches only application source, excluding generated snapshots and logs',async()=>{
  const {compile}=require('@tailwindcss/node'),{Scanner}=require('@tailwindcss/oxide');
  const filename=path.join(root,'src/app/globals.css'),sourceRoot=path.join(root,'src');
  const compiler=await compile(fs.readFileSync(filename,'utf8'),{from:filename,base:path.dirname(filename),onDependency(){}});
  assert.equal(compiler.root,null,'Use the explicit @source directive instead of Tailwind auto-detection');
  const scanner=new Scanner({sources:compiler.sources});
  const candidates=scanner.scan();
  const insideSource=filename=>{const relative=path.relative(sourceRoot,path.resolve(filename));return !relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative)};
  assert(scanner.files.length>0);assert(scanner.files.every(insideSource));
  assert(scanner.globs.every(glob=>insideSource(glob.base)),'Root context dependencies can restart the HMR feedback loop');
  assert(scanner.files.some(file=>file.endsWith(path.join('src','app','layout.tsx'))));
  const css=compiler.build(candidates);assert(css.includes('.min-h-full'));assert(css.includes('.antialiased'));
});

test('Production Tailwind reset is emitted as valid CSS and sign-in controls keep EBA styles',async()=>{
  const {compile}=require('@tailwindcss/node');
  const filename=path.join(root,'src/app/globals.css');
  const compiler=await compile(fs.readFileSync(filename,'utf8'),{from:filename,base:path.dirname(filename),onDependency(){}});
  const css=compiler.build(['min-h-full','antialiased']);
  assert.doesNotMatch(css,/@media\s+source\(/,'Tailwind source configuration must not wrap the reset in an invalid media query');
  assert.match(css,/@layer\s+base\s*\{/,'Tailwind Preflight base rules must be emitted');
  assert.match(css,/\*,\s*::after,\s*::before,\s*::backdrop,\s*::file-selector-button\s*\{\s*box-sizing:\s*border-box/s,'Tailwind Preflight box sizing reset must be emitted');
  assert.match(css,/a\s*\{\s*color:\s*inherit/s,'Tailwind Preflight must reset link color');
  assert.match(css,/button,\s*input,\s*select,\s*optgroup,\s*textarea,\s*::file-selector-button\s*\{\s*font:\s*inherit/s,'Tailwind Preflight must reset form control typography');
  assert.match(css,/\.eba-access__form input\s*\{[^}]*box-sizing:\s*border-box/s,'Sign-in inputs must use border-box sizing');
  assert.match(css,/\.eba-access__password button\s*\{[^}]*display:\s*inline-flex/s,'Password visibility control must have scoped EBA button styling');
  assert.match(css,/\.eba-access__panel a:visited\s*\{\s*color:\s*var\(--eba-ivory\)/s,'Visited sign-in links must retain the EBA color');
});

test('Native scrollbar chrome is hidden globally while dashboard scroll regions remain scrollable',()=>{
  const globalCss=fs.readFileSync(path.join(root,'src/app/globals.css'),'utf8');
  const dashboardCss=fs.readFileSync(path.join(root,'src/app/dashboard/dashboard.css'),'utf8');
  const settingsCss=fs.readFileSync(path.join(root,'src/app/dashboard/settings/settings.css'),'utf8');
  assert.match(globalCss,/scrollbar-width:\s*none/,'Firefox must hide native scrollbar tracks');
  assert.match(globalCss,/-ms-overflow-style:\s*none/,'legacy Edge must hide native scrollbar chrome');
  assert.match(globalCss,/\*::-webkit-scrollbar[\s\S]*?display:\s*none[\s\S]*?width:\s*0[\s\S]*?height:\s*0/,'Chrome, Edge and Safari must hide scrollbar tracks and arrows');
  assert.match(dashboardCss,/\.eba-dashboard__main\s*\{[^}]*overflow-y:\s*auto/s,'Dashboard content retains vertical scrolling');
  assert.match(dashboardCss,/\.eba-connect__history\s*\{[^}]*overflow-y:\s*auto/s,'Conversation history retains independent scrolling');
  assert.match(dashboardCss,/\.eba-notifications__body\s*\{[^}]*overflow-y:\s*auto/s,'Notification lists retain independent scrolling');
  assert.match(dashboardCss,/\.eba-submitted-plan__table-wrap\s*\{\s*overflow-x:\s*auto/s,'Wide tables retain horizontal touch and trackpad scrolling');
  assert.match(settingsCss,/\.eba-settings__nav\s*\{[^}]*overflow-x:\s*auto/s,'Settings tabs retain horizontal scrolling');
  assert.doesNotMatch(settingsCss,/scrollbar-width:\s*thin/,'No settings override can restore a visible scrollbar');
});

test('Clients workspace and directory search stay within the available responsive width',()=>{
  const css=fs.readFileSync(path.join(root,'src/app/dashboard/dashboard.css'),'utf8');
  assert.match(css,/\.eba-client-workspace\s*\{[^}]*max-width:\s*none;[^}]*width:\s*100%;[^}]*min-width:\s*0;[^}]*box-sizing:\s*border-box;/s);
  assert.match(css,/\.eba-client-workspace__roster \.eba-clients__search\s*\{[^}]*width:\s*100%;[^}]*min-width:\s*0;[^}]*box-sizing:\s*border-box;/s);
  assert.match(css,/\.eba-client-workspace__roster \.eba-clients__search input\s*\{[^}]*width:\s*100%;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*box-sizing:\s*border-box;/s);
  assert.match(css,/\[data-theme="dark"\] \.eba-dashboard \.eba-client-workspace\s*\{[^}]*--client-surface:[^;]+;[^}]*--client-ink:[^;]+;/s);
});

test('Notification filter mobile rule has valid separate declarations',()=>{
  const css=fs.readFileSync(path.join(root,'src/app/dashboard/dashboard.css'),'utf8');
  assert.equal(css.includes('`r`n'),false,'Generated newline markers must not leak into dashboard CSS');
  assert.match(css,/\.eba-notifications__filters\s*\{\s*display:flex;\s*\}\s*\.eba-notifications__filters button\s*\{[^}]*font-size:\s*\.68rem;/s);
});

test('Setup and daily greeting cards stay in the Overview flow instead of covering chat and task controls',()=>{
  const shell=fs.readFileSync(path.join(root,'src/app/dashboard/dashboard-shell.tsx'),'utf8');
  const install=fs.readFileSync(path.join(root,'src/app/dashboard/pwa-install.tsx'),'utf8');
  const notifications=fs.readFileSync(path.join(root,'src/app/dashboard/settings/desktop-notifications.tsx'),'utf8');
  const css=fs.readFileSync(path.join(root,'src/app/dashboard/dashboard.css'),'utf8')+'\n'+fs.readFileSync(path.join(root,'src/app/globals.css'),'utf8');
  assert.match(shell,/const offerSetup = section === "overview"/);
  assert.match(shell,/\{section==="settings"&&<PwaInstallExperience settings\/>\}/);
  assert.match(shell,/AutomaticNotificationSetup[^\n]*offer=\{offerSetup\}/);
  assert.match(shell,/\{offerSetup&&<MessageOfTheDayEntry userId=\{userId\}\/>\}/);
  assert.match(shell,/<DashboardFrame[\s\S]*?\{offerSetup&&onboarding\}[\s\S]*?\{children\}[\s\S]*?\{!offerSetup&&onboarding\}[\s\S]*?<\/DashboardFrame>/);
  assert.match(install,/if \(installed\) return null/);
  assert.match(notifications,/await reconcileDeviceSubscription\(userId,publicKey\);[\s\S]*?if\(!offer\|\|!mode\)return null/);
  assert.match(css,/\.eba-dashboard__onboarding:empty\s*\{\s*display:none/);
  for(const selector of ['.eba-web-install__banner','.eba-install__compact','.eba-good-vibes','.eba-push-onboarding']){
    const rule=css.match(new RegExp('\\'+selector+'\\s*\\{([^}]+)\\}'))?.[1];
    assert.ok(rule,'Missing card style: '+selector);
    assert.doesNotMatch(rule,/position\s*:\s*fixed|position\s*:\s*absolute/,'An onboarding card may not cover working controls');
  }
});

test('Overview submitted plan links select Department Plans, not My Tasks',()=>{
  const overview=fs.readFileSync(path.join(root,'src/app/dashboard/page.tsx'),'utf8');
  const card=overview.slice(overview.indexOf('title="Submitted department plans"'),overview.indexOf('department: plan.department')+40);
  assert.match(card,/href="\/dashboard\/projects\?tab=department-plans"/);
  assert.match(card,/pathname: "\/dashboard\/projects",\s*query:\s*\{\s*tab: "department-plans",\s*department: plan\.department/);
});

function notificationHarness({remountOnRefresh=true,initialReady=true}={}){
  const filename=path.join(root,'src/app/dashboard/notifications/controls.tsx');
  const compiled=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const timers=new Map(),intervals=new Map(),sources=[];let now=0,nextId=0,effects=[],cleanup,refreshes=0;
  class Source{
    constructor(url){assert.equal(url,'/dashboard/connect/events');this.listeners=new Map();this.closed=false;sources.push(this)}
    addEventListener(name,callback){this.listeners.set(name,callback)}
    removeEventListener(name){this.listeners.delete(name)}
    emit(data){if(!this.closed)this.listeners.get('refresh')?.({data})}
    snapshot(value={ids:[],unreadCount:0,unreadMessageCount:0}){if(!this.closed)this.listeners.get('notification-snapshot')?.({data:JSON.stringify(value)})}
    emitError(){if(!this.closed)this.listeners.get('error')?.({})}
    emitRevoked(){if(!this.closed)this.listeners.get('access-revoked')?.({})}
    close(){this.closed=true;this.listeners.clear()}
  }
  function eventTarget(extra={}){const listeners=new Map();return {...extra,addEventListener(name,callback){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(callback)},removeEventListener(name,callback){listeners.get(name)?.delete(callback)},emit(name,event={}){for(const callback of [...(listeners.get(name)??[])])callback(event)}}}
  const fakeDocument=eventTarget({hidden:false,title:''});
  const fakeWindow=eventTarget();fakeWindow.dispatchEvent=event=>fakeWindow.emit(event.type,event);
  const fakeNavigator={serviceWorker:eventTarget({getRegistration:async()=>null})};
  const runtimeModule={exports:{}};
  const router={refresh(){refreshes++;if(remountOnRefresh){cleanup();mount()}}};
  const sandbox={module:runtimeModule,exports:runtimeModule.exports,EventSource:Source,Event,Date:class extends Date{static now(){return now;}},
    setTimeout(fn,delay){const id=++nextId;timers.set(id,{fn,at:now+delay});return id},clearTimeout(id){timers.delete(id)},
    setInterval(fn,delay){const id=++nextId;intervals.set(id,{fn,delay,at:now+delay});return id},clearInterval(id){intervals.delete(id)},
    document:fakeDocument,window:fakeWindow,navigator:fakeNavigator,
    require(name){if(name==='react')return {useEffect(fn){effects.push(fn)},useRef(value){return {current:value}}};if(name==='next/navigation')return {useRouter:()=>router};if(name==='./actions')return {markNotification(){}};if(name==='./notification-chime')return {NotificationChime:()=>null};if(name==='../connect/notification-delivery')return {acknowledgeNotificationDelivery:async()=>true};if(name==='react/jsx-runtime')return {jsx:()=>null};throw Error('Unexpected rendering-test dependency')},
  };
  vm.runInNewContext(compiled,sandbox,{filename});
  function mount(){effects=[];runtimeModule.exports.NotificationUpdates({userId:'rendering-fixture',unreadCount:0,unreadNotifications:[]});const dispose=effects.map(effect=>effect()).filter(fn=>typeof fn==='function');cleanup=()=>dispose.reverse().forEach(fn=>fn());if(initialReady)sources.at(-1).emit('ready')}
  mount();
  return {get refreshes(){return refreshes},get source(){return sources.at(-1)},get timers(){return timers.size},focus(){fakeWindow.emit('focus')},visible(value){fakeDocument.hidden=!value;fakeDocument.emit('visibilitychange')},push(){fakeNavigator.serviceWorker.emit('message',{data:{type:'eba-push-refresh'}})},unmount(){cleanup()},tick(ms){const end=now+ms;let runs=0;for(;;){const one=[...timers].map(([id,timer])=>({id,timer,repeat:false}));const repeat=[...intervals].map(([id,timer])=>({id,timer,repeat:true}));const next=[...one,...repeat].filter(item=>item.timer.at<=end).sort((a,b)=>a.timer.at-b.timer.at)[0];if(!next)break;if(++runs>100)throw Error('Refresh/remount feedback loop');now=next.timer.at;if(next.repeat){if(intervals.has(next.id))intervals.get(next.id).at+=next.timer.delay}else timers.delete(next.id);next.timer.fn()}now=end}};
}
test('An initial realtime handshake never causes a router refresh',()=>{
  const h=notificationHarness();h.tick(5000);assert.equal(h.refreshes,0);assert.equal(h.timers,0);h.unmount();
});
test('Real notification changes debounce once without a refresh/remount loop',()=>{
  const h=notificationHarness();for(let i=0;i<20;i++)h.source.emit('changed');h.tick(149);assert.equal(h.refreshes,0);h.tick(1);assert.equal(h.refreshes,1);h.tick(5000);assert.equal(h.refreshes,1);h.unmount();
});
test('Reconnect catches missed changes and cleanup cancels pending refreshes',()=>{
  const h=notificationHarness();assert.equal(h.refreshes,0);h.source.emitError();h.source.emit('ready');h.tick(150);assert.equal(h.refreshes,1);h.tick(5000);assert.equal(h.refreshes,1);const source=h.source;source.emit('changed');h.unmount();h.tick(1000);source.emit('changed');h.tick(1000);assert.equal(h.refreshes,1);assert.equal(h.timers,0);
});

test('Routine two-second stream reconnect only refreshes once, even across a fallback poll',()=>{
  const h=notificationHarness({remountOnRefresh:false});
  h.tick(19000);h.source.emitError();h.tick(1000);
  assert.equal(h.refreshes,0,'fallback must wait through the normal reconnect grace period');
  h.tick(1000);h.source.emit('ready');h.tick(150);assert.equal(h.refreshes,1);
  h.source.emit('ready');h.tick(5000);assert.equal(h.refreshes,1,'duplicate ready signals must not refresh');
  h.unmount();assert.equal(h.timers,0);
});

test('69 idle stream rollovers use at most 12 bounded dashboard refreshes; changed snapshots remain immediate',()=>{
  const h=notificationHarness({remountOnRefresh:false});
  for(let i=0;i<69;i++){h.tick(50000);h.source.emitError();h.tick(2000);h.source.snapshot();h.source.emit('ready');h.tick(150);}
  assert.ok(h.refreshes>=11&&h.refreshes<=12,'visible dashboard keeps eventual freshness without per-rollover refresh');
  const idle=h.refreshes;
  h.source.emitError();h.tick(2000);h.source.snapshot({ids:[8],unreadCount:1,unreadMessageCount:1});h.source.emit('ready');h.tick(150);
  assert.equal(h.refreshes,idle+1);
  h.unmount();
});
test('Focus and resume refresh only a stale visible dashboard; hidden time does not poll',()=>{
  const h=notificationHarness({remountOnRefresh:false});
  h.focus();h.tick(150);assert.equal(h.refreshes,0);
  h.visible(false);h.tick(600000);assert.equal(h.refreshes,0);
  h.visible(true);h.source.snapshot();h.source.emit('ready');h.tick(150);assert.equal(h.refreshes,1);
  h.focus();h.tick(150);assert.equal(h.refreshes,1);h.unmount();
});
test('A longer outage still refreshes, polls, and catches up when streaming recovers',()=>{
  const h=notificationHarness({remountOnRefresh:false});
  h.source.emitError();h.tick(2000);h.source.emitError();h.tick(1999);assert.equal(h.refreshes,0);
  h.tick(151);assert.equal(h.refreshes,1);
  h.tick(16000);assert.equal(h.refreshes,2,'disconnected fallback remains every 20 seconds');
  h.source.emit('ready');h.tick(150);assert.equal(h.refreshes,3);
  h.tick(20000);assert.equal(h.refreshes,3,'connected streams disable fallback polling');
  h.unmount();
});

test('An initial failed connection still catches up when it first becomes ready',()=>{
  const h=notificationHarness({remountOnRefresh:false,initialReady:false});
  h.source.emitError();h.tick(2000);h.source.emit('ready');h.tick(150);assert.equal(h.refreshes,1);h.unmount();
});

test('Focus, visibility, service-worker push and realtime changes coalesce; background fallback stays quiet',()=>{
  const h=notificationHarness({remountOnRefresh:false});
  h.visible(false);h.source.emitError();h.tick(20000);assert.equal(h.refreshes,0);
  h.visible(true);h.focus();h.push();h.source.emit('ready');h.source.emit('changed');h.tick(150);assert.equal(h.refreshes,1);
  h.visible(false);assert.equal(h.source.closed,true);h.source.emit('changed');h.push();h.tick(150);assert.equal(h.refreshes,1,'hidden tabs do not rerender; device push remains independent');
  h.visible(true);h.source.snapshot({ids:[7],unreadCount:1,unreadMessageCount:1});h.source.emit('ready');h.tick(150);assert.equal(h.refreshes,2,'resume catches missed changes');
  h.unmount();
});

test('Access revocation refreshes immediately, closes the stream and cancels queued work',()=>{
  const h=notificationHarness({remountOnRefresh:false});
  h.source.emit('changed');h.source.emitError();h.source.emitRevoked();
  assert.equal(h.refreshes,1);assert.equal(h.source.closed,true);assert.equal(h.timers,0);
  h.tick(25000);h.focus();h.push();h.tick(150);assert.equal(h.refreshes,1);h.unmount();
});

test('Only welcome has an automatic install prompt; Settings has a manual action and sign-in none',()=>{
  const home=fs.readFileSync(path.join(root,'src/app/page.tsx'),'utf8');
  const login=fs.readFileSync(path.join(root,'src/app/sign-in/page.tsx'),'utf8');
  assert.match(home,/<div className="eba-web-install"><PwaInstallExperience \/><\/div>/);
  assert.doesNotMatch(login,/PwaInstallExperience|eba-web-install/);
  const shell=fs.readFileSync(path.join(root,'src/app/dashboard/dashboard-shell.tsx'),'utf8');
  assert.match(shell,/\{section==="settings"&&<PwaInstallExperience settings\/>\}/);
  assert.equal((shell.match(/<PwaInstallExperience/g)??[]).length,1);
  assert.match(home,/<main className="eba-home eba-office">\s*<div className="eba-web-install">[\s\S]*?<div className="eba-home__content">/);
  const install=fs.readFileSync(path.join(root,'src/app/dashboard/pwa-install.tsx'),'utf8');
  assert.match(install,/return <aside className="eba-web-install__banner"/);
  assert.match(install,/if \(settings\) return <section className="eba-install-settings"/);
  assert.doesNotMatch(install,/className="eba-install"/);
  assert.match(install,/className="eba-web-install__action" aria-label="Install EBA Hub"/);
  assert.match(install,/className="eba-web-install__dismiss" aria-label="Maybe later"/);
  const globals=fs.readFileSync(path.join(root,'src/app/globals.css'),'utf8');
  assert.match(globals,/\.eba-web-install:empty\s*\{\s*display:none/);
  assert.match(globals,/\.eba-home > \.eba-web-install\s*\{\s*grid-row:1;[^}]*align-self:start/);
  assert.match(globals,/\.eba-web-install__action\s*\{[^}]*min-height:44px/);
  assert.doesNotMatch(globals.match(/\.eba-web-install \s*\{([^}]+)\}/)?.[1]??'',/position\s*:\s*(?:fixed|absolute)/);
});
