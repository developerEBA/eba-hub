import "server-only";
import { staffAdmin } from "../staff-access/server";
import { sendWebPush } from "./sender";
import { mapBoundedSettled } from "./map-bounded.mjs";

const WEB_PUSH_CONCURRENCY = 8;

export async function deliverWebPushBatch(limit=50){
  const db=staffAdmin();if(!db)throw Error("Web Push service client unavailable");
  const {data,error}=await db.rpc("web_push_claim_outbox",{batch_size:limit});if(error)throw Error("Web Push outbox unavailable");
  let delivered=0,expired=0,retried=0,dead=0,staleFinalizations=0,workerErrors=0;
  const finalize=async(row:{outbox_id:number;claim_token:string},result:string,errorCode:string|null)=>{
    const response=await db.rpc("web_push_finish_outbox",{p_outbox_id:row.outbox_id,p_claim_token:row.claim_token,p_result:result,p_error_code:errorCode});
    return !response.error&&response.data===true;
  };
  const unreadNotificationCounts=new Map<string,Promise<number|undefined>>();
  const unreadNotificationCount=(person:string)=>{
    const existing=unreadNotificationCounts.get(person);
    if(existing)return existing;
    const pending=(async()=>{
      try{
        const count=await db.rpc("web_push_unread_notification_count",{p_person:person});
        return !count.error&&count.data!==null?Number(count.data):undefined;
      }catch{return undefined;}
    })();
    unreadNotificationCounts.set(person,pending);
    return pending;
  };
  const results=await mapBoundedSettled(data??[],WEB_PUSH_CONCURRENCY,async(row:NonNullable<typeof data>[number])=>{
    try{
      const unreadNotifications=await unreadNotificationCount(row.recipient_id);
      const status=await sendWebPush({...row,...(unreadNotifications===undefined?{}:{unread_notifications:unreadNotifications})});
      if(status===404||status===410){
        if(!await finalize(row,"skipped",`http_${status}`)){staleFinalizations++;return;}
        await db.from("web_push_subscriptions").delete().eq("id",row.subscription_id);expired++;return;
      }
      if(status<200||status>=300)throw Object.assign(Error("push_http"),{code:`http_${status}`});
      if(!await finalize(row,"sent",null)){staleFinalizations++;return;}
      delivered++;await db.from("web_push_subscriptions").update({last_success_at:new Date().toISOString()}).eq("id",row.subscription_id);
    }catch(error){
      const rawCode=error instanceof Error&&"code" in error?String(error.code):error instanceof Error?error.message:"push_error";
      const code=/^http_[0-9]{3}$/.test(rawCode)||/^web_push_[a-z_]+$/.test(rawCode)?rawCode:"delivery_error";
      if(code==="web_push_subscription_invalid"||code==="web_push_endpoint_invalid"){
        if(!await finalize(row,"skipped",code)){staleFinalizations++;return;}
        await db.from("web_push_subscriptions").delete().eq("id",row.subscription_id);expired++;return;
      }
      const attempts=Number(row.attempts??1),result=attempts>=8?"dead":"retry";
      await db.from("web_push_subscriptions").update({last_failure_at:new Date().toISOString()}).eq("id",row.subscription_id);
      if(!await finalize(row,result,code.slice(0,60))){staleFinalizations++;return;}
      if(result==="retry")retried++;else dead++;
    }
  });
  workerErrors=results.filter((result)=>result.status==="rejected").length;
  return {checked:(data??[]).length,delivered,expired,retried,dead,stale_finalizations:staleFinalizations,worker_errors:workerErrors};
}

export async function deliverGoodVibesBatch(limit=50){
  const db=staffAdmin();if(!db)throw Error("Web Push service client unavailable");
  const {data:scheduled,error:scheduleError}=await db.rpc("good_vibes_schedule_due",{batch_size:Math.min(limit,500)});
  if(scheduleError)throw Error("Good Vibes scheduler unavailable");
  const {data,error}=await db.rpc("good_vibes_claim_push",{batch_size:limit});if(error)throw Error("Good Vibes delivery queue unavailable");
  let delivered=0,expired=0,retried=0,dead=0,staleFinalizations=0,workerErrors=0;
  const results=await mapBoundedSettled(data??[],2,async(row:NonNullable<typeof data>[number])=>{
    const finalize=async(result:string,errorCode:string|null)=>{
      const response=await db.rpc("good_vibes_finish_push",{p_outbox_id:row.outbox_id,p_claim_token:row.claim_token,p_result:result,p_error_code:errorCode});
      return !response.error&&response.data===true;
    };
    try{
      const status=await sendWebPush({outbox_id:row.outbox_id,claim_token:row.claim_token,endpoint:row.endpoint,p256dh:row.p256dh,auth_key:row.auth_key,
        kind:"good_vibes",title:"A little good vibe for your day",body:row.body,target_path:"/dashboard",unread_messages:0});
      if(status===404||status===410){if(!await finalize("skipped",`http_${status}`)){staleFinalizations++;return;}await db.from("web_push_subscriptions").delete().eq("endpoint",row.endpoint);expired++;return;}
      if(status<200||status>=300)throw Object.assign(Error("push_http"),{code:`http_${status}`});
      if(!await finalize("sent",null)){staleFinalizations++;return;}
      delivered++;
    }catch(error){
      const rawCode=error instanceof Error&&"code" in error?String(error.code):error instanceof Error?error.message:"push_error";
      const code=/^http_[0-9]{3}$/.test(rawCode)||/^web_push_[a-z_]+$/.test(rawCode)?rawCode:"delivery_error";
      if(code==="web_push_subscription_invalid"||code==="web_push_endpoint_invalid"){
        if(!await finalize("skipped",code)){staleFinalizations++;return;}
        await db.from("web_push_subscriptions").delete().eq("endpoint",row.endpoint);expired++;return;
      }
      const result=Number(row.attempts??1)>=8?"dead":"retry";
      if(!await finalize(result,code.slice(0,60))){staleFinalizations++;return;}
      if(result==="retry")retried++;else dead++;
    }
  });
  workerErrors=results.filter((result)=>result.status==="rejected").length;
  return {scheduled:Number(scheduled)||0,checked:(data??[]).length,delivered,expired,retried,dead,stale_finalizations:staleFinalizations,worker_errors:workerErrors};
}
