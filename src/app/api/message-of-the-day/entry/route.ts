import { NextResponse } from "next/server";
import { goodVibesActor, goodVibesSameOrigin } from "../../good-vibes/actor";

const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };
export async function POST(request: Request) {
  if (!goodVibesSameOrigin(request)) return NextResponse.json({ error: "Origin denied." }, { status: 403, headers });
  const actor = await goodVibesActor();
  if (!actor) return NextResponse.json({ error: "An active Hub account is required." }, { status: 401, headers });
  const { data, error } = await actor.client.rpc("message_of_the_day_entry");
  if (error) return NextResponse.json({ error: "Message of the day is temporarily unavailable." }, { status: 503, headers });
  return NextResponse.json(data, { headers });
}
