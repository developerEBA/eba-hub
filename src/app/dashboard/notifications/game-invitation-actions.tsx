"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
export function GameInvitationActions({roomId}:{roomId:string}){
 const [busy,setBusy]=useState(false),[error,setError]=useState("");const router=useRouter();
 async function respond(decision:"accept-invitation"|"decline-invitation") {if(busy)return;setBusy(true);setError("");try{const r=await fetch(`/dashboard/games/api/${roomId}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({command:decision,requestId:crypto.randomUUID()})});const value=await r.json();if(!r.ok)throw Error(value.error??"Invitation response failed.");router.refresh();if(decision==="accept-invitation"&&value.status==="accepted")router.push(`/dashboard/games?room=${roomId}`);}catch(e){setError(e instanceof Error?e.message:"Invitation response failed.")}finally{setBusy(false)}}
 return <span className="eba-notifications__game-actions"><button type="button" disabled={busy} onClick={()=>void respond("accept-invitation")}>{busy?"Saving…":"Accept"}</button><button type="button" disabled={busy} onClick={()=>void respond("decline-invitation")}>Decline</button>{error&&<small role="alert">{error}</small>}</span>;
}
