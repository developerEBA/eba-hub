import { NextResponse } from "next/server";
import { goodVibesActor, goodVibesSameOrigin } from "../actor";

const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };
async function adminActor() {
  const actor = await goodVibesActor();
  return actor && (actor.role === "Admin" || actor.role === "CEO") ? actor : null;
}
export async function GET() {
  const actor = await adminActor();
  if (!actor) return NextResponse.json({ error: "An active CEO or Admin account is required." }, { status: 401, headers });
  const { data, error } = await actor.client.rpc("good_vibes_get_settings");
  if (error) return NextResponse.json({ error: "Timing settings are unavailable." }, { status: 503, headers });
  return NextResponse.json(data, { headers });
}
export async function PUT(request: Request) {
  if (!goodVibesSameOrigin(request)) return NextResponse.json({ error: "Origin denied." }, { status: 403, headers });
  const actor = await adminActor();
  if (!actor) return NextResponse.json({ error: "An active CEO or Admin account is required." }, { status: 401, headers });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "Invalid timing settings." }, { status: 400, headers }); }
  const integer = (value: unknown) => Number.isSafeInteger(value);
  const time = (value: unknown) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  if (!integer(body.firstDelay) || !integer(body.secondDelay) || !integer(body.followupMin) || !integer(body.followupMax)
    || !time(body.workStart) || !time(body.workEnd)) return NextResponse.json({ error: "Enter valid minute intervals and work hours." }, { status: 400, headers });
  const { data, error } = await actor.client.rpc("good_vibes_set_settings", {
    p_first_delay: body.firstDelay, p_second_delay: body.secondDelay, p_followup_min: body.followupMin,
    p_followup_max: body.followupMax, p_work_start: body.workStart, p_work_end: body.workEnd,
  });
  if (error) return NextResponse.json({ error: "Timing settings could not be saved." }, { status: 400, headers });
  return NextResponse.json(data, { headers });
}
