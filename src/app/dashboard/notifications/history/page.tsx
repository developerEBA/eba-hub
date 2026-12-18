import { requireOverviewAccess } from "../../access";
import { DashboardShell } from "../../dashboard-shell";
import { loadNotificationPage, type NotificationRole } from "../data";
import { NotificationHistoryClient } from "./client";

export default async function NotificationHistoryPage() {
  const { client, user, role } = await requireOverviewAccess();
  const page = await loadNotificationPage(client, role as NotificationRole, user.id, { limit: 30 });
  return <DashboardShell role={role as NotificationRole} section="overview">
    <NotificationHistoryClient key={page.error ? "load-error" : "loaded"} initialItems={page.items} initialNextBefore={page.nextBefore} loadError={Boolean(page.error)}/>
  </DashboardShell>;
}

