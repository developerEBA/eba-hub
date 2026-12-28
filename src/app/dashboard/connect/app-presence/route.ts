import { requireOverviewAccess } from "../../access";
import { isConversationId } from "../model";

const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };

export async function GET() {
  const { client } = await requireOverviewAccess();
  const { data, error } = await client.rpc("connect_online_people");
  if (error) return Response.json({ error: "Presence unavailable." }, { status: 403, headers });
  return Response.json({ online: Array.isArray(data) ? data : [] }, { headers });
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return Response.json({ error: "Origin denied." }, { status: 403, headers });
  const { client, user } = await requireOverviewAccess();
  let payload: { session?: unknown; active?: unknown; expectedUserId?: unknown };
  try { payload = await request.json(); } catch { return new Response(null, { status: 400, headers }); }
  if (!payload || !isConversationId(payload.session) || typeof payload.active !== "boolean" || !isConversationId(payload.expectedUserId))
    return new Response(null, { status: 400, headers });
  if (payload.expectedUserId !== user.id) return new Response(null, { status: 403, headers });
  const { error } = await client.rpc("connect_update_app_presence", { p_session: payload.session, p_active: payload.active });
  return new Response(null, { status: error ? 403 : 204, headers });
}
