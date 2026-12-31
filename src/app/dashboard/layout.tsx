import { Suspense, type ReactNode } from "react";
import { accountActor } from "../../lib/account-profile/server";
import { AppPresenceHeartbeat } from "./connect/app-presence";
import "./dashboard.css";
import "./workspace-dark-contrast.css";
import "./approvals/department-approval-form.css";
import "./notifications/inbox.css";

async function DashboardPresence() {
  // Presence is optional; an unavailable identity lookup must not block the page.
  const actor = await accountActor().catch(() => null);
  return actor ? <AppPresenceHeartbeat userId={actor.user.id}/> : null;
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className="eba-dashboard-backdrop">
      <Suspense fallback={null}><DashboardPresence/></Suspense>
      {children}
    </div>
  );
}
