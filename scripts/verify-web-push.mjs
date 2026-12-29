import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { MessageChannel } from "node:worker_threads";
import { createECDH } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mapBoundedSettled } from "../src/lib/web-push/map-bounded.mjs";
const require=createRequire(import.meta.url),ts=require("typescript");
const files=Object.fromEntries(await Promise.all([
  ["migration","supabase/migrations/20261217001800_web_push_outbox.sql"],
  ["badgeMigration","supabase/migrations/20261218001700_notification_app_badge_counts.sql"],
  ["worker","public/sw.js"],
  ["settings","src/app/dashboard/settings/desktop-notifications.tsx"],
  ["settingsPage","src/app/dashboard/settings/page.tsx"],
  ["settingsCss","src/app/dashboard/settings/settings.css"],
  ["api","src/app/api/web-push/subscriptions/route.ts"],
  ["delivery","src/lib/web-push/delivery.ts"],
  ["sender","src/lib/web-push/sender.ts"],
  ["workerRoute","src/app/api/calendar/sync/route.ts"],
  ["chime","src/app/dashboard/notifications/notification-chime.tsx"],
  ["frame","src/app/dashboard/dashboard-frame.tsx"],
  ["assistant","src/app/dashboard/assistant/assistant.tsx"],
  ["loading","src/app/dashboard/loading.tsx"],
  ["tutorial","src/app/dashboard/games/ludo-tutorial.tsx"],
  ["badge","src/app/dashboard/notifications/badge.ts"],
  ["manifest","src/app/manifest.ts"],
  ["nextConfig","next.config.ts"],
  ["layout","src/app/layout.tsx"],
  ["install","src/app/dashboard/pwa-install.tsx"],
  ["shell","src/app/dashboard/dashboard-shell.tsx"],
  ["logout","src/app/dashboard/logout-control.tsx"],
  ["notificationBell","src/app/dashboard/notifications/bell.tsx"],
  ["notificationBellClient","src/app/dashboard/notifications/bell-client.tsx"],
  ["notificationApi","src/app/dashboard/notifications/api/route.ts"],
  ["pushAccountGuard","src/app/dashboard/settings/desktop-notifications.tsx"],
  ["notificationData","src/app/dashboard/notifications/data.ts"],
].map(async([key,path])=>[key,await readFile(path,"utf8")])));

