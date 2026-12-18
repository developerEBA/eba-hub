import { createStaffClient, getActiveAccountRole, getEmployeeDashboardAccess, getHodDashboardAccess } from "../../../lib/staff-auth";

export async function goodVibesActor() {
  const client = await createStaffClient();
  if (!client) return null;
  const { data, error } = await client.auth.getUser();
  const user = data.user;
  if (error || !user || !user.email_confirmed_at) return null;
  const role = await getActiveAccountRole(client, user);
  if (!role) return null;
  if (role === "Employee" && !await getEmployeeDashboardAccess(client, user)) return null;
  if (role === "HOD" && !await getHodDashboardAccess(client, user)) return null;
  return { client, user, role };
}

export function goodVibesSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  try { return Boolean(origin && new URL(origin).origin === new URL(request.url).origin); }
  catch { return false; }
}
