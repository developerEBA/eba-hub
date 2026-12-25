import { Suspense } from "react";
import { requireOverviewAccess } from "../access";
import { DashboardShell } from "../dashboard-shell";
import DashboardLoading from "../loading";
import { CalendarClient } from "./calendar-client";
import { loadDirectory, loadMeetings } from "./server";
import "./calendar.css";
import { uuidPattern } from "./model";
import { getEmployeeCalendarAccess } from "../../../lib/staff-auth";

type Props = { searchParams: Promise<{ meeting?: string; date?: string }> };
async function CalendarContent({ searchParams }: Props) {
  const { client, user, role } = await requireOverviewAccess();
  if (role === "Employee" && (await getEmployeeCalendarAccess(client, user)) !== "Employee") {
    return <DashboardShell role={role} section="calendar"><section className="eba-calendar__empty" aria-labelledby="calendar-unavailable"><h1 id="calendar-unavailable">Calendar unavailable</h1><p>Calendar is temporarily unavailable for this account.</p></section></DashboardShell>;
  }
  const [initial, directory] = await Promise.all([loadMeetings(client, user.id,"week",200,role), role === "Employee" ? Promise.resolve({people: [],requiredParticipants: [],departments: [],ready: true}) : loadDirectory(role)]);
  const { meeting, date } = await searchParams;
  const validDate = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T12:00:00Z`).toISOString().slice(0,10) === date ? date : undefined;
  return <DashboardShell role={role} section="calendar"><CalendarClient userId={user.id} role={role} initial={initial} directory={directory} canEnd={role==="Admin"} canSchedule={role === "HOD" || role === "CEO" || role === "Admin"} canEditMeetings={role !== "Employee"} initialDate={validDate} initialMeetingId={meeting && uuidPattern.test(meeting) ? meeting : undefined}/></DashboardShell>;
}
export default function CalendarPage(props: Props) { return <Suspense fallback={<DashboardLoading/>}><CalendarContent {...props}/></Suspense>; }
