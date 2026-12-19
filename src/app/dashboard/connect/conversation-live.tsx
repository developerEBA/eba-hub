"use client";
import Image from "next/image";
import {useEffect,useState} from "react";
import type {ConnectProfile} from "./model";
export function ConversationLive({room,profile}:{room:string;profile?:ConnectProfile}){
 const [active,setActive]=useState(false);const initials=profile?.display_name.split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase()||"?";
 useEffect(()=>{let alive=true;const check=async()=>{try{const r=await fetch("/dashboard/connect/presence?chat="+encodeURIComponent(room),{cache:"no-store"});if(r.ok){const data:{active:string[]} = await r.json();if(alive)setActive(Boolean(profile&&data.active.includes(profile.user_id)));}}catch{if(alive)setActive(false)}};void check();const timer=setInterval(check,15000);return()=>{alive=false;clearInterval(timer)}},[room,profile]);
 return <div className="eba-connect__identity"><span className="eba-connect__avatar">{profile?.avatar_url?.startsWith("https://")?<Image src={profile.avatar_url} alt="" width={40} height={40} unoptimized/>:initials}</span><span><strong>{profile?.display_name||"Conversation"}</strong><small>{active?<><i className="eba-connect__online"/>Active in this conversation</>:""}</small></span></div>;
}
