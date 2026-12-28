/** Launch artwork is inline vector/CSS: no image, font, animation runtime,
 * additional request or minimum display timer is needed. */
export const mobileLaunchMedia = "(max-width: 48rem) and (pointer: coarse), (max-width: 48rem) and (any-pointer: coarse), (max-width: 60rem) and (max-height: 32rem) and (pointer: coarse), (max-width: 60rem) and (max-height: 32rem) and (any-pointer: coarse)";

export const mobileStartupStyles = `
#eba-mobile-startup { display:none; }
.eba-dashboard-loading__mobile { display:none; }
.eba-dashboard-loading__robot picture,.eba-dashboard-loading__robot picture img {display:block;width:100%;height:100%;object-fit:contain}
@media ${mobileLaunchMedia} {
  html[data-eba-launch="loading"] #eba-mobile-startup {
    position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;
    width:100%;height:100%;height:100dvh;overflow:hidden;isolation:isolate;
    background:radial-gradient(ellipse at 50% 46%,#124e38 0%,#07352a 31%,#052d24 70%,#052d24 100%);
    color:#f8efce;font-family:Arial,Helvetica,sans-serif;user-select:none;
  }
  #eba-mobile-startup .eba-startup__ribbon {
    position:absolute;pointer-events:none;width:min(100%,42rem);height:auto;overflow:visible;z-index:-1;
  }
  #eba-mobile-startup .eba-startup__ribbon--top {top:0;left:0}
  #eba-mobile-startup .eba-startup__ribbon--bottom {bottom:0;right:0;transform:rotate(180deg)}
  #eba-mobile-startup .eba-startup__center {
    display:grid;justify-items:center;gap:1.65rem;
    transform:translateY(-.5rem);padding:env(safe-area-inset-top) 1rem env(safe-area-inset-bottom);
  }
  .eba-startup__badge {
    display:grid;place-items:center;width:clamp(6.75rem,35vw,9.5rem);aspect-ratio:1;
    border:1.5px solid #e9c574;border-radius:34%;background:#07382a;
    box-shadow:0 0 2px 1px #f3d995,0 0 23px #e9c57480,0 0 60px #e9c57428;
  }
  .eba-startup__badge svg {width:55%;height:68%;display:block;overflow:visible;fill:#E9C574}
  .eba-startup__letter {transform-origin:center;transform-box:fill-box;animation:ebaStartupPulse 1.6s ease-in-out infinite}
  .eba-startup__loading {display:grid;justify-items:center;gap:.65rem}
  .eba-startup__track {position:relative;width:5rem;height:3px;border-radius:100px;overflow:hidden;background:#e9c57435;}
  .eba-startup__track::after {content:"";position:absolute;inset-block:0;left:0;width:42%;border-radius:100px;background:#E9C574;animation:ebaStartupTrack 1s cubic-bezier(.4,0,.2,1) infinite}
  .eba-startup__caption {font-size:.68rem;font-weight:500;line-height:1.3;letter-spacing:.055em;color:#d6d8c3}
  @keyframes ebaStartupPulse {0%,100%{transform:scale(.94);opacity:.83}50%{transform:scale(1);opacity:1}}
  @keyframes ebaStartupTrack {0%{transform:translateX(-105%)}100%{transform:translateX(245%)}}
  .eba-dashboard-loading .eba-dashboard-loading__robot {display:none}
  .eba-dashboard-loading .eba-dashboard-loading__mobile {
    display:grid;justify-items:center;gap:.8rem;color:#146c43
  }
  .eba-dashboard-loading__mobile .eba-startup__badge {width:2.8rem;border-radius:.85rem;border:1px solid #e9c574;box-shadow:none}
  .eba-dashboard-loading__mobile .eba-startup__track {width:3.4rem;background:#146c4325}
  .eba-dashboard-loading__mobile .eba-startup__track::after {background:#146c43}
  [data-theme="dark"] .eba-dashboard-loading:not(.eba-dashboard-loading--content) {background:#061e17;color:#f5f7f5}
  [data-theme="dark"] .eba-dashboard-loading > p {color:#c1d2ca}
  [data-theme="dark"] .eba-dashboard-loading__mobile .eba-startup__track {background:#e9c57435}
  [data-theme="dark"] .eba-dashboard-loading__mobile .eba-startup__track::after {background:#e9c574}
}
@media (prefers-reduced-motion:reduce) {
  .eba-startup__letter,.eba-startup__track::after {animation:none!important;opacity:1;transform:none}
}
`;

