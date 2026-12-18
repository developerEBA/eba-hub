export type ActiveProject = {
  id: string;
  department: string;
  period_kind: "week" | "month" | "year";
  period_start: string;
  status: string;
};

export type ActiveProjectAssignment = {
  plan_id: string | null;
  status: string | null;
  department_plans: ActiveProject | null;
};

const closedStatuses = new Set(["completed", "cancelled", "archived"]);
const activeTaskStatuses = new Set(["not_started", "in_progress", "blocked"]);

export function activeAssignedProjects(rows: ActiveProjectAssignment[]) {
  const projects = new Map<string, ActiveProject>();
  for (const row of rows) {
    const project = row.department_plans;
    if (!row.plan_id || !project || project.id !== row.plan_id
      || closedStatuses.has(project.status.toLowerCase()) || project.status !== "submitted"
      || !activeTaskStatuses.has((row.status ?? "").toLowerCase())) continue;
    projects.set(project.id, project);
  }
  return [...projects.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function activeProjectsHref() {
  return "/dashboard/projects?tab=department-plans&assigned=active";
}
