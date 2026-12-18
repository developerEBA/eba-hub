import { staffActor, staffHeaders, staffRPC } from "../../../../../lib/staff-access/server";
import { idPattern } from "../../../../../lib/staff-access/model";

export async function GET(request: Request) {
  const actor = await staffActor();
  if (!actor) return Response.json({ error: "Active CEO/Admin access required." }, { status: 403, headers: staffHeaders });
  const id = new URL(request.url).searchParams.get("id");
  if (!idPattern.test(id ?? "")) return Response.json({ error: "Staff record unavailable." }, { status: 400, headers: staffHeaders });
  try {
    return Response.json(await staffRPC("impact", actor.id, { id }), { headers: staffHeaders });
  } catch {
    return Response.json({ error: "Unfinished work could not be loaded." }, { status: 503, headers: staffHeaders });
  }
}
