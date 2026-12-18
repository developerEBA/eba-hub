import { requireEmployeeDashboardAccess } from "../../access";

export async function GET(request: Request) {
  try {
    const { client } = await requireEmployeeDashboardAccess();
    const department = new URL(request.url).searchParams.get("department") ?? "";
    if (!department || department.length > 80) return Response.json({ reviewers: [] }, { headers: { "Cache-Control": "private, no-store" } });
    const { data, error } = await client.rpc("approval_hod_reviewers", { p_department: department });
    if (error) return Response.json({ error: "Reviewer list is unavailable." }, { status: 503 });
    return Response.json({ reviewers: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return Response.json({ error: "Active Employee access is required." }, { status: 401 }); }
}
