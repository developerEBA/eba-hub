import { createHash, timingSafeEqual } from "node:crypto";
import { runCalendarSync } from "../../../../lib/calendar-google/worker";
import { privateHeaders } from "../../../../lib/google-organizer/server";
import { runCalendarReminders } from "../../../../lib/calendar-reminders/server";
import { runCalendarCycle } from "../../../../lib/calendar-reminders/cycle";
import { runGoogleImport } from "../../../../lib/calendar-google/import";
import { runCallEnding } from "../../../../lib/calendar-google/call-ending";
import { runTaskDeadlineReminders } from "../../../../lib/task-deadline-reminders/server";
import { deliverGoodVibesBatch, deliverWebPushBatch } from "../../../../lib/web-push/delivery";

export const maxDuration = 120;
function authorized(request: Request) {
  const secret = process.env.CALENDAR_SYNC_SECRET;
  if (!secret || secret.length<32 || secret === "YOUR_RANDOM_SERVER_ONLY_WORKER_SECRET") return false;
  const provided = request.headers.get("authorization") ?? "";
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(provided),digest(`Bearer ${secret}`));
}
export async function POST(request: Request) {
  if (!authorized(request)) return Response.json({ error: "Forbidden" }, { status: 403,headers: privateHeaders });
  const mode=request.headers.get("x-eba-worker-mode");
  if(mode && mode!=="task-reminders-only" && mode!=="web-push-only")return Response.json({error:"Unsupported worker mode."},{status:400,headers:privateHeaders});
  if(mode==="web-push-only"){
    try{
      const [webPush,goodVibes]=await Promise.all([deliverWebPushBatch(50),deliverGoodVibesBatch(50)]);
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
