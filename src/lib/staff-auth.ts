import { cookies } from "next/headers";
import { cache } from "react";
import { createSupabaseClient, staffSessionCookie } from "./supabase-client";

export async function createStaffClient() {
  return createSessionClient(staffSessionCookie);
}

// React memoization is scoped to the current Server Component render only.
// It is not a Next data cache, cookie cache, or persistent authorization cache.
// Route handlers/server actions outside a render still fetch fresh identity.
export const getVerifiedStaffSession = cache(async () => {
  const client = await createStaffClient();
  if (!client) return null;
  const { data, error } = await client.auth.getUser();
  return !error && data.user ? { client, data: { user: data.user } } : null;
});

export async function createSessionClient(cookieName: string) {
  const store = await cookies();

  return createSupabaseClient(
    {
      getAll: () => store.getAll(),
      setAll(entries) {
        try {
          for (const { name, value, options } of entries) store.set(name, value, options);
        } catch {
          return;
        }
      },
    },
    cookieName,
  );
}

export async function clearStaffSession(
  client: NonNullable<Awaited<ReturnType<typeof createStaffClient>>>,
  cookieName = staffSessionCookie,
) {
  try {
    await client.auth.signOut({ scope: "local" });
  } catch {
    return;
  } finally {
    const store = await cookies();
    for (const { name } of store.getAll()) {
      if (name === cookieName || name.startsWith(cookieName + ".")) {
        store.delete(name);
      }
    }
  }
}

export async function getStaffRole(
  client: NonNullable<Awaited<ReturnType<typeof createStaffClient>>>,
  user: { id: string; email?: string },
): Promise<"CEO" | "Admin" | null> {
  const role = await getActiveAccountRole(client, user);
  return role === "CEO" || role === "Admin" ? role : null;
}

export type ActiveAccountRole = "CEO" | "Admin" | "Employee" | "HOD";
export type DashboardRole = "CEO" | "Admin" | "HOD" | "Employee";

export async function getActiveAccountRoleFresh(
  client: NonNullable<Awaited<ReturnType<typeof createStaffClient>>>,
  user: { id: string; email?: string },
): Promise<ActiveAccountRole | null> {
  if (!user.email || !/^[^@]+@enibrand\.com$/i.test(user.email)) return null;
  const { data, error } = await client
    .from("staff_memberships")
    .select("role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  if (error) return null;
  return (
    ({ ceo: "CEO", admin: "Admin", staff: "Employee", hod: "HOD" } as const)[
      data?.role as "ceo" | "admin" | "staff" | "hod"
    ] ?? null
  );
}

// Reuse within a Server Component render only. Long-lived realtime streams
// call the uncached function on every authorization heartbeat.
export const getActiveAccountRole = cache(getActiveAccountRoleFresh);

export async function getHodDashboardAccess(
  client: NonNullable<Awaited<ReturnType<typeof createStaffClient>>>,
  user: { id: string; email?: string; email_confirmed_at?: string | null },
) {
  if (!user.email || !user.email_confirmed_at || !/^[^@]+@enibrand\.com$/i.test(user.email))
    return null;
  if (await getActiveAccountRole(client, user) !== "HOD") return null;
  const { data: assignments, error: assignmentsError } = await client
    .from("staff_department_assignments")
    .select("department")
    .eq("user_id", user.id)
    .order("department");
  const departments = [
    ...new Set(
      (assignments ?? [])
        .map((row) => row.department)
        .filter((value): value is string =>
          ["graphics", "development", "communications", "events", "marketing"].includes(value),
        ),
    ),
  ];
  if (assignmentsError || departments.length === 0) return null;
  return { role: "HOD" as const, departments };
}

export async function getEmployeeDashboardAccess(
  client: NonNullable<Awaited<ReturnType<typeof createStaffClient>>>,
  user: { id: string; email?: string; email_confirmed_at?: string | null },
) {
  if (!user.email_confirmed_at || !user.email || !/^[^@]+@enibrand\.com$/i.test(user.email)) return null;
  const role = await getActiveAccountRole(client, user);
  return role === "Employee" ? ("Employee" as const) : null;
}

export async function getEmployeeCalendarAccess(
  client: NonNullable<Awaited<ReturnType<typeof createStaffClient>>>,
  user: { id: string; email?: string; email_confirmed_at?: string | null },
) {
  if ((await getEmployeeDashboardAccess(client, user)) !== "Employee") return null;
  try {
    const prerequisite = await client.rpc("calendar_employee_access");
    return !prerequisite.error && prerequisite.data === true ? ("Employee" as const) : null;
  } catch {
    return null;
  }
}
