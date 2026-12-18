"use client";
import { useState } from "react";
import { signOutStaff } from "../sign-in/actions";
import { cleanupPushBeforeLogout } from "./settings/desktop-notifications";
export function LogoutControl(){
  const [busy,setBusy]=useState(false);
  return <button className="eba-dashboard__logout" type="button" aria-label="Sign out" title="Sign out" disabled={busy} onClick={async()=>{if(busy)return;setBusy(true);await cleanupPushBeforeLogout();await signOutStaff();}}>
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></svg>
  </button>;
}
