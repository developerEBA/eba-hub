import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { runCalendarSync } from "../../../../lib/calendar-google/worker";
import { privateHeaders } from "../../../../lib/google-organizer/server";
import { staffAdmin } from "../../../../lib/staff-access/server";
import { runCalendarReminders } from "../../../../lib/calendar-reminders/server";
import { runCalendarCycle } from "../../../../lib/calendar-reminders/cycle";
import { runGoogleImport } from "../../../../lib/calendar-google/import";
import { runCallEnding } from "../../../../lib/calendar-google/call-ending";
import { runTaskDeadlineReminders } from "../../../../lib/task-deadline-reminders/server";
import { deliverGoodVibesBatch, deliverWebPushBatch } from "../../../../lib/web-push/delivery";

export const maxDuration = 120;
function validSecret() {
  const secret = process.env.CALENDAR_SYNC_SECRET;
  if (!secret || secret.length<32 || secret === "YOUR_RANDOM_SERVER_ONLY_WORKER_SECRET" || /\s/.test(secret)) return null;
  return secret;
}
async function authorized(request: Request,mode:string|null) {
  const secret=validSecret();
  if(!secret)return false;
  const provided = request.headers.get("authorization") ?? "";
  const digest = (v: string) => createHash("sha256").update(v).digest();
  if(timingSafeEqual(digest(provided),digest(`Bearer ${secret}`)))return true;
  if(!mode||!['work-push-only','task-reminders-only','good-vibes-only'].includes(mode))return false;
  // Database dispatch is bound to the explicitly approved production origin.
  // Legacy bearer-authenticated Calendar/local worker calls remain compatible.
  try { if(new URL(request.url).origin!=="https://eba-hub.vercel.app")return false; } catch { return false; }
  const rawTimestamp=request.headers.get("x-eba-worker-timestamp")??"";
  const nonce=request.headers.get("x-eba-worker-nonce")??"";
  const signature=request.headers.get("x-eba-worker-signature")??"";
  if(!/^[0-9]{10}$/.test(rawTimestamp)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nonce)||!/^[0-9a-f]{64}$/i.test(signature))return false;
  const timestamp=Number(rawTimestamp);
  if(!Number.isSafeInteger(timestamp)||Math.abs(Math.floor(Date.now()/1000)-timestamp)>120)return false;
  const expected=createHmac("sha256",secret).update(`${mode}.${rawTimestamp}.${nonce}`).digest();
  if(!timingSafeEqual(expected,Buffer.from(signature,"hex")))return false;
  const db=staffAdmin();if(!db)return false;
  try{
    const consumed=await db.rpc("consume_vercel_notification_wakeup",{p_mode:mode,p_timestamp:timestamp,p_nonce:nonce});
    return !consumed.error&&consumed.data===true;
  }catch{return false;}
}
export async function POST(request: Request) {
  const mode=request.headers.get("x-eba-worker-mode");
  if(mode && mode!=="task-reminders-only" && mode!=="work-push-only" && mode!=="good-vibes-only" && mode!=="web-push-only")return Response.json({error:"Unsupported worker mode."},{status:400,headers:privateHeaders});
  if (!(await authorized(request,mode))) return Response.json({ error: "Forbidden" }, { status: 403,headers:privateHeaders });
  if(mode==="work-push-only"){
    try{
      const webPush=await deliverWebPushBatch(50);
      return Response.json({mode,web_push:webPush},{headers:privateHeaders});
    }
    catch{return Response.json({error:"Work notification delivery is temporarily unavailable."},{status:503,headers:privateHeaders});}
  }
  if(mode==="good-vibes-only"){
    try{
      const goodVibes=await deliverGoodVibesBatch(10);
      return Response.json({mode,good_vibes:goodVibes},{headers:privateHeaders});
    }
    catch{return Response.json({error:"Good Vibes delivery is temporarily unavailable."},{status:503,headers:privateHeaders});}
  }
  if(mode==="web-push-only"){
    try{
      // Complete urgent/work alerts before optional Good Vibes are dispatched.
      const webPush=await deliverWebPushBatch(50);
      const goodVibes=await deliverGoodVibesBatch(10);
      return Response.json({mode,web_push:webPush,good_vibes:goodVibes},{headers:privateHeaders});
    }
    catch{return Response.json({error:"Web Push delivery is temporarily unavailable."},{status:503,headers:privateHeaders});}
  }
  // Run task reminders first. They are independent of Google, call-ending and
  // calendar reminder work, and must not wait behind a failing job.
  const taskReminders=await runTaskDeadlineReminders();
  if(mode==="task-reminders-only")return Response.json({mode,task_deadline_reminders:taskReminders},{headers:privateHeaders});
  let callEnding={available:false,processed:0,ended:0};
  try { callEnding=await runCallEnding(); } catch { /* isolate this job */ }

  let imported={available:false,imported:0,unsupported_external:0,invitations_pending:0};
  let result={processed:0,recorded:0,syncFailed:true,reminders:{available:false,delivered:0,skipped:0,checked:0,group_delivery:"pending_private_groups"}};
  try {
    result=await runCalendarCycle(async()=>{
      imported=await runGoogleImport();
      return await runCalendarSync(undefined,45_000);
    },runCalendarReminders);
  } catch { /* a calendar job failure does not undo task reminder delivery */ }

  const {syncFailed,...cycleResult}=result;
  const data={...cycleResult,google_import:imported,call_ending:callEnding,task_deadline_reminders:taskReminders};
  return Response.json(syncFailed ? {...data,error:"Google synchronization is unavailable. Other worker jobs were attempted independently."}:data,
    {status:syncFailed?503:200,headers: privateHeaders});
}


export const GET = POST;
