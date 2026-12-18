import { requireOverviewAccess } from "../../access";

const headers = { "Cache-Control": "private, no-store" };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const currentPeriod = () => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit" }).formatToParts(new Date());
  return `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}-01`;
};

export async function GET() {
  try {
    const { client, role } = await requireOverviewAccess();
    if (role !== "Employee" && role !== "HOD") return Response.json({ error: "Voting is unavailable for this account." }, { status: 403, headers });
    const voter = role === "HOD" ? "hod" : "employee";
    const suffix = voter === "hod" ? "hod_" : "";
    const [candidates, submitted] = await Promise.all([
      client.rpc(`period_recognition_${suffix}employee_month_candidates`),
      client.rpc(`period_recognition_${suffix}employee_month_submitted`),
    ]);
    if (candidates.error || submitted.error) return Response.json({ error: "Nominations are temporarily unavailable." }, { status: 503, headers });
    return Response.json({ period: currentPeriod(), candidates: candidates.data ?? [], submitted: submitted.data === true }, { headers });
  } catch { return Response.json({ error: "Active Employee access is required." }, { status: 401, headers }); }
}

export async function POST(request: Request) {
  try {
    if (request.headers.get("origin") !== new URL(request.url).origin) return Response.json({ error: "Request unavailable." }, { status: 403, headers });
    const { client, role } = await requireOverviewAccess();
    if (role !== "Employee" && role !== "HOD") return Response.json({ error: "Voting is unavailable for this account." }, { status: 403, headers });
    const body = await request.json().catch(() => null) as { nominee?: unknown } | null;
    if (!body || typeof body.nominee !== "string" || !uuid.test(body.nominee)) return Response.json({ error: "Choose an eligible colleague." }, { status: 400, headers });
    const functionName = role === "HOD" ? "period_recognition_hod_employee_month_vote" : "period_recognition_employee_month_vote";
    const { data, error } = await client.rpc(functionName, { p_nominee: body.nominee });
    if (error) return Response.json({ error: "Your nomination could not be saved. Try again." }, { status: 503, headers });
    return Response.json({ saved: data === true }, { headers });
  } catch { return Response.json({ error: "Active Hub access is required." }, { status: 401, headers }); }
}
