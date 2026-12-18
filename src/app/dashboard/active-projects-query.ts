import type { requireOverviewAccess } from "./access";
import { activeAssignedProjects, type ActiveProjectAssignment } from "./active-projects-model";

type OverviewClient = Awaited<ReturnType<typeof requireOverviewAccess>>["client"];
type ProjectRole = "CEO" | "Admin" | "HOD";
type QueryError = { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };

function safeDiagnosticText(value: unknown) {
  if (typeof value !== "string") return undefined;
  return value
    .replace(/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/gi, "[id]")
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/https?:\/\/[^\s)]+/gi, "[url]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\b(?:eyJ|sb_secret_|sb_publishable_)[A-Za-z\d._-]+/g, "[redacted]")
    .slice(0, 240);
}

function logActiveProjectsFailure(role: ProjectRole, phase: string, error: QueryError) {
  const code = typeof error.code === "string" && /^[A-Za-z\d_-]{1,48}$/.test(error.code)
    ? error.code : "UNKNOWN";
  console.error("[active-projects] query failed", {
    role,
    phase,
    code,
    message: safeDiagnosticText(error.message),
    details: safeDiagnosticText(error.details),
    hint: safeDiagnosticText(error.hint),
  });
}

export async function loadActiveAssignedProjects(client: OverviewClient, userId: string, role: ProjectRole) {
  const assignments = await client
    .from("department_plan_items")
    .select("plan_id,status")
    .eq("assignee_user_id", userId)
    .in("status", ["not_started", "in_progress", "blocked"])
    .order("plan_id");

  if (assignments.error) {
    logActiveProjectsFailure(role, "assigned-items", assignments.error);
    return { error: true, projects: [] };
  }

  const planIds = [...new Set((assignments.data ?? []).map((row) => row.plan_id).filter((id): id is string => Boolean(id)))];
  if (!planIds.length) return { error: false, projects: [] };

  const plans = await client
    .from("department_plans")
    .select("id,status,department,period_kind,period_start")
    .in("id", planIds)
    .eq("status", "submitted")
    .order("id");

  if (plans.error) {
    logActiveProjectsFailure(role, "submitted-plans", plans.error);
    return { error: true, projects: [] };
  }

  const plansById = new Map((plans.data ?? []).map((plan) => [plan.id, plan]));
  const inaccessibleCount = planIds.filter((id) => !plansById.has(id)).length;
  if (inaccessibleCount) {
    logActiveProjectsFailure(role, "assigned-plan-visibility", {
      code: "ACTIVE_PROJECT_PARENT_MISMATCH",
      message: `${inaccessibleCount} assigned plan(s) were not returned by the current authenticated plan query.`,
    });
    return { error: true, projects: [] };
  }

  const rows: ActiveProjectAssignment[] = (assignments.data ?? []).map((row) => ({
    plan_id: row.plan_id,
    status: row.status,
    department_plans: row.plan_id ? plansById.get(row.plan_id) ?? null : null,
  }));
  return { error: false, projects: activeAssignedProjects(rows) };
}