/** The in-app splash is cold-document-only. End immediately once the real
 * dashboard or access page is visible; a fail-open guard is never a delay. */
export const mobileStartupScript = `(()=>{
  try{
    if(!matchMedia(${JSON.stringify(mobileLaunchMedia)}).matches)return;
    if(!/^\\/(?:$|dashboard(?:\\/|$)|sign-in(?:\\/|$))/.test(location.pathname))return;
    const root=document.documentElement;
    root.dataset.ebaLaunch="loading";
    let complete=false,frame=0,observer=null,guard=0;
    const finish=()=>{if(complete)return;complete=true;delete root.dataset.ebaLaunch;observer?.disconnect();clearTimeout(guard);if(frame)cancelAnimationFrame(frame);document.removeEventListener("DOMContentLoaded",check);window.removeEventListener("load",check);window.removeEventListener("pagehide",finish);window.removeEventListener("pageshow",restored)};
    const restored=event=>{if(event.persisted)finish()};
    const check=()=>{
      if(complete)return;
      if(frame)return;
      frame=requestAnimationFrame(()=>{
        frame=0;
        const ready=[...document.querySelectorAll(".eba-dashboard,main.eba-home,main.eba-access")].some(node=>!node.closest("[hidden]")&&node.getClientRects().length>0);
        if(ready){finish();return}
        if(document.readyState==="complete"&&!document.querySelector(".eba-dashboard-loading"))finish();
      });
    };
    observer=new MutationObserver(check);
    observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","class"]});
    document.addEventListener("DOMContentLoaded",check);
    window.addEventListener("load",check,{once:true});
    window.addEventListener("pagehide",finish,{once:true});window.addEventListener("pageshow",restored);
    guard=setTimeout(finish,8000);
    check();
  }catch{delete document.documentElement.dataset.ebaLaunch}
})()`;

export function StartupE() {
  return <div className="eba-startup__badge" aria-hidden="true">
    <svg viewBox="0 0 100 124" xmlns="http://www.w3.org/2000/svg">
      <path className="eba-startup__letter" d="M7 4H93V28H38V49H75V72H38V96H93V120H7Z"/>
    </svg>
  </div>;
}

function Ribbon({ bottom = false }: { bottom?: boolean }) {
  const id = bottom ? "eba-startup-bottom" : "eba-startup-top";
  return <svg aria-hidden="true" className={`eba-startup__ribbon eba-startup__ribbon--${bottom ? "bottom" : "top"}`}
    viewBox="0 0 420 162" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id={id} x1="0" x2="1" y1="0" y2="1"><stop stopColor="#0b4a38"/><stop offset="1" stopColor="#226b50"/></linearGradient>
      <linearGradient id={id + "-gold"} x1="0" x2="1"><stop stopColor="#947744"/><stop offset=".43" stopColor="#fff0bf"/><stop offset="1" stopColor="#9b7945"/></linearGradient>
    </defs>
    <path d="M0 0H230C164 48 127 69 85 83 41 98 18 126 0 159Z" fill="#0a4133"/>
    <path d="M0 0H153C122 32 82 48 43 66 23 75 11 93 0 109Z" fill={`url(#${id})`}/>
    <path d="M0 159C31 109 70 93 111 79 162 62 199 31 230 0" fill="none" stroke={`url(#${id}-gold)`} strokeWidth="1.65" opacity=".95"/>
    <path d="M0 109C24 75 53 65 83 54 111 43 134 23 153 0" fill="none" stroke="#75a384" strokeWidth=".65" opacity=".5"/>
  </svg>;
}

export function MobileStartupSplash() {
  return <div id="eba-mobile-startup" role="status" aria-label="Loading EBA Hub">
    <Ribbon/><Ribbon bottom/>
    <div className="eba-startup__center">
      <StartupE/>
      <div className="eba-startup__loading" aria-hidden="true">
        <span className="eba-startup__track"/>
        <span className="eba-startup__caption">Loading EBA Hub…</span>
      </div>
    </div>
  </div>;
}
