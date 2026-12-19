import "server-only";
import { calendarAdmin } from "../calendar/server";

export type PlanAssignee = { user_id: string; display_name: string; department: string };
export type PlanSubmitter = { display_name: string; role: string };

export async function loadPlanSubmitters(ids: string[]): Promise<Record<string, PlanSubmitter>> {
  const admin = calendarAdmin();
  const unique = [...new Set(ids.filter(Boolean))];
  if (!admin || !unique.length) return {};
  const [profiles, memberships] = await Promise.all([
    admin.from("connect_profiles").select("user_id,display_name").in("user_id", unique).limit(1000),
    admin.from("staff_memberships").select("user_id,role").eq("status", "active").in("user_id", unique).limit(1000),
  ]);
  if (profiles.error || memberships.error) return {};
  return Object.fromEntries(unique.flatMap((id) => {
    const profile = profiles.data?.find((row) => row.user_id === id);
    const membership = memberships.data?.find((row) => row.user_id === id);
    if (!profile?.display_name || !membership?.role) return [];
    const role = membership.role === "staff" ? "Employee" : membership.role === "hod" ? "HOD" : membership.role === "admin" ? "Admin" : membership.role === "ceo" ? "CEO" : membership.role;
    return [[id, { display_name: profile.display_name, role } satisfies PlanSubmitter]];
  }));
}

export async function loadPlanAssignees(departments: string[], includeAdministrationAdmins = false): Promise<{ ready: boolean; people: PlanAssignee[] }> {
  const admin = calendarAdmin();
  if (!admin || !departments.length) return { ready: false, people: [] };
  const includeAdminAccounts = includeAdministrationAdmins && departments.includes("administration");
  // Administration plans are Admin-owned and the database save RPC permits
  // only verified Admin assignees. Do not offer staff/HOD rows from a legacy
  // Administration assignment here; that would create a UI/API mismatch.
  const assignments = includeAdminAccounts
    ? { data: [], error: null }
    : await admin.from("staff_department_assignments").select("user_id,department")
      .in("department", departments).limit(1000);
  if (assignments.error) return { ready: false, people: [] };
  const scoped = assignments.data ?? [];
  const adminMemberships = includeAdminAccounts
    ? await admin.from("staff_memberships").select("user_id").eq("role", "admin").eq("status", "active").limit(1000)
    : { data: [], error: null };
  if (adminMemberships.error) return { ready: false, people: [] };
  const ids = [...new Set([...scoped.map((row) => row.user_id), ...(adminMemberships.data ?? []).map((row) => row.user_id)])];
  if (!ids.length) return { ready: true, people: [] };
  const memberships = await admin.from("staff_memberships").select("user_id,role").eq("status", "active")
    .in("role", includeAdminAccounts ? ["admin"] : ["staff", "hod"])
    .in("user_id", ids).limit(1000);
  if (memberships.error) return { ready: false, people: [] };
  const users = [];
  for (let page = 1; page <= 5; page++) {
    const result = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (result.error) return { ready: false, people: [] };
    users.push(...result.data.users);
    if (result.data.users.length < 1000) break;
  }
  const verifiedIds = new Set(users.filter((user) => user.email && /^[^@]+@enibrand\.com$/i.test(user.email)
    && user.email_confirmed_at && !user.deleted_at && (!user.banned_until || new Date(user.banned_until) <= new Date()))
    .map((user) => user.id));
  const activeIds = (memberships.data ?? []).map((row) => row.user_id).filter((id) => verifiedIds.has(id));
  if (!activeIds.length) return { ready: true, people: [] };
  const profiles = await admin.from("connect_profiles").select("user_id,display_name").in("user_id", activeIds).limit(1000);
  if (profiles.error) return { ready: false, people: [] };
  const assignedPeople = scoped.filter((row) => activeIds.includes(row.user_id)).flatMap((row) => {
    const profile = profiles.data?.find((entry) => entry.user_id === row.user_id);
    return profile?.display_name ? [{ user_id: row.user_id, display_name: profile.display_name, department: row.department }] : [];
  });
  const adminPeople = includeAdminAccounts ? (adminMemberships.data ?? []).filter((row) => activeIds.includes(row.user_id)).flatMap((row) => {
    const profile = profiles.data?.find((entry) => entry.user_id === row.user_id);
    return profile?.display_name ? [{ user_id: row.user_id, display_name: profile.display_name, department: "administration" }] : [];
  }) : [];
  return { ready: true, people: [...new Map([...assignedPeople, ...adminPeople].map((person) => [person.user_id, person])).values()] };
}
