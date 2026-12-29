import { requireHodDashboardAccess, requireOverviewAccess } from "../../access";
import { periodStart } from "../period";
import { loadPlanAssignees } from "../assignees";
import { uuidPattern } from "../../calendar/model";

const headers = { "Cache-Control": "private, no-store" };
const periods = ["week", "month", "year"] as const;

const employeeHeaders = { "Cache-Control": "private, no-store" };

export async function GET() {
  try {
    const { client, role } = await requireOverviewAccess();
    if (!["Employee", "CEO", "Admin", "HOD"].includes(role)) return Response.json({ error: "Project access required." }, { status: 403, headers: employeeHeaders });
    const [tasks, people] = await Promise.all([
      client.rpc("employee_project_list"),
      client.rpc("employee_project_people"),
    ]);
    if (tasks.error || people.error) return Response.json({ error: "Projects could not be loaded. Retry after checking account access and workspace setup." }, { status: 503, headers: employeeHeaders });
    return Response.json({ tasks: tasks.data ?? [], people: people.data ?? [] }, { headers: employeeHeaders });
  } catch {
    return Response.json({ error: "Projects could not be loaded. Retry shortly." }, { status: 503, headers: employeeHeaders });
  }
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return Response.json({ error: "Request origin rejected." }, { status: 403, headers });
  try {
    const access = await requireOverviewAccess();
    const raw = await request.text();
    if (raw.length > 30000) return Response.json({ error: "Project request too large." }, { status: 413, headers: employeeHeaders });
    const body = JSON.parse(raw) as Record<string, unknown>;
    const uuid = (value: unknown) => typeof value === "string" && uuidPattern.test(value);
    const validDate = (value: unknown) => {
      if (value === null || value === undefined || value === "") return true;
      if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
      const parsed = new Date(`${value}T00:00:00.000Z`);
      return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
    };
    if (body.action === "save_task") {
      if (!uuid(body.requestId) || (body.taskId !== null && body.taskId !== undefined && !uuid(body.taskId))
        || typeof body.title !== "string" || body.title.trim().length < 1 || body.title.length > 160
        || !uuid(body.assigneeId)
        || !validDate(body.dueDate)
        || (body.taskId == null ? body.version !== null : !Number.isSafeInteger(body.version) || Number(body.version) < 1)) {
        return Response.json({ error: "Provide a valid title, assignee, due date and current task version." }, { status: 400, headers: employeeHeaders });
      }
      if (access.role === "Employee") {
        if (body.taskId == null && body.assigneeId !== access.user.id) {
          return Response.json({ error: "Employees can create standalone tasks only for themselves." }, { status: 403, headers: employeeHeaders });
        }
        if (body.taskId != null) {
          const visibleTasks = await access.client.rpc("employee_project_list");
          const current = (Array.isArray(visibleTasks.data) ? visibleTasks.data : []).find((task) =>
            task.task_id === body.taskId && task.record_type === "employee_task" && task.is_assigner && task.can_edit,
          ) as { assignee_user_id?: string } | undefined;
          if (visibleTasks.error || !current || current.assignee_user_id !== body.assigneeId || current.assignee_user_id !== access.user.id) {
            return Response.json({ error: "Employees may edit their personal tasks but cannot reassign a task." }, { status: 403, headers: employeeHeaders });
          }
        }
      }
      const result = await access.client.rpc("employee_project_task_save", {
        p_request: body.requestId, p_task: body.taskId ?? null, p_expected_version: body.version ?? null,
        p_title: body.title.trim(), p_due_date: body.dueDate ?? null, p_assignee: body.assigneeId,
      });
      if (result.error) return Response.json({ error: /assigner|active|verified|changed|version|request id|completed|deleted/i.test(result.error.message) ? result.error.message : "Task could not be saved. Retry shortly." }, { status: 409, headers: employeeHeaders });
      return Response.json(result.data, { headers: employeeHeaders });
    }
    if (body.action === "delete_task") {
      if (!uuid(body.taskId) || !Number.isSafeInteger(body.version) || Number(body.version) < 1) {
        return Response.json({ error: "Choose a valid task and current version." }, { status: 400, headers: employeeHeaders });
      }
      const result = await access.client.rpc("employee_project_task_delete", { p_task: body.taskId, p_expected_version: body.version });
      if (result.error) {
        const conflict = result.error.code === "40001";
        return Response.json({ error: conflict ? "Task changed; refresh before deleting." : result.error.code === "42501" ? "Only the authorized task assigner can delete this task." : "Task could not be deleted. Retry shortly." }, { status: conflict ? 409 : result.error.code === "42501" ? 403 : 503, headers: employeeHeaders });
      }
      return Response.json(result.data, { headers: employeeHeaders });
    }
    if (body.action === "update_status") {
      if (!uuid(body.taskId) || !["department_plan", "employee_task"].includes(String(body.recordType))
        || !["not_started", "in_progress", "blocked", "completed"].includes(String(body.status))) {
        return Response.json({ error: "Choose a valid task and status." }, { status: 400, headers: employeeHeaders });
      }
      const rpc = body.recordType === "department_plan" ? "employee_department_plan_item_status" : "employee_project_task_status";
      const args = body.recordType === "department_plan"
        ? { p_item: body.taskId, p_status: body.status }
        : { p_task: body.taskId, p_status: body.status };
      const result = await access.client.rpc(rpc, args);
      if (result.error) return Response.json({ error: /assigned|employee|task|status/i.test(result.error.message) ? result.error.message : "Task status could not be saved. Retry shortly." }, { status: 403, headers: employeeHeaders });
      return Response.json(result.data, { headers: employeeHeaders });
    }
    if (body.action === "save_department_plan") {
      if (!uuid(body.requestId) || (body.planId !== null && body.planId !== undefined && !uuid(body.planId))
        || (body.expectedVersion !== null && body.expectedVersion !== undefined && (!Number.isSafeInteger(body.expectedVersion) || Number(body.expectedVersion) < 1))
        || typeof body.department !== "string" || typeof body.period !== "string" || !periods.includes(body.period as (typeof periods)[number])
        || typeof body.periodStart !== "string" || periodStart(body.periodStart, body.period as (typeof periods)[number]) !== body.periodStart
        || typeof body.title !== "string" || body.title.length > 160 || typeof body.summary !== "string" || body.summary.length > 4000
        || !Array.isArray(body.items) || body.items.length > 50 || typeof body.submit !== "boolean") {
        return Response.json({ error: "Check the plan title, period and work items." }, { status: 400, headers });
      }
      const employee = access.role === "Employee";
      const administrator = access.role === "Admin";
      if (!employee && !administrator && access.role !== "HOD") return Response.json({ error: "Plan editing is unavailable for this role." }, { status: 403, headers });
      if (employee) {
        const assigned = await access.client.from("staff_department_assignments").select("department").eq("user_id", access.user.id);
        if (assigned.error || !(assigned.data ?? []).some((row) => row.department === body.department)) {
          return Response.json({ error: "Choose a currently assigned department." }, { status: 403, headers });
        }
      } else if (administrator) {
        if (body.department !== "administration") return Response.json({ error: "Admins may edit only their Administration plan." }, { status: 403, headers });
      } else {
        const hodAccess = await requireHodDashboardAccess();
        if (hodAccess.role !== "HOD" || !hodAccess.departments.includes(body.department)) return Response.json({ error: "Choose a currently assigned department." }, { status: 403, headers });
      }
      const items = body.items.map((item) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid work item.");
        const task = item as Record<string, unknown>;
        if (task.id !== undefined && task.id !== null && !uuid(task.id)) throw new Error("Invalid work item ID.");
        if (typeof task.title !== "string" || task.title.length > 160 || typeof task.assignee_user_id !== "string" || !uuid(task.assignee_user_id)
          || !validDate(task.due_date) || !( ["not_started", "in_progress", "blocked", "completed"] as unknown[]).includes(task.status)) throw new Error("Complete each work item with a valid title, assignee, status and due date.");
        if (employee && task.assignee_user_id !== access.user.id) throw new Error("Employees may assign department-plan work only to themselves.");
        return { id: task.id ?? null, title: task.title, assignee_user_id: task.assignee_user_id, due_date: task.due_date ?? null, status: task.status };
      });
      if (!employee) {
        const eligible = await loadPlanAssignees([body.department], administrator);
        if (!eligible.ready) return Response.json({ error: "Assigned member list is unavailable. Retry after checking workspace setup." }, { status: 503, headers });
        const eligibleIds = new Set(eligible.people.map((person) => person.user_id));
        if (items.some((item) => !eligibleIds.has(item.assignee_user_id))) throw new Error(administrator
          ? "Assign Administration work only to an active verified Admin."
          : "Assign work only to an active verified person currently assigned to this department.");
      }
      const rpc = employee ? "employee_department_plan_save" : administrator ? "admin_department_plan_save" : "hod_department_plan_save";
      const result = await access.client.rpc(rpc, {
        p_request: body.requestId, p_department: body.department, p_period_kind: body.period, p_period_start: body.periodStart,
        p_plan_id: body.planId ?? null, p_expected_version: body.expectedVersion ?? null, p_title: body.title, p_summary: body.summary,
        p_items: items, p_submit: body.submit,
      });
      if (result.error) {
        const known = /Employee|HOD|draft|changed|Request ID|department|work item|period|title|assig|eligible|assigned/i.test(result.error.message);
        return Response.json({ error: known ? result.error.message : "Plan could not be saved. Try again later." }, { status: known ? 409 : 503, headers });
      }
      return Response.json(result.data, { headers });
    }
    if (access.role === "Employee") return Response.json({ error: "Choose a supported project action." }, { status: 400, headers: employeeHeaders });
    if (access.role !== "HOD") return Response.json({ error: "HOD plan editor unavailable." }, { status: 403, headers });
    const { client, role, departments } = await requireHodDashboardAccess();
    if (role !== "HOD") return Response.json({ error: "HOD plan editor unavailable." }, { status: 403, headers });
    if (typeof body.requestId !== "string" || !uuidPattern.test(body.requestId)) throw new Error("Invalid request ID.");
    if (typeof body.department !== "string" || !departments.includes(body.department)) throw new Error("Choose a currently assigned department.");
    if (typeof body.period !== "string" || !periods.includes(body.period as (typeof periods)[number])) throw new Error("Choose a supported period.");
    if (typeof body.periodStart !== "string" || periodStart(body.periodStart, body.period as (typeof periods)[number]) !== body.periodStart) throw new Error("Choose a valid period start date.");
    if (body.planId !== null && (typeof body.planId !== "string" || !uuidPattern.test(body.planId))) throw new Error("Invalid plan.");
    if (body.expectedVersion !== null && (!Number.isInteger(body.expectedVersion) || Number(body.expectedVersion) < 1)) throw new Error("Refresh the plan before saving.");
    if (typeof body.title !== "string" || body.title.length > 160 || typeof body.summary !== "string" || body.summary.length > 4000) throw new Error("Check the title and summary lengths.");
    if (!Array.isArray(body.items) || body.items.length > 50) throw new Error("A plan can contain up to 50 work items.");
    const items = body.items.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid work item.");
      const task = item as Record<string, unknown>;
      if (task.id !== undefined && task.id !== null && (typeof task.id !== "string" || !uuidPattern.test(task.id))) throw new Error("Invalid work item ID.");
      if (typeof task.title !== "string" || task.title.length > 160 || typeof task.assignee_user_id !== "string" || !uuidPattern.test(task.assignee_user_id)) throw new Error("Each work item needs a title and a real assigned person.");
      if (task.due_date !== null && task.due_date !== undefined && (typeof task.due_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(task.due_date))) throw new Error("Invalid work item due date.");
      if (!(["not_started", "in_progress", "blocked", "completed"] as unknown[]).includes(task.status)) throw new Error("Choose a supported task status.");
      return { id: task.id ?? null, title: task.title, assignee_user_id: task.assignee_user_id, due_date: task.due_date ?? null, status: task.status };
    });
    const eligible=await loadPlanAssignees([body.department]);
    if(!eligible.ready)return Response.json({error:"Assigned member list is unavailable. Retry after checking workspace setup."},{status:503,headers});
    const eligibleIds=new Set(eligible.people.map((person)=>person.user_id));
    if(items.some((item)=>!eligibleIds.has(item.assignee_user_id)))throw new Error("Assign work only to an active verified person currently assigned to this department.");
    const result = await client.rpc("hod_department_plan_save", {
      p_request: body.requestId, p_department: body.department, p_period_kind: body.period, p_period_start: body.periodStart,
      p_plan_id: body.planId, p_expected_version: body.expectedVersion, p_title: body.title, p_summary: body.summary,
      p_items: items, p_submit: body.submit === true,
    });
    if (result.error) {
      const known = /Assigned HOD|draft|changed|Request ID|department|work item|period|title|assig|eligible|assigned/i.test(result.error.message);
      return Response.json({ error: known ? result.error.message : "Plan could not be saved. Try again later." }, { status: known ? 409 : 503, headers });
    }
    return Response.json(result.data, { headers });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Plan could not be saved." }, { status: 400, headers });
  }
}
