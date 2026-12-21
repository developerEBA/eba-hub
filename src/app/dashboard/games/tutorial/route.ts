import { gamesAuth, noStore } from "../server";
import { trustedOrigin } from "../../../../lib/staff-access/server";

export async function POST(request: Request) {
  if (!trustedOrigin(request)) return Response.json({ error: "Request origin denied." }, { status: 403, headers: noStore });
  const auth = await gamesAuth();
  if (!auth) return Response.json({ error: "Sign in again." }, { status: 401, headers: noStore });
  try {
    const body = await request.json();
    if (body?.complete !== true) return Response.json({ error: "Tutorial completion is required." }, { status: 400, headers: noStore });
    const { error } = await auth.client.auth.updateUser({ data: { ludo_tutorial_v1: true } });
    if (error) return Response.json({ error: "Tutorial progress could not be saved." }, { status: 503, headers: noStore });
    return Response.json({ ok: true }, { headers: noStore });
  } catch {
    return Response.json({ error: "Tutorial progress could not be saved." }, { status: 400, headers: noStore });
  }
}
