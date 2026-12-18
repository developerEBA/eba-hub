import { NextResponse } from "next/server";
import { requireOverviewAccess } from "../../../access";

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (!origin || new URL(origin).origin !== new URL(request.url).origin) return NextResponse.json({ error: "Request unavailable." }, { status: 403 });
    let input: unknown;
    try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid announcement." }, { status: 400 }); }
    if (!input || typeof input !== "object") return NextResponse.json({ error: "Invalid announcement." }, { status: 400 });
    const { id, revision } = input as { id?: unknown; revision?: unknown };
    if (typeof id !== "string" || !/^[\da-f-]{36}$/i.test(id) || !Number.isSafeInteger(revision) || Number(revision) < 1)
      return NextResponse.json({ error: "Invalid announcement." }, { status: 400 });
    const { client } = await requireOverviewAccess();
    const { data, error } = await client.rpc("announcement_record_view", { p_id: id, p_revision: revision });
    if (error || data !== true) return NextResponse.json({ error: "Announcement unavailable." }, { status: 409, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ viewed: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Announcement unavailable." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
}
