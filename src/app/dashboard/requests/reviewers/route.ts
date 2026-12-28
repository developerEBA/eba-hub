import { requireOverviewAccess } from "../../access";
import { approvalDepartments } from "../../approvals/department-approval-types";

const headers = { "Cache-Control": "private, no-store" };
const labels: Record<string, string> = { ceo: "CEO", admin: "Admin", hod: "HOD" };
export async function GET(request: Request) {
  try {
    const { client, role } = await requireOverviewAccess();
    if (role === "CEO") return Response.json({ reviewers: [] }, { headers });
    const department = new URL(request.url).searchParams.get("department") ?? "";
    if (!approvalDepartments.includes(department)) return Response.json({ reviewers: [] }, { headers });
    const { data, error } = await client.rpc("approval_reviewers", { p_department: department });
    if (error) return Response.json({ error: "Approver list is unavailable." }, { status: 503, headers });
    return Response.json({ reviewers: (data ?? []).filter((person: { role:string }) => Object.hasOwn(labels, person.role)).map((person: { id:string; name:string; role:string }) => ({ id: person.id, name: person.name, role: labels[person.role] })) }, { headers });
  } catch { return Response.json({ error: "Active Hub access is required." }, { status: 401, headers }); }
}
