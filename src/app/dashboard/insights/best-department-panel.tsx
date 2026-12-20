import { BestDepartmentWorkflow, type DepartmentAwardData } from "./best-department-workflow";
import { departmentNames } from "../connect/model";

type Client = Awaited<ReturnType<typeof import("../access").requireOverviewAccess>>["client"];
type Role = "CEO" | "Admin" | "HOD" | "Employee";

function currentQuarter() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit" }).formatToParts(new Date());
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const quarterMonth = Math.floor((month - 1) / 3) * 3 + 1;
  return `${year}-${String(quarterMonth).padStart(2, "0")}-01`;
}

function shiftQuarter(value: string, amount: number) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + amount * 3);
  return date.toISOString().slice(0, 10);
}

export async function BestDepartmentPanel({ client, role, userId }: { client: Client; role: Role; userId: string }) {
  const quarter = currentQuarter();
  const earliest = shiftQuarter(quarter, -7);
  const management = role === "CEO" || role === "Admin";
  const quarters = Array.from({ length: 8 }, (_, index) => shiftQuarter(quarter, -index));
  const [resultsResult, nominationsResult, reviewsResult, selectionsResult, assignmentsResult, statusResults] = await Promise.all([
    client.from("best_department_results").select("quarter_start,department,outcome,result_label,public_reason,published_at")
      .not("published_at", "is", null).order("quarter_start", { ascending: false }).limit(8),
    management ? client.from("best_department_nominations").select("id,quarter_start,department,nominated_by,deliverables,task_completion,deadlines,quality,quarterly_report,evidence_url,submitted_at")
      .gte("quarter_start", earliest).lte("quarter_start", quarter).order("quarter_start", { ascending: false }).order("department")
      : Promise.resolve({ data: [], error: null }),
    management ? client.from("best_department_reviews").select("nomination_id,reviewer_id,reviewer_role,deliverables_score,task_completion_score,deadlines_score,quality_score,quarterly_report_score,evidence_notes,reviewed_at")
      .gte("reviewed_at", new Date(`${earliest}T00:00:00Z`).toISOString()) : Promise.resolve({ data: [], error: null }),
    management ? client.from("best_department_selections").select("quarter_start,reviewer_id,reviewer_role,department,rationale,selected_at")
      .gte("quarter_start", earliest).lte("quarter_start", quarter) : Promise.resolve({ data: [], error: null }),
    client.from("staff_department_assignments").select("department").order("department"),
    management ? Promise.all(quarters.map((value) => client.rpc("best_department_selection_status", { p_quarter_start: value })))
      : Promise.resolve([]),
  ]);
  const departmentIds = [...new Set((assignmentsResult.data ?? []).map((row) => row.department).filter((value): value is string => Boolean(value)))];
  if (management && !departmentIds.includes("administration")) departmentIds.push("administration");
  const data: DepartmentAwardData = {
    quarter, quarters,
    departments: departmentIds.map((id) => ({ id, label: departmentNames[id] ?? id })),
    results: resultsResult.data ?? [], nominations: nominationsResult.data ?? [],
    reviews: reviewsResult.data ?? [], selections: selectionsResult.data ?? [],
    statuses: Object.fromEntries(statusResults.map((result, index) => [quarters[index], result.error ? null : (result.data?.[0] ?? null)])),
    resultsUnavailable: Boolean(resultsResult.error),
    error: Boolean(resultsResult.error || nominationsResult.error || reviewsResult.error || selectionsResult.error || assignmentsResult.error || statusResults.some((result) => result.error)),
  };
  return <BestDepartmentWorkflow role={role} userId={userId} data={data} />;
}
