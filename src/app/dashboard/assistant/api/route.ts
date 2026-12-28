import { createStaffClient, getEmployeeCalendarAccess, getEmployeeDashboardAccess, getHodDashboardAccess, getStaffRole } from "../../../../lib/staff-auth";
import { loadMeetings } from "../../calendar/server";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const unavailable = (message = "This information could not be loaded. Try again.") =>
  Response.json({ error: message }, { status: 503, headers });

export async function GET(request: Request) {
  const client = await createStaffClient();
  if (!client) return Response.json({ error: "Sign in with an active dashboard account." }, { status: 401, headers });
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return Response.json({ error: "Sign in with an active dashboard account." }, { status: 401, headers });
  const executiveRole = await getStaffRole(client, data.user);
  const hod = executiveRole ? null : await getHodDashboardAccess(client, data.user);
  const employee = executiveRole || hod ? null : await getEmployeeDashboardAccess(client, data.user);
  const role = executiveRole ?? hod?.role ?? employee;
  if (!role) return Response.json({ error: "Active verified dashboard access is required." }, { status: 403, headers });

  const kind = new URL(request.url).searchParams.get("kind");
  if (kind === "approvals") {
    if (role === "Employee") return Response.json({ error: "Employee request review is not available through this view." }, { status: 403, headers });
    if (role === "HOD") {
      const result = await client.rpc("hod_department_approval_summary");
      if (result.error || !result.data || typeof result.data !== "object") return unavailable("Assigned department approvals are unavailable right now.");
      const summary = result.data as { pending_count?: unknown; items?: unknown };
      const count = typeof summary.pending_count === "number" && Number.isInteger(summary.pending_count) && summary.pending_count >= 0 ? summary.pending_count : null;
      const rows = Array.isArray(summary.items) ? summary.items : [];
      const items = rows.flatMap((value) => {
        if (!value || typeof value !== "object") return [];
        const row = value as Record<string, unknown>;
        if (typeof row.request_type !== "string" || typeof row.department !== "string" || typeof row.submitted_at !== "string") return [];
        return [{ title: row.request_type, request_type: row.request_type, department: row.department, submitted_at: row.submitted_at }];
      });
      return Response.json({ kind, count, items }, { headers });
    }
    const result = await client.from("approval_requests").select("id,title,request_type,department,submitted_at,status", { count: "exact" })
      .or(`routing_version.eq.0,assigned_reviewer_id.eq.${data.user.id}`).neq("requester_id", data.user.id).eq("status", "pending").order("submitted_at", { ascending: true }).order("id").limit(5);
    if (result.error) return unavailable("Pending approvals are unavailable right now.");
    return Response.json({ kind, count: result.count, items: result.data ?? [] }, { headers });
  }
  if (kind === "meetings") {
    if (role === "Employee" && (await getEmployeeCalendarAccess(client, data.user)) !== "Employee")
      return unavailable("Employee Calendar is temporarily unavailable.");
    const result = await loadMeetings(client, data.user.id, "upcoming", 5, role);
    if (!result.ready) return unavailable("Upcoming meetings are unavailable right now.");
    const meetings = result.meetings.map((meeting) => ({ id: meeting.id, title: meeting.title, starts_at: meeting.starts_at, ends_at: meeting.ends_at }));
    return Response.json({ kind, meetings, truncated: result.truncated }, { headers });
  }
  if (kind === "projects" && role === "Employee") {
    const result = await client.rpc("employee_project_list");
    if (result.error || !Array.isArray(result.data)) return unavailable("Your assigned projects are unavailable right now.");
    const assigned = (result.data as Record<string, unknown>[]).filter((row) => row.is_assignee === true);
    const items = assigned.slice(0, 5).flatMap((row) => {
      if (typeof row.task_id !== "string" || typeof row.title !== "string" || typeof row.status !== "string") return [];
      return [{ task_id: row.task_id, title: row.title, status: row.status, due_date: typeof row.due_date === "string" ? row.due_date : null }];
    });
    return Response.json({ kind, count: assigned.length, items }, { headers });
  }
  if (kind === "requests" && role === "Employee") {
    const result = await client.from("approval_requests").select("id,title,request_type,department,status,submitted_at", { count: "exact" })
      .eq("requester_id", data.user.id).order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(5);
    if (result.error) return unavailable("Your requests are unavailable right now.");
    return Response.json({ kind, count: result.count ?? 0, items: result.data ?? [] }, { headers });
  }
  if (kind === "projects" || kind === "requests") return Response.json({ error: "Choose an Employee-only assistant action." }, { status: 403, headers });
  return Response.json({ error: "Choose a supported assistant action." }, { status: 400, headers });
}
