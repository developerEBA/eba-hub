"use client";
import Image from "next/image";
import { useState } from "react";
import type { ConnectProfile } from "./model";
import { AppPresenceProvider, PresenceAvatar, presenceLabel, useAppPresence } from "./app-presence";

function ConversationIdentity({profile}:{profile?:ConnectProfile}){
  const presence=useAppPresence(profile?.user_id);
  const [failed,setFailed]=useState(false);
  const initials=profile?.display_name.split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase()||"?";
  const url=profile?.avatar_url;
  const safeProfilePath=url&&/^\/account\/profile\/photo\/[\da-f-]{36}$/i.test(url);
  return <div className="eba-connect__identity">
    <PresenceAvatar userId={profile?.user_id}>
      <span className="eba-connect__avatar">{url&&(url.startsWith("https://")||safeProfilePath)&&!failed?<Image src={url} alt="" width={40} height={40} unoptimized referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:initials}</span>
    </PresenceAvatar>
    <span><strong>{profile?.display_name||"Conversation"}</strong>{profile&&<small>{presenceLabel(presence)}</small>}</span>
  </div>;
}
export function ConversationLive({profile}:{room:string;profile?:ConnectProfile}){
 return <AppPresenceProvider><ConversationIdentity key={profile?.user_id} profile={profile}/></AppPresenceProvider>;
}
