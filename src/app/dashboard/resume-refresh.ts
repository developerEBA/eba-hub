/** A quick foreground switch is not a navigation. Coalesce focus, visibility
 * and clock events; defer stale refreshes until the document is online/visible. */
export function createResumeRefresh({run,visible,online,clock=Date.now,delay=1000,stale=60_000,schedule=setTimeout,cancel=clearTimeout}:{
  run:()=>void;visible:()=>boolean;online:()=>boolean;clock?:()=>number;
  delay?:number;stale?:number;schedule?:typeof setTimeout;cancel?:typeof clearTimeout;
}){
  let last=clock(),pending=false,dirty=false,stopped=false,timer:ReturnType<typeof setTimeout>|undefined;
  const queue=(force=false)=>{
    if(stopped)return;
    dirty ||= force;
    if(!visible()||!online()||(!dirty&&clock()-last<stale)||pending)return;
    pending=true;
    timer=schedule(()=>{
      pending=false;timer=undefined;
      if(stopped||!visible()||!online())return;
      if(!dirty&&clock()-last<stale)return;
      dirty=false;last=clock();run();
    },delay);
  };
  const pause=()=>{if(timer!==undefined)cancel(timer);timer=undefined;pending=false;};
  return {queue,pause,stop(){stopped=true;pause();}};
}
