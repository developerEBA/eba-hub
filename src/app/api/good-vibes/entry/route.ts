import { NextResponse } from "next/server";
import { goodVibesActor, goodVibesSameOrigin } from "../actor";

const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };

// Compatibility endpoint for installed dashboards that still call the legacy
// daily entry RPC while the new application rolls out.
export async function POST(request: Request) {
  if (!goodVibesSameOrigin(request)) return NextResponse.json({ error: "Origin denied." }, { status: 403, headers });
  const actor = await goodVibesActor();
  if (!actor) return NextResponse.json({ error: "An active Hub account is required." }, { status: 401, headers });
  const { data, error } = await actor.client.rpc("good_vibes_dashboard_entry");
  if (error) return NextResponse.json({ error: "Message of the day is temporarily unavailable." }, { status: 503, headers });
  return NextResponse.json(data, { headers });
}
