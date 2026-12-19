"use client";
import {useSyncExternalStore} from "react";
export type ThemePreference="light"|"dark"|"system";
const KEY="eba-theme";
const listeners=new Set<()=>void>();
const read=():ThemePreference=>{if(typeof window==="undefined")return"system";const value=localStorage.getItem(KEY);return value==="light"||value==="dark"?value:"system"};
const notify=()=>listeners.forEach((listener)=>listener());
export function setThemePreference(value:ThemePreference){localStorage.setItem(KEY,value);apply(value);notify();}
function apply(value=read()){const media=window.matchMedia("(prefers-color-scheme: dark)");document.documentElement.dataset.theme=value==="system"?(media.matches?"dark":"light"):value;}
if(typeof window!=="undefined"){window.addEventListener("storage",(event)=>{if(event.key===KEY){apply();notify();}});window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change",()=>{if(read()==="system")apply();});}
export function useThemePreference(){return useSyncExternalStore((listener)=>{listeners.add(listener);return()=>listeners.delete(listener);},read,()=>"system" as ThemePreference);}