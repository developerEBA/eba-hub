import { requireOverviewAccess } from "../../../access";
import { loadNotificationPage, type NotificationRole } from "../../data";

const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  try {
    const { client, user, role } = await requireOverviewAccess();
    const raw = new URL(request.url).searchParams.get("before");
    const before = raw === null ? undefined : /^[1-9]\d{0,14}$/.test(raw) ? Number(raw) : NaN;
    if (before !== undefined && (!Number.isSafeInteger(before) || before < 1))
      return Response.json({ error: "Invalid history cursor." }, { status: 400, headers });
    const page = await loadNotificationPage(client, role as NotificationRole, user.id, { before, limit: 30 });
    if (page.error) return Response.json({ error: "Notification history could not be loaded." }, { status: 503, headers });
    return Response.json({ items: page.items, nextBefore: page.nextBefore }, { headers });
  } catch {
    return Response.json({ error: "Sign in again." }, { status: 401, headers });
  }
}

