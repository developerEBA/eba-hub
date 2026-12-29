"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { placeTour, type Rect, type TourStep } from "./model";
import "./tour.css";

export async function saveTour(action:"claim"|"completed"|"skipped"){
  const response=await fetch("/dashboard/assistant/tour",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action}),keepalive:action!=="claim",signal:AbortSignal.timeout(12000)});
  if(!response.ok) throw Error("Could not save tour progress. Please retry.");
  return await response.json() as {start?:boolean;saved?:boolean};
}

export function GuideTour({steps,paused,onMove,onFinish,onDismiss}:{steps:TourStep[];paused:boolean;onMove:(point:{x:number;y:number})=>void;onFinish:(state:"completed"|"skipped")=>void|Promise<void>;onDismiss:()=>void}) {
  const [index,setIndex]=useState(0),[saving,setSaving]=useState(false),[error,setError]=useState("");
  const [layout,setLayout]=useState<ReturnType<typeof placeTour>|null>(null);
  const panel=useRef<HTMLDivElement>(null),heading=useRef<HTMLHeadingElement>(null);
  const lock=useRef(false);
  const step=steps[index];
  useLayoutEffect(()=>{
    if(paused||!step)return;
    const bubble=panel.current;
    if(!bubble)return;
    let target:HTMLElement|null=null;
    const viewport=()=>({width:Math.min(window.innerWidth,window.visualViewport?.width??window.innerWidth),height:Math.min(window.innerHeight,window.visualViewport?.height??window.innerHeight)});
    const reduce=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame=0, aligned=false, focusFrame=0;
    const resize=new ResizeObserver(()=>queue());resize.observe(bubble);
    const measure=()=>{
      const size=viewport(), b=bubble.getBoundingClientRect();
      const nextTarget=document.querySelector<HTMLElement>(step.target);
      if(nextTarget!==target){if(target)resize.unobserve(target);target=nextTarget;aligned=false;if(target)resize.observe(target);}
      const real=target?.getBoundingClientRect();
      if(!target||!real||real.width<1||real.height<1||target.closest("[hidden]")){
        // Streaming, refresh or a failed data request may remove a card. Never
        // leave an invisible shield or inert dashboard behind while waiting.
        setLayout(null);onMove({x:Math.max(12,size.width-b.width-12)+8,y:Math.max(12,size.height-b.height-12)+5});return;
      }
      // If a card is taller than the phone, keep its heading and top content visible.
      const maxHeight=Math.max(55,size.height-b.height-110);
      const compact=size.width<700||real.width+b.width+36>size.width;
      const height=compact?Math.min(real.height,maxHeight):real.height;
      const rect:Rect={x:real.left,y:real.top,width:real.width,height};
      const next=placeTour(rect,size,{width:b.width,height:b.height});
      setLayout(previous=>previous&&JSON.stringify(previous)===JSON.stringify(next)?previous:next);
      onMove(next.robot);
      if(!aligned){
        focusFrame=requestAnimationFrame(()=>heading.current?.focus({preventScroll:true}));
        aligned=true;
        const aim=compact?Math.max(16,(size.height-b.height-height-24)/2):Math.max(16,(size.height-real.height)/2);
        // scrollIntoView also works with nested dashboard scrollers.
        target.scrollIntoView({block:compact&&real.height>maxHeight?"start":"center",behavior:reduce?"instant":"smooth"});
        if(compact&&reduce&&real.height>maxHeight){
          // Reserve a small gap for sticky headers; align via normal document scrolling
          // once the initial target is visible. The geometry refreshes while scrolling.
          const current=target.getBoundingClientRect();
          if(Math.abs(current.top-aim)>12)window.scrollBy({top:current.top-aim,behavior:"instant"});
        }
      }
    };
    const queue=()=>{if(frame)return;frame=requestAnimationFrame(()=>{frame=0;measure();});};
    const mutations=new MutationObserver(queue);
    const dashboard=document.querySelector(".eba-dashboard");
    if(dashboard)mutations.observe(dashboard,{childList:true,subtree:true,attributes:true,attributeFilter:["hidden","class","data-tour-target"]});
    window.addEventListener("scroll",queue,true);window.addEventListener("resize",queue);window.visualViewport?.addEventListener("resize",queue);
    queue();
    return ()=>{if(frame)cancelAnimationFrame(frame);if(focusFrame)cancelAnimationFrame(focusFrame);resize.disconnect();mutations.disconnect();window.removeEventListener("scroll",queue,true);window.removeEventListener("resize",queue);window.visualViewport?.removeEventListener("resize",queue);};
  },[step,paused,onMove]);
  const ready=Boolean(!paused&&layout&&layout.spotlight.width>0&&layout.spotlight.height>0);
  useEffect(()=>{
    if(!ready)return;
    const dashboard=document.querySelector<HTMLElement>(".eba-dashboard");
    if(!dashboard)return;
    const before=dashboard.inert;dashboard.inert=true;
    return ()=>{dashboard.inert=before;};
  },[ready]);
  async function finish(state:"completed"|"skipped"){
    if(lock.current)return;
    lock.current=true;setSaving(true);setError("");
    try{await onFinish(state);}
    catch{setError("Could not save your tour. Please retry.");}
    finally{lock.current=false;setSaving(false);}
  }
  if(paused||!step)return null;
  const rect=layout?.spotlight;
  const style:CSSProperties=layout?{left:layout.panel.x,top:layout.panel.y}:{right:12,bottom:12};
  return <div className="eba-guide-tour" data-eba-tour>
    {ready&&<div className="eba-guide-tour__shield" aria-hidden="true"/>}
    {rect&&<div className="eba-guide-tour__spotlight" aria-hidden="true" style={{left:rect.x,top:rect.y,width:rect.width,height:rect.height}}/>}
    <div className="eba-guide-tour__bubble" ref={panel} style={style} role="dialog" data-eba-tour-dialog aria-modal={ready||undefined} aria-labelledby="eba-guide-title" aria-describedby="eba-guide-copy"
      onKeyDown={event=>{
        if(event.key==="Escape"){event.preventDefault();void finish("skipped");}
        if(event.key==="Tab"&&ready){
          const controls=Array.from(panel.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")??[]);
          if(!controls.length){event.preventDefault();return;}
          const first=controls[0],last=controls.at(-1);
          if(event.shiftKey&&(document.activeElement===first||document.activeElement===heading.current)){event.preventDefault();last?.focus();}
          else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
        }
      }}>
      <div className="eba-guide-tour__head">
        <div><span className="eba-guide-tour__eyebrow">EBA GUIDE · {index+1} OF {steps.length}</span><h2 id="eba-guide-title" ref={heading} tabIndex={-1}>{step.title}</h2></div>
        <button type="button" className="eba-guide-tour__skip" disabled={saving} onClick={()=>void finish("skipped")}>Skip</button>
      </div>
      <p id="eba-guide-copy" aria-live="polite">{step.description}</p>
      {!ready&&<p className="eba-guide-tour__waiting" role="status">Waiting for this card. You can continue or skip.</p>}
      {error&&<div role="alert" className="eba-guide-tour__error"><p>{error}</p><button type="button" onClick={onDismiss}>Close for now</button></div>}
      <div className="eba-guide-tour__foot">
        <button type="button" disabled={index===0||saving} onClick={()=>{setError("");setIndex(i=>i-1);}}>Back</button>
        <span className="eba-guide-tour__dots" aria-hidden="true">{steps.map((s,i)=><i key={s.key} data-current={i===index}/>)}</span>
        <button className="eba-guide-tour__next" type="button" disabled={saving} onClick={()=>index===steps.length-1?void finish("completed"):(setError(""),setIndex(i=>i+1))}>{saving?"Saving…":index===steps.length-1?"Done":"Next"}</button>
      </div>
    </div>
  </div>;
}
