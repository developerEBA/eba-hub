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
  // Some same-origin browser/proxy paths omit Origin on POST. Accept a
  // same-origin Referer only for that case; never use it to override a
  // present, mismatched Origin header. A configured canonical origin is the
  // authority behind a trusted deployment proxy; forwarded headers from the
  // request itself are never treated as trusted configuration.
  const origin = request.headers.get("origin");
  const source = origin ?? request.headers.get("referer");
  try {
    const requestUrl = new URL(request.url);
    const configuredOrigin = process.env.EBA_APP_URL;
    let expectedOrigin = requestUrl.origin;
    if (configuredOrigin) {
      const configuredUrl = new URL(configuredOrigin);
      const loopbackHost = ["localhost", "127.0.0.1", "[::1]"].includes(configuredUrl.hostname);
      if (
        configuredUrl.username || configuredUrl.password || configuredUrl.search || configuredUrl.hash ||
        configuredUrl.pathname !== "/" ||
        (configuredUrl.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && loopbackHost && configuredUrl.protocol === "http:"))
      ) return false;
      expectedOrigin = configuredUrl.origin;
    } else {
      const host = request.headers.get("host");
      if (host) expectedOrigin = new URL(`${requestUrl.protocol}//${host}`).origin;
    }
    return Boolean(source && new URL(source).origin === expectedOrigin);
  }
  catch { return false; }
}
