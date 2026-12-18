import { NextResponse } from "next/server";
import { goodVibesActor, goodVibesSameOrigin } from "../actor";

const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };
export async function GET(request: Request) {
  const actor = await goodVibesActor();
  if (!actor) return NextResponse.json({ error: "An active Hub account is required." }, { status: 401, headers });
  const { data, error } = await actor.client.rpc("good_vibes_get_preference");
  if (error) return NextResponse.json({ error: "Preference unavailable." }, { status: 503, headers });
  return NextResponse.json({ muted: data === true }, { headers });
}
export async function PUT(request: Request) {
  if (!goodVibesSameOrigin(request)) return NextResponse.json({ error: "Origin denied." }, { status: 403, headers });
  const actor = await goodVibesActor();
  if (!actor) return NextResponse.json({ error: "An active Hub account is required." }, { status: 401, headers });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid preference." }, { status: 400, headers }); }
  if (!body || typeof body !== "object" || typeof (body as { muted?: unknown }).muted !== "boolean")
    return NextResponse.json({ error: "Invalid preference." }, { status: 400, headers });
  const { data, error } = await actor.client.rpc("good_vibes_set_muted", { p_muted: (body as { muted: boolean }).muted });
  if (error) return NextResponse.json({ error: "Preference could not be saved." }, { status: 503, headers });
  return NextResponse.json({ muted: data === true }, { headers });
}