test("outbox deduplicates existing inbox events and only queues subscribed recipients",()=>{
  assert.match(files.migration,/unique\(notification_id,subscription_id,event_type\)/);
  assert.match(files.migration,/web_push_enqueue_after_notification/);
  assert.match(files.migration,/web_push_enqueue_badge_after_read/);
  assert.match(files.migration,/where s\.user_id=new\.recipient_id/);
  assert.match(files.migration,/web_push_recipient_is_current/);
  assert.match(files.migration,/connect_user_can_read\(p_person,v_conversation_id\)/);
  assert.match(files.migration,/to_jsonb\(n\)/);
  assert.doesNotMatch(files.migration,/\bn\.game_room_id\b/);
  assert.match(files.migration,/web_push_try_uuid/);
  assert.match(files.migration,/m\.conversation_id=v_conversation_id/);
  assert.match(files.migration,/r\.message_id=v_message_id/);
  const recipientHelper=files.migration.slice(files.migration.indexOf("create function eba_private.web_push_recipient_is_current"),files.migration.indexOf("revoke all on function eba_private.web_push_try_uuid"));
  assert.doesNotMatch(recipientHelper,/\b(?:recipient|message_id|conversation_id|approval_id|client_message_id|game_room_id|task_reminder_id|calendar_occurrence_id|calendar_revision|calendar_lead|type_count)\s+(?:uuid|bigint|integer)/);
  assert.match(files.migration,/web_push_approval_visible/);
  assert.match(files.migration,/requester_id.*person::text/s);
  assert.match(files.migration,/o\.reminder_revision=v_calendar_revision/);
  assert.match(files.migration,/p_person=any\(o\.attendee_ids\) or \(o\.organizer_id=p_person/);
  assert.match(files.migration,/claim_token=gen_random_uuid\(\)/);
  assert.match(files.migration,/q\.claim_token=p_claim_token/);
  assert.match(files.migration,/return coalesce\(v_updated,false\)/);
  assert.match(files.migration,/from public,anon,authenticated,service_role/);
  assert.match(files.migration,/event_type='badge'\)\)/);
});
test("read-only deployment checks cover optional game fields and the claim-token RPC",async()=>{
  const [preflight,verification,postgresTests]=await Promise.all([
    readFile("supabase/checks/web_push_preflight.sql","utf8"),
    readFile("supabase/checks/web_push_verification.sql","utf8"),
    readFile("supabase/tests/web_push_outbox_regression.sql","utf8"),
  ]);
  assert.match(preflight,/game_room_id_available/);
  assert.doesNotMatch(preflight,/game_room_id.*required/i);
  assert.match(preflight,/kind.*body.*deleted_at/s);
  assert.match(verification,/web_push_finish_outbox\(bigint,uuid,text,text\)/);
  assert.match(verification,/web_push_recipient_is_current\(jsonb,uuid,boolean\)/);
  for(const scenario of ["missing game_room_id","stale calendar","HOD approval","subscription change","stale finalization"])
    assert.ok(postgresTests.toLowerCase().includes(scenario.toLowerCase()),`PostgreSQL regression scenario: ${scenario}`);
  assert.match(postgresTests,/actual message branch for unread, read, and badge messages/);
  assert.match(postgresTests,/web_push_recipient_is_current\(v_payload/);
});
test("subscriptions are authenticated, same-origin, device-bound and account changes clear old endpoints",()=>{
  assert.match(files.api,/sameOrigin\(request\)/);
  assert.match(files.api,/getActiveAccountRole/);
  assert.match(files.api,/upsert\(/);
  assert.match(files.settings,/Notification\.requestPermission\(\)/);
  assert.match(files.settings,/previous!==userId/);
  assert.match(files.settings,/unsubscribe\(\)/);
  assert.match(files.settings,/state\.permission==="denied"/);
  assert.match(files.settings,/state\.permission==="denied"\?"Blocked"/);
  assert.match(files.logout,/cleanupPushBeforeLogout\(\);await signOutStaff\(\)/);
  assert.match(files.delivery,/status===404\|\|status===410/);
  assert.match(files.delivery,/attempts>=8/);
});
test("Settings keeps browser alerts as an inline control without the desktop-notifications banner",()=>{
  assert.match(files.settings,/className="eba-notification-control"/);
  assert.match(files.settings,/aria-labelledby="browser-alerts-title"/);
  assert.doesNotMatch(files.settings,/Desktop notifications|Setup pending|Retry|<summary>Help<\/summary>/);
  assert.match(files.settingsPage,/notificationControl = <BrowserAlertsPreference/);
  assert.match(files.settingsPage,/GoodVibesPreference/);
  assert.match(files.settingsCss,/\.eba-notification-control__header \{[^}]*display:grid/s);
  assert.doesNotMatch(files.settingsCss,/eba-push-settings/);
  assert.match(files.settings,/useState<State>\(\{permission:"default",setup:"checking"/);
  assert.match(files.settings,/state\.setup==="enabled"\?/);
  assert.match(files.settings,/state\.permission==="denied"\?"blocked":state\.setup/);
  assert.match(files.settings,/aria-controls="browser-alerts-manage"/);
  assert.match(files.settings,/Browser permission/);
  assert.match(files.settings,/Push subscription/);
  assert.match(files.settings,/Notification\.permission==="granted"\?"granted":await Notification\.requestPermission\(\)/);
  assert.match(files.settings,/setupAvailable:boolean/);
  assert.match(files.settings,/if\(response\?\.ok\)/);
  assert.match(files.settings,/await reconcileDeviceSubscription\(userId,publicKey\)/);
  assert.doesNotMatch(files.settings,/WEB_PUSH_VAPID|private key|service database client/);
  assert.match(files.settings,/cleanupPushBeforeLogout/);
  assert.match(files.settings,/localStorage\.getItem\(accountKey\)/);
  assert.match(files.shell,/PushAccountGuard userId=\{userId\}/);
  assert.match(files.shell,/\{section==="settings"&&<PwaInstallExperience settings\/>\}/);
  assert.match(files.shell,/AutomaticNotificationSetup userId=\{userId\}/);
  assert.match(files.shell,/MessageOfTheDayEntry userId=\{userId\}/);
  assert.match(files.settings,/previous===userId&&lastRegistration\?\.userId===userId/);
  assert.match(files.settings,/navigator\.serviceWorker\.ready/);
  assert.match(files.settings,/dismissalKey\(userId\)/);
  assert.match(files.settings,/pushManager\.getSubscription\(\)/);
  assert.match(files.api,/sender configuration incomplete/);
  assert.match(files.api,/database registration failed/);
});
test("service worker uses generic previews, safe same-origin dashboard routes and retry dedupe",()=>{
  assert.match(files.worker,/const eventId=Number\.isSafeInteger\(data\.id\)&&data\.id>0\?/);
  assert.match(files.worker,/const tag=`eba-hub-\$\{category\}-\$\{eventId\}`/);
  assert.match(files.worker,/existing\.length\)\{refresh\(\);await Promise\.all\(\[badgeUpdate,confirmDelivery\(\)\]\);return/);
  assert.match(files.worker,/if\(data\.kind==="badge"\)\{refresh\(\);await badgeUpdate;return/);
  assert.match(files.worker,/startsWith\("\/dashboard\/"\)/);
  assert.match(files.worker,/client\.navigate\(target\.href\)/);
  assert.doesNotMatch(files.worker,/caches\.open|caches\.match|cache\.put/);
  assert.match(files.worker,/request.mode!=="navigate"/);
  assert.match(files.sender,/Content-Encoding":"aes128gcm/);
  assert.match(files.sender,/redirect:"error"/);
});
test("push-only worker mode remains separate from calendar and task jobs",()=>{
  const branch=files.workerRoute.slice(files.workerRoute.indexOf('if(mode==="web-push-only")'),files.workerRoute.indexOf("// Run task reminders first"));
  assert.match(branch,/deliverWebPushBatch/);
  assert.doesNotMatch(branch,/runTaskDeadlineReminders|runCalendarCycle|runGoogleImport|runCallEnding/);
  assert.match(files.workerRoute,/mode!=="good-vibes-only"/);
  const workOnly=files.workerRoute.slice(files.workerRoute.indexOf('if(mode==="work-push-only")'),files.workerRoute.indexOf('if(mode==="good-vibes-only")'));
  assert.match(workOnly,/deliverWebPushBatch/);
  assert.doesNotMatch(workOnly,/deliverGoodVibesBatch|runTaskDeadlineReminders|runCalendarCycle|runGoogleImport|runCallEnding/);
  const goodVibesOnly=files.workerRoute.slice(files.workerRoute.indexOf('if(mode==="good-vibes-only")'),files.workerRoute.indexOf('if(mode==="web-push-only")'));
  assert.match(goodVibesOnly,/deliverGoodVibesBatch/);
  assert.doesNotMatch(goodVibesOnly,/deliverWebPushBatch|runTaskDeadlineReminders|runCalendarCycle|runGoogleImport|runCallEnding/);
});
test("push batches deliver with bounded parallelism and isolate one failed job",async()=>{
  let active=0,maxActive=0,finished=0;
  const results=await mapBoundedSettled(Array.from({length:12},(_,i)=>i),4,async(value)=>{
    active++;maxActive=Math.max(maxActive,active);
    await new Promise(resolve=>setTimeout(resolve,value===2?25:8));
    active--;finished++;
    if(value===2)throw new Error("provider failure");
    return value*2;
  });
  assert.equal(maxActive,4,"only four provider requests run at once");
  assert.equal(finished,12,"one rejection does not stop later claimed jobs");
  assert.deepEqual(results[0],{status:"fulfilled",value:0});
  assert.equal(results[2].status,"rejected");
  assert.equal(results[11].status,"fulfilled");
  assert.match(files.delivery,/WEB_PUSH_CONCURRENCY\s*=\s*8/);
  assert.match(files.delivery,/mapBoundedSettled\(data\?\?\[\]/);
  assert.match(files.delivery,/unreadNotificationCounts\.get\(person\)/);
  assert.match(files.delivery,/unreadNotificationCounts\.set\(person,pending\)/);
  assert.match(files.delivery,/finalize\(row,"skipped",`http_\$\{status\}`\)/);
  const combinedMode=files.workerRoute.slice(files.workerRoute.indexOf('if(mode==="web-push-only")'),files.workerRoute.indexOf("// Run task reminders first"));
  assert(combinedMode.indexOf("deliverWebPushBatch(50)")<combinedMode.indexOf("deliverGoodVibesBatch(10)"),"ordinary work notifications are delivered before Good Vibes scheduling/delivery");
});
test("message badges are scoped and sound deduplicates across tabs",()=>{
  assert.match(files.shell,/connect_unread_counts/);
  assert.match(files.badge,/browser\.setAppBadge\(count\)/);
  assert.match(files.badge,/browser\.clearAppBadge\(\)/);
  assert.match(files.badge,/priorUser && priorUser !== userId/);
  assert.doesNotMatch(files.frame,/setAppBadge|clearAppBadge/);
  assert.match(files.delivery,/web_push_unread_notification_count/);
  assert.match(files.sender,/unreadNotifications/);
  assert.match(files.badgeMigration,/n\.read_at is null/);
  assert.match(files.badgeMigration,/connect_is_active\(p_person\)/);
  assert.match(files.notificationBellClient,/setCount\(result\.unreadCount\);\s*void syncNotificationBadge\(userId, result\.unreadCount\);/);
  assert.match(files.notificationBellClient,/setCount\(initialCount\)/);
  assert.doesNotMatch(files.notificationBellClient,/countDelta|lastCountProp/);
  assert.match(files.notificationApi,/export async function GET\(\)/);
  assert.match(files.notificationApi,/select\("id", \{ count: "exact", head: true \}\)/);
  assert.match(files.notificationApi,/Cache-Control": "private, no-store/);
  const pushAccountGuard=files.pushAccountGuard.slice(files.pushAccountGuard.indexOf("export function PushAccountGuard"),files.pushAccountGuard.indexOf("export function AutomaticNotificationSetup"));
  assert.doesNotMatch(pushAccountGuard,/clearNotificationBadge\(\)/);
  assert.match(files.settings,/await clearNotificationBadge\(\)/);
  assert.match(files.chime,/localStorage\.getItem\(key\)/);
  assert.match(files.chime,/eba-hub-notification-sound/);
});
test("shared dashboard shell reuses active identity and notification rows return the exact badge count in one query",()=>{
  assert.match(files.shell,/const actor = await accountActor\(\)/);
  assert.match(files.shell,/NotificationBell role=\{role\} unreadMessageCount=\{unreadMessageCount\} actor=/);
  assert.match(files.notificationBell,/loadNotificationRows\(client, user\.id, \{ unreadOnly: true, limit: 25, count: true \}\)/);
  assert.doesNotMatch(files.notificationBell,/select\("id", \{ count: "exact", head: true \}\)/);
  assert.match(files.notificationData,/select\(columns, options\.count \? \{ count: "exact" \} : undefined\)/);
});

test("Badging API sync clears on zero and account changes before setting the new count",async()=>{
  const js=ts.transpileModule(files.badge,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const stored=new Map(),calls=[],badgeModule={exports:{}};
  const navigator={setAppBadge:async count=>calls.push(["set",count]),clearAppBadge:async()=>calls.push(["clear"])};
  const localStorage={getItem:key=>stored.get(key)??null,setItem:(key,value)=>stored.set(key,value)};
  vm.runInNewContext(js,{module:badgeModule,exports:badgeModule.exports,navigator,localStorage,Number});
  await badgeModule.exports.syncNotificationBadge("account-a",4);
  await badgeModule.exports.syncNotificationBadge("account-a",0);
  await badgeModule.exports.syncNotificationBadge("account-b",2);
  assert.deepEqual(calls,[["set",4],["clear"],["clear"],["set",2]]);
});

test("badge updates serialize so delayed unread counts cannot override a later read or logout clear",async()=>{
  const js=ts.transpileModule(files.badge,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const stored=new Map(),calls=[],badgeHarness={exports:{}};let release;
  const navigator={setAppBadge:count=>{calls.push(["set-start",count]);return new Promise(resolve=>{release=()=>{calls.push(["set-finish",count]);resolve();};});},clearAppBadge:async()=>calls.push(["clear"])};
  const localStorage={getItem:key=>stored.get(key)??null,setItem:(key,value)=>stored.set(key,value),removeItem:key=>stored.delete(key)};
  vm.runInNewContext(js,{module:badgeHarness,exports:badgeHarness.exports,navigator,localStorage,Number,Promise});
  const stale=badgeHarness.exports.syncNotificationBadge("account-a",7);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[["set-start",7]],"the first native badge call has started and is deliberately delayed");
  const cleared=badgeHarness.exports.clearNotificationBadge();
  release();
  await Promise.all([stale,cleared]);
  assert.deepEqual(calls,[["set-start",7],["set-finish",7],["clear"]],"the newest logout clear runs last");
  assert.equal(stored.size,0,"logout removes the remembered badge account");
});

test("revalidated install metadata keeps one PWA identity and branded icons",()=>{
  assert.match(files.manifest,/id:\s*"\/dashboard"/);
  assert.match(files.manifest,/start_url:\s*"\/dashboard"/);
  assert.match(files.manifest,/scope:\s*"\/"/);
  assert.match(files.manifest,/display:\s*"standalone"/);
  assert.match(files.manifest,/eba-hub-launch-192-20261228\.png/);
  assert.match(files.manifest,/eba-hub-launch-512-20261228\.png/);
  assert.match(files.nextConfig,/source:\s*"\/manifest\.webmanifest"/);
  assert.match(files.nextConfig,/public, max-age=0, s-maxage=300, must-revalidate/);
  assert.doesNotMatch(files.worker,/caches\.open|caches\.match|cache\.put/);
  assert.match(files.worker,/request.mode!=="navigate"/);
  assert.match(files.frame,/fetchPriority="high"/);
  assert.doesNotMatch(files.assistant,/\bpriority\s*\/?\s*>/);
  assert.doesNotMatch(files.loading,/\bpriority\s*\/?\s*>/);
  assert.doesNotMatch(files.tutorial,/\bpriority\s*\/?\s*>/);
  assert.match(files.layout,/eba-hub-icon-16-20261219\.png/);
  assert.match(files.layout,/eba-hub-icon-32-20261219\.png/);
  assert.match(files.layout,/eba-hub-icon-48-20261219\.png/);
  assert.match(files.layout,/eba-hub-launch-apple-180-20261228\.png/);
  assert.match(files.install,/register\("\/sw\.js",\s*\{\s*scope:\s*"\/"/);
  assert.match(files.install,/updateViaCache:\s*"none"/);
  assert.match(files.settings,/updateViaCache:\s*"none"/);
  assert.match(files.install,/eba-hub-launch-192-20261228\.png/);
  assert.match(files.worker,/eba-hub-icon-192-20261219\.png/);
});

test("PWA install onboarding survives browser storage, captures the native event before hydration, and offers manual install instructions",()=>{
  assert.match(files.layout,/beforeinstallprompt[\s\S]*?__ebaHubInstallPrompt[\s\S]*?eba-hub-install-prompt/);
  assert.match(files.install,/__ebaHubInstallPrompt/);
  assert.match(files.install,/eba-pwa-install-snoozed-until/);
  assert.match(files.install,/eba-pwa-install-snoozed-session/);
  assert.match(files.install,/eba-pwa-install-confirmed:v1/);
  assert.match(files.install,/eba-pwa-install-offer-dismissed:v1/);
  assert.match(files.install,/setVisible\(!settings && !present && !offerDismissed\(\)\)/);
  assert.match(files.install,/if \(!visible\) return notice[^;]*: null/);
  assert.match(files.install,/getInstalledRelatedApps/);
  assert.match(files.manifest,/related_applications: \[\{ platform: "webapp", url: "\/manifest\.webmanifest", id: "https:\/\/eba-hub\.vercel\.app\/dashboard" \}\]/);
  assert.match(files.manifest,/prefer_related_applications: false/);
  assert.doesNotMatch(files.install,/eba-install__compact|count\s*>=\s*3/);
  assert.match(files.install,/display-mode:\s*standalone/);
  assert.match(files.install,/if \(installed\) return null;[\s\S]*?if \(settings\) return/);
  assert.match(files.install,/Install EBA Hub/);
  assert.match(files.install,/Maybe later/);
  assert.match(files.install,/Tap Share, then choose Add to Home Screen/);
  assert.match(files.install,/Android/i);
  assert.match(files.install,/Choose Install EBA Hub from the address bar or the Edge menu/);
  assert.match(files.shell,/\{section==="settings"&&<PwaInstallExperience settings\/>\}/);
});

test("real service-worker handler delivers native alerts, suppresses duplicate sound, badges silently, and focuses authorized pages",async()=>{
  const handlers={},shown=[],badges=[],messages=[],navigated=[],badgeFetches=[];let authoritativeCount=4;
  const activeTags=new Set();
  const registration={skipWaiting:async()=>{},showNotification:async(title,opts)=>{shown.push({title,...opts});activeTags.add(opts.tag);},getNotifications:async({tag}={})=>activeTags.has(tag)?[{tag}]:[],setAppBadge:async(n)=>badges.push(n),clearAppBadge:async()=>badges.push(0)};
  let clients=[];
  const self={location:{origin:"https://hub.example"},registration,addEventListener:(name,fn)=>handlers[name]=fn,
    clients:{matchAll:async()=>clients,openWindow:async(url)=>navigated.push(url)}};
  const fetch=async(url,options)=>{badgeFetches.push({url,options});return {ok:true,status:200,json:async()=>({unreadCount:authoritativeCount})};};
  vm.runInNewContext(files.worker,{self,URL,Promise,Number,String,Math,Date,MessageChannel,setTimeout,clearTimeout,fetch});
  const push=async(data)=>{let pending;handlers.push({data:{json:()=>data},waitUntil:p=>pending=p});await pending;};
  clients=[{visibilityState:"visible",focused:true,focus:async()=>{},postMessage:(message,ports)=>{messages.push(message);if(message.type==="eba-notification-sound-query")ports[0].postMessage({handled:true});}}];
  await push({id:1,notificationId:17,kind:"message",body:"You have a new message",path:"/dashboard/connect",unreadMessages:200,unreadNotifications:3});
  assert.equal(shown.length,1,"a native alert is shown even while the app is foreground");
  assert.equal(shown[0].silent,true,"native sound is silenced only when the page confirms playing its own chime");
  assert.equal(messages.find(item=>item.type==="eba-push-refresh").unreadMessages,200);
  assert.ok(messages.some(item=>item.type==="eba-notification-native"&&item.notificationId===17));
  assert.equal(badges.at(-1),4,"background sync uses the authenticated current count, not a stale push payload or message count");
  assert.equal(badgeFetches[0].url,"/dashboard/notifications/api");
  assert.equal(badgeFetches[0].options.credentials,"same-origin");
  assert.equal(badgeFetches[0].options.cache,"no-store");
  clients=[];
  authoritativeCount=0;
  await push({id:2,kind:"badge",body:"badge only",path:"/dashboard",unreadMessages:0,unreadNotifications:0});
  assert.equal(shown.length,1,"read-count changes do not become desktop alerts");
  assert.equal(badges.at(-1),0,"zero clears the installed-app badge");
  clients=[{visibilityState:"hidden",postMessage:message=>messages.push(message)}];
  const fetchCountBeforeGoodVibes=badgeFetches.length;
  authoritativeCount=6;
  await push({id:3,kind:"good_vibes",body:"Smile",path:"/dashboard",unreadMessages:0,unreadNotifications:99});
  assert.equal(badges.at(-1),0,"Good Vibes do not change the important-alert badge");
  assert.equal(badgeFetches.length,fetchCountBeforeGoodVibes,"Good Vibes do not reconcile the notification badge");
  assert.equal(messages.at(-1).unreadNotifications,undefined,"Good Vibes badge values are ignored in foreground messages too");
  assert.equal(shown.at(-1).title,"EBA Good Vibes");
  assert.equal(shown.at(-1).silent,false,"Good Vibes is a native audible-per-OS alert");
  clients=[];
  authoritativeCount=5;
  await push({id:4,kind:"message",body:"You have a new message",path:"/dashboard/connect",unreadMessages:3,unreadNotifications:5});
  assert.equal(shown.length,3);
  assert.equal(shown[2].body,"You have a new message");
  assert.equal(shown[2].tag,"eba-hub-message-4");
  assert.equal(shown[2].silent,false,"background work alert follows OS sounds");
  assert.equal(badges.at(-1),5);
  await push({id:4,kind:"message",body:"A retry of the same event",path:"/dashboard/connect",unreadMessages:3,unreadNotifications:5});
  assert.equal(shown.length,3,"same-event push retries do not create a second visible notification");
  await push({id:5,kind:"approval",body:"A different event",path:"/dashboard/approvals",unreadMessages:3,unreadNotifications:6});
  assert.equal(shown.length,4,"a different work event remains individually visible");
  assert.equal(shown[3].tag,"eba-hub-approval-5");
  assert.equal(badges.at(-1),5,"a delayed push cannot replace the live badge with its older payload count");
  assert.notEqual(shown[2].tag,shown[3].tag,"distinct work events never share an overwrite tag");
  clients=[{visibilityState:"visible",focused:true,postMessage:(message,ports)=>{if(message.type==="eba-notification-sound-query")ports[0].postMessage({handled:false});}}];
  await push({id:6,notificationId:18,kind:"task",body:"Work alert",path:"/dashboard/projects"});
  assert.equal(shown.at(-1).silent,false,"foreground without unlocked audio still receives OS sound");
  let focused=0;
  clients=[{url:"https://hub.example/dashboard",navigate:async url=>navigated.push(url),focus:async()=>focused++}];
  let clickPromise;handlers.notificationclick({notification:{data:{path:"/dashboard/approvals?request=private"},close(){}},waitUntil:p=>clickPromise=p});await clickPromise;
  assert.equal(focused,1);
  assert.equal(navigated.at(-1),"https://hub.example/dashboard/approvals?request=private");
});

test("VAPID payload encryption and request headers execute with a mocked push transport",async()=>{
  const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
  const source=await readFile(path.join(root,"src/lib/web-push/sender.ts"),"utf8");
  const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const senderModule={exports:{}};let captured;
  const ecdh=()=>{const key=createECDH("prime256v1");key.generateKeys();return key;};
  const vapid=ecdh(),client=ecdh();
  const old={...process.env,fetch:globalThis.fetch};
  process.env.WEB_PUSH_VAPID_PUBLIC_KEY=vapid.getPublicKey().toString("base64url");
  process.env.WEB_PUSH_VAPID_PRIVATE_KEY=vapid.getPrivateKey().toString("base64url");
  process.env.WEB_PUSH_VAPID_SUBJECT="mailto:push@example.test";
  globalThis.fetch=async(_url,options)=>{captured=options;return {status:201};};
  try{
    const endpointSource=await readFile(path.join(root,"src/lib/web-push/endpoint.ts"),"utf8");
    const endpoints={exports:{}};vm.runInNewContext(ts.transpileModule(endpointSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{module:endpoints,exports:endpoints.exports,require,Buffer,URL,TextDecoder});
    const sandbox={module:senderModule,exports:senderModule.exports,require:(name)=>name==="server-only"?{}:name==="./endpoint"?endpoints.exports:require(name),Buffer,URL,AbortSignal,process,fetch:globalThis.fetch,console};
    vm.runInNewContext(js,sandbox);
    const status=await senderModule.exports.sendWebPush({outbox_id:42,endpoint:"https://fcm.googleapis.com/fcm/send/mock",p256dh:client.getPublicKey().toString("base64url"),auth_key:Buffer.alloc(16,7).toString("base64url"),kind:"message",title:"EBA Hub",body:"You have a new message",target_path:"/dashboard/connect",unread_messages:4});
    assert.equal(status,201);
    assert.equal(captured.headers["Content-Encoding"],"aes128gcm");
    assert.match(captured.headers.Authorization,/^vapid t=/);
    assert.ok(Buffer.isBuffer(captured.body)&&captured.body.length>100,"payload is encrypted with a record header");
    assert.equal(captured.redirect,"error");
  }finally{globalThis.fetch=old.fetch;for(const name of ["WEB_PUSH_VAPID_PUBLIC_KEY","WEB_PUSH_VAPID_PRIVATE_KEY","WEB_PUSH_VAPID_SUBJECT"]){if(Object.hasOwn(old,name))process.env[name]=old[name];else delete process.env[name];}}
});

test("installed-device reconciliation waits for worker activation, repairs registration and keeps device owner isolation",async()=>{
  const source=files.settings+'\nexport {reconcileDeviceSubscription,clearCurrentSubscription};';
  const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const key=Buffer.alloc(65,7).toString("base64url");
  const makeDevice=({oldOwner="",endpoint="https://fcm.googleapis.com/fcm/send/phone",allow=true}={})=>{
    const calls=[],storage=new Map(oldOwner?[["eba-web-push-account",oldOwner]]:[]);let current=null,active=false,waitCount=0,fail=false;
    const registration={get active(){return active?{}:null;},pushManager:{
      getSubscription:async()=>current,
      subscribe:async options=>{assert.equal(active,true,"must wait for active service worker before subscribing");assert.equal(options.userVisibleOnly,true);calls.push("subscribe");current={endpoint,options:{applicationServerKey:options.applicationServerKey.buffer},unsubscribe:async()=>{calls.push("unsubscribe");current=null;return true;},toJSON:()=>({endpoint,keys:{p256dh:"fixture",auth:"fixture"}})};return current;}
    }};
    const navigator={serviceWorker:{register:async()=>registration,get ready(){waitCount++;return Promise.resolve().then(()=>{active=true;return registration;});},getRegistration:async()=>registration}};
    const settingsModule={exports:{}};
    const context={module:settingsModule,exports:settingsModule.exports,require:name=>name==="react"?{}:name==="react/jsx-runtime"?{}:name==="../notifications/badge"?{clearNotificationBadge:async()=>calls.push("clear-badge")}:name==="../notifications/notification-chime"?{}:require(name),
      navigator,window:{PushManager:function(){},setTimeout,clearTimeout,matchMedia:()=>({matches:true})},Notification:{permission:allow?"granted":"denied"},localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},fetch:async(url,opts)=>{calls.push([opts.method,url,JSON.parse(opts.body)]);return {ok:!fail};},atob,Date,Promise,Uint8Array};
    vm.runInNewContext(js,context);
    return {api:settingsModule.exports,calls,storage,waits:()=>waitCount,fail:value=>{fail=value;}};
  };
  const phone=makeDevice(),desktop=makeDevice({endpoint:"https://fcm.googleapis.com/fcm/send/desktop"});
  assert.equal(phone.storage.size,0);
  await phone.api.reconcileDeviceSubscription("account-a",key);
  await desktop.api.reconcileDeviceSubscription("account-a",key);
  assert.equal(phone.waits(),1);assert.equal(desktop.waits(),1);
  assert.equal(phone.storage.get("eba-web-push-account"),"account-a");
  assert.equal(desktop.storage.get("eba-web-push-account"),"account-a");
  assert.notEqual(phone.calls[1][2].endpoint,desktop.calls[1][2].endpoint);
  assert.equal(phone.calls[1][2].expectedUserId,"account-a");
  assert.equal(desktop.calls[1][2].expectedUserId,"account-a");
  await phone.api.reconcileDeviceSubscription("account-a",key);
  assert.equal(phone.calls.length,2,"routine route refresh does not write duplicate registration");
  phone.fail(true);
  await assert.rejects(phone.api.reconcileDeviceSubscription("account-a",key,true),/subscription_reconcile/);
  phone.fail(false);
  await phone.api.reconcileDeviceSubscription("account-a",key,true);
  assert.equal(phone.calls.filter(item=>Array.isArray(item)&&item[0]==="POST").length,3);
  await phone.api.reconcileDeviceSubscription("account-b",key);
  const oldCleanup=phone.calls.find(item=>Array.isArray(item)&&item[0]==="DELETE");
  assert.equal(oldCleanup[2].ownerId,"account-a");assert.ok(phone.calls.includes("unsubscribe"));
  assert.equal(phone.storage.get("eba-web-push-account"),"account-b");
  assert.equal(phone.calls.filter(item=>Array.isArray(item)&&item[0]==="POST").at(-1)[2].expectedUserId,"account-b");
  assert.equal(desktop.storage.get("eba-web-push-account"),"account-a","account changes on this device do not remove the separately registered desktop");
  await phone.api.clearCurrentSubscription();assert.equal(phone.storage.has("eba-web-push-account"),false);
  const denied=makeDevice({allow:false});await assert.rejects(denied.api.reconcileDeviceSubscription("account-a",key),/permission/);assert.equal(denied.calls.length,0);
});

test("Root install observer records real installs and standalone usage, even on non-install pages",()=>{
  const script=files.layout.split("__html: "+String.fromCharCode(96))[1].split(String.fromCharCode(96))[0];
  function run(standalone){
    const storage=new Map(),session=new Map(),listeners=new Map();
    const adapter=map=>({getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)});
    const window={addEventListener:(name,fn)=>listeners.set(name,fn),dispatchEvent(){}};
    vm.runInNewContext(script,{window,navigator:{standalone:false},matchMedia:query=>({matches:query==="(display-mode: standalone)"&&standalone}),localStorage:adapter(storage),sessionStorage:adapter(session),document:{documentElement:{dataset:{}}},Event:class{}});
    return {storage,session,listeners,window};
  }
  const normal=run(false);
  assert.equal(normal.storage.has("eba-pwa-install-confirmed:v1"),false);
  normal.listeners.get("appinstalled")();
  assert.equal(normal.storage.get("eba-pwa-install-confirmed:v1"),"true");
  assert.equal(normal.storage.get("eba-pwa-install-offer-dismissed:v1"),"true");
  assert.equal(normal.session.get("eba-pwa-install-confirmed:v1"),"true");
  const opened=run(true);
  assert.equal(opened.storage.get("eba-pwa-install-confirmed:v1"),"true");
  assert.equal(opened.storage.get("eba-pwa-install-offer-dismissed:v1"),"true");
});

test("Install component keeps the first-time offer quiet after dismissal and after device installation",async()=>{
  const js=ts.transpileModule(files.install,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  function harness({settings=false,storage=new Map(),related=[],standalone=false,nativePrompt}={}){
    const values=[],effects=[],listeners=new Map(),session=new Map();
    let cursor=0,first=true;
    const adapter=map=>({getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)});
    const media={matches:standalone,addEventListener(){},removeEventListener(){}};
    const window={matchMedia:()=>media,__ebaHubInstallPrompt:nativePrompt,addEventListener:(n,f)=>listeners.set(n,f),removeEventListener:n=>listeners.delete(n)};
    const jsx=(type,props)=>({type,props});
    const react={useState(initial){const n=cursor++;if(values[n]===undefined)values[n]=initial;return [values[n],value=>{values[n]=value;}];},useEffect(fn){if(first)effects.push(fn);}};
    const exports={};
    vm.runInNewContext(js,{exports,require:name=>name==="react"?react:name==="react/jsx-runtime"?{jsx,jsxs:jsx}:()=>null,window,navigator:{standalone,serviceWorker:{register:async()=>({})},getInstalledRelatedApps:async()=>related},location:{protocol:"https:",hostname:"eba-hub.vercel.app",origin:"https://eba-hub.vercel.app"},localStorage:adapter(storage),sessionStorage:adapter(session),URL,setTimeout,clearTimeout});
    const render=()=>{cursor=0;const output=exports.PwaInstallExperience({settings});first=false;return output;};
    render();for(const effect of effects)effect();
    return {render,storage,listeners,settle:()=>new Promise(resolve=>setImmediate(resolve))};
  }
  const first=harness();await first.settle();
  const card=first.render();assert.equal(card.props.className,"eba-web-install__banner");
  const close=card.props.children.find(child=>child?.props?.["aria-label"]==="Maybe later");
  close.props.onClick();assert.equal(first.render(),null);assert.equal(first.storage.get("eba-pwa-install-offer-dismissed:v1"),"true");
  const returned=harness({storage:first.storage});await returned.settle();assert.equal(returned.render(),null);
  const manual=harness({settings:true,storage:first.storage});await manual.settle();assert.equal(manual.render().props.className,"eba-install-settings");
  manual.listeners.get("appinstalled")();assert.equal(manual.render(),null);
  const installed=harness({storage:first.storage});await installed.settle();assert.equal(installed.render(),null);
  const installedSettings=harness({storage:first.storage,settings:true});await installedSettings.settle();assert.equal(installedSettings.render(),null);
  const detected=harness({related:[{platform:"webapp",url:"https://eba-hub.vercel.app/manifest.webmanifest",id:"https://eba-hub.vercel.app/dashboard"}]});await detected.settle();assert.equal(detected.render(),null);assert.equal(detected.storage.get("eba-pwa-install-confirmed:v1"),"true");
  const other=harness({related:[{platform:"webapp",url:"https://example.com/manifest.webmanifest",id:"https://example.com/dashboard"}]});await other.settle();assert.equal(other.render().props.className,"eba-web-install__banner");
  const manualButton=other.render().props.children.find(child=>child?.props?.["aria-label"]==="Install EBA Hub");
  await manualButton.props.onClick();assert.equal(other.storage.get("eba-pwa-install-offer-dismissed:v1"),"true");assert.equal(other.storage.has("eba-pwa-install-confirmed:v1"),false);
  assert.equal(other.render().props.className,"eba-web-install__banner");
  const revisited=harness({storage:other.storage});await revisited.settle();assert.equal(revisited.render(),null);

  const reopened=harness({settings:true,storage:detected.storage,nativePrompt:{}});await reopened.settle();assert.equal(reopened.render().props.className,"eba-install-settings");
  const stillQuiet=harness({storage:detected.storage});await stillQuiet.settle();assert.equal(stillQuiet.render(),null);
});
