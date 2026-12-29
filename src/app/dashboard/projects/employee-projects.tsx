"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { announceTodayFocusTaskChange } from "../today-focus-refresh";
import { taskDueDateError, taskTitleError, parseBulkTaskLines } from "./bulk-task-input";
import { taskDateLabel, taskIsOverdue, taskStatusLabel } from "../task-status";
import { hasMissingProjectTaskCreationTime, projectTaskScopes, sortProjectTasks } from "./task-scope-model";

export type EmployeeProjectTask = {
  task_id: string;
  record_type: "department_plan" | "employee_task";
  title: string;
  due_date: string | null;
  status: string;
  version: number;
  assignee_user_id: string;
  assignee_name: string;
  assignee_available: boolean;
  assigned_by_user_id: string | null;
  assigned_by_name: string | null;
  is_assignee: boolean;
  is_assigner: boolean;
  can_update: boolean;
  can_edit: boolean;
  employee_reported_at: string | null;
  created_at?: string | null;
  hod_completed_at: string | null;
  hod_completed_by: string | null;
};
export type EmployeeProjectPerson = { user_id: string; display_name: string };
type DialogMode = "self" | "multiple" | "employee" | null;
type BulkDraft = { id: string; requestId: string; title: string; dueDate: string; savedTaskId: string | null; saveError: string };
const statuses = ["not_started", "in_progress", "blocked", "completed"] as const;

function ProjectTaskActions({ role, assignees, openDialog }: { role: "CEO" | "Admin" | "HOD" | "Employee"; assignees: EmployeeProjectPerson[]; openDialog: (mode: Exclude<DialogMode, null>) => void }) {
  return <div className="eba-project-actions" aria-label="Project task actions"><button type="button" className="eba-project-actions__primary" onClick={() => openDialog("self")}>Add task</button><details className="eba-project-actions__menu"><summary aria-label="More task creation options" title="More task creation options"><span aria-hidden="true">⌄</span></summary><div><button type="button" onClick={() => openDialog("multiple")}>Add multiple tasks</button>{role !== "Employee" && <button type="button" onClick={() => openDialog("employee")} disabled={!assignees.length}>Assign task</button>}</div></details></div>;
}

export function EmployeeProjects({
  initialTasks,
  people,
  userId,
  loadError,
  role,
  activeView = "my-tasks",
  initialArchiveScope = "all",
}: {
  initialTasks: EmployeeProjectTask[];
  people: EmployeeProjectPerson[];
  userId: string;
  loadError: boolean;
  role: "CEO" | "Admin" | "HOD" | "Employee";
  activeView?: "my-tasks" | "assigned-to-me" | "archive";
  initialArchiveScope?: string;
}) {
  const [tasks, setTasks] = useState(initialTasks);
  const [assignees] = useState(people);
  const [error, setError] = useState(loadError ? "Projects could not be loaded. Retry to check your assigned work." : "");
  const [dialogError, setDialogError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [dialogMode, setDialogMode] = useState<DialogMode>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selfTitle, setSelfTitle] = useState("");
  const [selfDueDate, setSelfDueDate] = useState("");
  const [selfRequestId, setSelfRequestId] = useState<string | null>(null);
  const [employeeTitle, setEmployeeTitle] = useState("");
  const [employeeDueDate, setEmployeeDueDate] = useState("");
  const [employeeAssigneeId, setEmployeeAssigneeId] = useState(people[0]?.user_id ?? "");
  const [employeeRequestId, setEmployeeRequestId] = useState<string | null>(null);
  const [bulkText, setBulkText] = useState("");
  const [bulkDrafts, setBulkDrafts] = useState<BulkDraft[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EmployeeProjectTask | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (deleteTarget && dialog && !dialog.open) dialog.showModal();
    if (!deleteTarget && dialog?.open) dialog.close();
  }, [deleteTarget]);
  const [managedAssignmentsOpen,setManagedAssignmentsOpen]=useState(false);
  const [archiveSearch, setArchiveSearch] = useState("");
  const [archiveFilter, setArchiveFilter] = useState(initialArchiveScope);
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("priority");
  const [headingActions,setHeadingActions]=useState<HTMLElement|null>(null);
  useEffect(()=>{
    const target=document.getElementById("eba-projects-heading-actions");
    if(!target)return;
    const frame=requestAnimationFrame(()=>setHeadingActions(target));
    return()=>cancelAnimationFrame(frame);
  },[]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (dialogMode && !dialog.open) dialog.showModal();
    if (!dialogMode && dialog.open) dialog.close();
  }, [dialogMode]);

  async function refresh() {
    try {
      const response = await fetch("/dashboard/projects/api", { cache: "no-store" });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error ?? "Projects could not be loaded.");
      setTasks(value.tasks ?? []);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Projects could not be loaded. Retry shortly.");
    }
  }

  function openDialog(mode: Exclude<DialogMode, null>) {
    setDialogError("");
    setNotice("");
    if (mode === "self") { setSelfTitle(""); setSelfDueDate(""); setSelfRequestId(null); }
    if (mode === "employee") {
      setEmployeeTitle(""); setEmployeeDueDate(""); setEmployeeAssigneeId(assignees[0]?.user_id ?? ""); setEmployeeRequestId(null);
    }
    if (mode === "multiple" && !bulkDrafts.length) setBulkText("");
    setDialogMode(mode);
  }

  async function createTask(title: string, dueDate: string, assigneeId: string, requestId: string | null, setRequestId: (value: string | null) => void) {
    const titleError = taskTitleError(title);
    const dateError = taskDueDateError(dueDate);
    if (titleError || dateError || !assigneeId) {
      setDialogError(titleError || dateError || "Choose an assignee.");
      return false;
    }
    if (busy) return false;
    const stableRequestId = requestId ?? crypto.randomUUID();
    setRequestId(stableRequestId);
    setBusy("create");
    setDialogError("");
    try {
      const response = await fetch("/dashboard/projects/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_task", requestId: stableRequestId, taskId: null, version: null,
          title: title.trim(), dueDate: dueDate || null, assigneeId,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Task could not be saved.");
      setNotice(assigneeId === userId ? "Personal task added." : "Task assigned to Employee.");
      setRequestId(null);
      setDialogMode(null);
      await refresh();
      announceTodayFocusTaskChange(userId);
      return true;
    } catch (cause) {
      setDialogError(cause instanceof Error ? cause.message : "Task could not be saved. Retry shortly.");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function saveExistingTask(task: EmployeeProjectTask, form: HTMLFormElement) {
    if (busy) return;
    const formData = new FormData(form);
    const title = String(formData.get("title") ?? "").trim();
    const dueDate = String(formData.get("dueDate") ?? "") || null;
    const assigneeId = String(formData.get("assigneeId") ?? "");
    if (taskTitleError(title) || taskDueDateError(dueDate ?? "") || !assigneeId) {
      setError(taskTitleError(title) || taskDueDateError(dueDate ?? "") || "Choose an assignee.");
      return;
    }
    setBusy(task.task_id);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/dashboard/projects/api", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_task", requestId: crypto.randomUUID(), taskId: task.task_id, version: task.version, title, dueDate, assigneeId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Task could not be saved.");
      setNotice("Task updated.");
      setEditing(null);
      await refresh();
      announceTodayFocusTaskChange(userId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Task could not be saved. Retry shortly.");
    } finally {
      setBusy(null);
    }
  }

  async function deleteTask() {
    if (!deleteTarget || busy) return;
    const task = deleteTarget;
    setBusy(task.task_id);
    setDeleteError("");
    setError("");
    setNotice("");
    try {
      const response = await fetch("/dashboard/projects/api", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_task", taskId: task.task_id, version: task.version }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Task could not be deleted.");
      setTasks(current => current.filter(item => !(item.record_type === "employee_task" && item.task_id === task.task_id)));
      setDeleteTarget(null);
      setNotice("Task deleted.");
      announceTodayFocusTaskChange(userId);
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "Task could not be deleted. Retry shortly.");
    } finally {
      setBusy(null);
    }
  }

  async function updateStatus(task: EmployeeProjectTask, status: string) {
    if (task.status === "completed") return;
    setBusy(task.task_id);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/dashboard/projects/api", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_status", taskId: task.task_id, recordType: task.record_type, status }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Task status could not be saved.");
      setTasks((current) => current.map((item) => item.task_id === task.task_id
        ? { ...item, status: result.status, version: result.version ?? item.version, employee_reported_at: result.employee_reported_at ?? null }
        : item));
      setNotice("Progress updated.");
      announceTodayFocusTaskChange(userId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Task status could not be saved. Retry shortly.");
    } finally {
      setBusy(null);
    }
  }

  function prepareBulkPreview() {
    const titles = parseBulkTaskLines(bulkText);
    if (!titles.length) { setDialogError("Enter at least one task, one per line."); return; }
    setBulkDrafts(titles.map((title) => ({ id: crypto.randomUUID(), requestId: crypto.randomUUID(), title, dueDate: "", savedTaskId: null, saveError: "" })));
    setDialogError("");
  }

  function updateBulkDraft(id: string, change: Partial<Pick<BulkDraft, "title" | "dueDate">>) {
    setBulkDrafts((current) => current.map((draft) => {
      if (draft.id !== id || draft.savedTaskId) return draft;
      const changed = Object.entries(change).some(([key, value]) => draft[key as "title" | "dueDate"] !== value);
      return { ...draft, ...change, saveError: "", ...(changed ? { requestId: crypto.randomUUID() } : {}) };
    }));
  }

  async function saveBulkTasks() {
    if (busy) return;
    let drafts = bulkDrafts.map((draft) => draft);
    const pending = drafts.filter((draft) => !draft.savedTaskId);
    if (!pending.length) {
      setDialogMode(null);
      return;
    }
    const valid = pending.filter((draft) => !taskTitleError(draft.title) && !taskDueDateError(draft.dueDate));
    if (!valid.length) {
      setDialogError("Fix the task-specific errors before saving.");
      return;
    }
    setBusy("bulk");
    setDialogError("");
    let saved = 0;
    for (const draft of valid) {
      let taskId: string | null = null;
      let rowError = "";
      try {
        const response = await fetch("/dashboard/projects/api", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "save_task", requestId: draft.requestId, taskId: null, version: null, title: draft.title.trim(), dueDate: draft.dueDate || null, assigneeId: userId }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Task could not be saved.");
        taskId = typeof result.task_id === "string" ? result.task_id : "saved";
        saved += 1;
      } catch (cause) {
        rowError = cause instanceof Error ? cause.message : "Task could not be saved. Retry this task.";
      }
      drafts = drafts.map((item) => item.id === draft.id ? { ...item, savedTaskId: taskId, saveError: rowError } : item);
      setBulkDrafts(drafts);
      if (rowError) setDialogError("Some tasks could not be saved. Correct or retry the rows marked below.");
    }
    if (saved) { await refresh(); announceTodayFocusTaskChange(userId); }
    const complete = drafts.every((draft) => Boolean(draft.savedTaskId));
    if (complete) {
      setNotice(`${drafts.length} ${drafts.length === 1 ? "task" : "tasks"} added to My tasks.`);
      setDialogMode(null);
      setBulkDrafts([]);
      setBulkText("");
    } else if (saved) {
      setDialogError("Some tasks were added. Retry the remaining rows; saved tasks will not be duplicated.");
    }
    setBusy(null);
  }

  const activeTasks = tasks.filter((task) => task.status !== "completed");
  const archivedTasks = tasks.filter((task) => task.status === "completed");
  const { myTasks, assignedToMe, assignmentsManaged } = projectTaskScopes(activeTasks, userId);
  const visibleArchive = archivedTasks.filter((task) => {
    const query = archiveSearch.trim().toLocaleLowerCase();
    const matchesText = !query || [task.title, task.assignee_name, task.assigned_by_name].some((value) => value?.toLocaleLowerCase().includes(query));
    const matchesScope = archiveFilter === "all" || (archiveFilter === "personal" && task.assignee_user_id === userId && task.assigned_by_user_id === userId)
      || (archiveFilter === "assigned-to-me" && task.is_assignee)
      || (archiveFilter === "assigned-by-me" && task.is_assigner)
      || (archiveFilter === "department-plans" && task.record_type === "department_plan");
    return matchesText && matchesScope;
  });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  function visibleActive(rows: EmployeeProjectTask[]) {
    const filtered = rows.filter((task) => statusFilter === "all"
      || (statusFilter === "overdue" && task.status !== "completed" && Boolean(task.due_date && task.due_date < today))
      || task.status === statusFilter);
    return sortProjectTasks(filtered, sortBy as "priority" | "due-date" | "recent" | "oldest" | "alphabetical", today);
  }
  useEffect(()=>{const timer=window.setTimeout(()=>{if(assignmentsManaged.some(task=>window.location.hash===`#task-${task.task_id}`))setManagedAssignmentsOpen(true)},0);return()=>window.clearTimeout(timer)},[assignmentsManaged]);

  function renderTask(task: EmployeeProjectTask) {
    const personalManagerTask = task.assignee_user_id === userId && task.assigned_by_user_id === userId;
    const canChangeStatus = task.status !== "completed" && task.can_update;
    const canEdit = task.status !== "completed" && task.can_edit && task.record_type === "employee_task";
    const canDelete = task.record_type === "employee_task" && task.is_assigner &&
      task.assigned_by_user_id === userId && (role !== "Employee" || task.assignee_user_id === userId);
    const missingCurrentRecipient = !assignees.some((person) => person.user_id === task.assignee_user_id) && !personalManagerTask;
    return <article id={`task-${task.task_id}`} className="eba-project-task-row" data-status={task.status} data-overdue={taskIsOverdue(task.due_date,task.status)} key={`${task.record_type}:${task.task_id}`}>
      {editing === task.task_id && canEdit ? (
        <form id={`employee-project-${task.task_id}`} className="eba-project-task-row__edit" onSubmit={(event) => { event.preventDefault(); void saveExistingTask(task, event.currentTarget); }}>
          <label>Task title<input name="title" required maxLength={160} defaultValue={task.title} /></label>
          {role === "Employee" ? <input type="hidden" name="assigneeId" value={task.assignee_user_id} /> : <label>Assign to<select name="assigneeId" defaultValue={task.assignee_user_id} required>
            {personalManagerTask && <option value={userId}>{task.assignee_name} (you)</option>}
            {missingCurrentRecipient && <option value={task.assignee_user_id} disabled>{task.assignee_name} (not an eligible active recipient)</option>}
            {assignees.map((person) => <option key={person.user_id} value={person.user_id}>{person.display_name}{person.user_id === userId ? " (you)" : ""}</option>)}
          </select></label>}
          <label>Due date<input name="dueDate" type="date" defaultValue={task.due_date ?? ""} /></label>
          <button type="submit" disabled={busy === task.task_id}>Save changes</button>
          <button type="button" onClick={() => setEditing(null)}>Cancel</button>
        </form>
      ) : <>
        <div className="eba-project-task-row__main">
          <div className="eba-project-task-row__title">
            <h3>{task.title}</h3>
            <div className="eba-project-task-row__meta">
              <span className={taskIsOverdue(task.due_date,task.status) ? "eba-task-overdue" : undefined}>{taskIsOverdue(task.due_date,task.status) ? "Overdue · " : "Due · "}{taskDateLabel(task.due_date)}</span>
              {task.assigned_by_user_id !== userId && <span>{task.assigned_by_user_id && task.assigned_by_name ? `Assigned by ${task.assigned_by_name}` : "Assigner unknown"}</span>}
          {task.status === "completed" && task.hod_completed_at && <span>Plan-author-reported completion evidence {new Date(task.hod_completed_at).toLocaleDateString()}{task.hod_completed_by ? ` by ${task.hod_completed_by}` : ""}. Not independently verified.</span>}
          {task.status === "completed" && task.employee_reported_at && <span>Employee-reported completion {new Date(task.employee_reported_at).toLocaleDateString()}.</span>}
              {task.is_assigner && !task.is_assignee && <span>Assigned to {task.assignee_name}{task.record_type === "employee_task" && !task.assignee_available ? (canEdit ? " · Unavailable; edit to reassign to an eligible colleague" : " · Unavailable") : ""}</span>}
            </div>
          </div>
        </div>
        <div className="eba-project-task-row__controls">
          {canChangeStatus
            ? <label className="eba-project-task-row__progress"><span className="eba-project-task-row__sr-only">Progress</span><select aria-label={`Progress for ${task.title}`} value={task.status} disabled={busy === task.task_id} onChange={(event) => void updateStatus(task, event.target.value)}>{statuses.map((status) => <option key={status} value={status}>{taskStatusLabel(status)}</option>)}</select></label>
            : <span className="eba-project-task-row__status" data-status={task.status}>{taskStatusLabel(task.status)}</span>}
          {canEdit && <button className="eba-project-task-row__edit-button" type="button" aria-label={`Edit task: ${task.title}`} title="Edit task" disabled={busy === task.task_id} onClick={() => setEditing(task.task_id)}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m12.8 3.2 4 4M3.5 16.5l1-4L13.8 3.2a1.8 1.8 0 0 1 2.5 0l.5.5a1.8 1.8 0 0 1 0 2.5L7.5 15.5zM3.5 16.5h4"/></svg></button>}
          {canDelete && <button className="eba-project-task-row__edit-button eba-project-task-row__delete-button" type="button" aria-label={`Delete task: ${task.title}`} title="Delete task" disabled={Boolean(busy)} onClick={() => { setDeleteError(""); setDeleteTarget(task); }}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 5.5h13M7 5.5V3h6v2.5M5 5.5l.8 11.5h8.4L15 5.5M8 8.5v5.5M12 8.5v5.5"/></svg></button>}
        </div>
      </>}
    </article>;
  }

  const dialogTitle = dialogMode === "self" ? "Add task to My tasks" : dialogMode === "multiple" ? "Add multiple tasks" : "Assign task";
  const bulkComplete = bulkDrafts.length > 0 && bulkDrafts.every((draft) => Boolean(draft.savedTaskId));

  return <section className="eba-plans eba-employee-projects" aria-label="Project tasks">
    {error && <p role="alert">{error} <button type="button" onClick={() => void refresh()}>Retry</button></p>}
    {notice && <p role="status">{notice}</p>}

    {activeView === "my-tasks" && (headingActions ? createPortal(<ProjectTaskActions role={role} assignees={assignees} openDialog={openDialog} />,headingActions) : <div className="eba-project-actions-slot"><ProjectTaskActions role={role} assignees={assignees} openDialog={openDialog} /></div>)}
    {activeView === "my-tasks" && <section className="eba-project-group" aria-labelledby="my-tasks-heading">
      <header className="eba-project-group__header"><h2 id="my-tasks-heading" className="sr-only">My Tasks</h2></header>
      <div className="eba-project-active-filters"><label>Status<select aria-label="Filter tasks by status" value={statusFilter} onChange={event=>setStatusFilter(event.target.value)}><option value="all">All active tasks</option><option value="not_started">Not started</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="overdue">Overdue</option></select></label><label>Sort by<select aria-label="Sort tasks" value={sortBy} onChange={event=>setSortBy(event.target.value)}><option value="priority">Priority</option><option value="due-date">Nearest due date</option><option value="recent">Recently created</option><option value="oldest">Oldest created</option><option value="alphabetical">Alphabetical</option></select></label></div>
      {(sortBy === "recent" || sortBy === "oldest") && hasMissingProjectTaskCreationTime(myTasks) && <p className="eba-project-sort-notice" role="status">Some creation dates are unavailable. Tasks with dates are sorted chronologically; undated tasks stay in their current order at the end.</p>}
      {!myTasks.length && !error ? <p>No tasks yet.</p> : visibleActive(myTasks).map(renderTask)}
      {role !== "Employee" && <details className="eba-project-managed-tasks" open={managedAssignmentsOpen} onToggle={(event)=>setManagedAssignmentsOpen(event.currentTarget.open)}><summary>Assignments you manage ({assignmentsManaged.length})</summary>{!assignmentsManaged.length && !error ? <p>You have not assigned tasks to colleagues.</p> : visibleActive(assignmentsManaged).map(renderTask)}</details>}
    </section>}
    {activeView === "assigned-to-me" && <section className="eba-project-group" aria-labelledby="assigned-to-me-heading">
      <header className="eba-project-group__header"><h2 id="assigned-to-me-heading">Assigned to Me</h2></header>
      <div className="eba-project-active-filters"><label>Status<select aria-label="Filter tasks by status" value={statusFilter} onChange={event=>setStatusFilter(event.target.value)}><option value="all">All active tasks</option><option value="not_started">Not started</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="overdue">Overdue</option></select></label><label>Sort by<select aria-label="Sort tasks" value={sortBy} onChange={event=>setSortBy(event.target.value)}><option value="priority">Priority</option><option value="due-date">Nearest due date</option><option value="recent">Recently created</option><option value="oldest">Oldest created</option><option value="alphabetical">Alphabetical</option></select></label></div>
      {(sortBy === "recent" || sortBy === "oldest") && hasMissingProjectTaskCreationTime(assignedToMe) && <p className="eba-project-sort-notice" role="status">Some creation dates are unavailable. Tasks with dates are sorted chronologically; undated tasks stay in their current order at the end.</p>}
      {!assignedToMe.length && !error ? <p>No assigned tasks yet.</p> : visibleActive(assignedToMe).map(renderTask)}
    </section>}
    {activeView === "archive" && <section className="eba-project-group eba-project-archive" aria-labelledby="project-archive-heading">
      <header className="eba-project-group__header"><h2 id="project-archive-heading">Completed tasks</h2><span>{visibleArchive.length}</span></header>
      <div className="eba-project-archive__filters"><label className="sr-only" htmlFor="project-archive-search">Search completed tasks</label><input id="project-archive-search" type="search" value={archiveSearch} onChange={(event) => setArchiveSearch(event.target.value)} placeholder="Search archive" /><label><span className="sr-only">Filter archived tasks</span><select value={archiveFilter} onChange={(event) => setArchiveFilter(event.target.value)}><option value="all">All completed</option><option value="personal">Personal</option><option value="assigned-to-me">Assigned to me</option><option value="assigned-by-me">Assigned by me</option><option value="department-plans">Department plans</option></select></label></div>
      {!visibleArchive.length && !error ? <p>No completed tasks match this filter.</p> : visibleArchive.map(renderTask)}
    </section>}

    <dialog ref={deleteDialogRef} className="eba-project-dialog eba-project-delete-dialog" aria-labelledby="project-delete-title" aria-describedby="project-delete-description" onClose={() => { if (!busy) setDeleteTarget(null); }} onCancel={(event) => { if (busy) event.preventDefault(); }}>
      <header><div><p className="eba-plans__eyebrow">Projects</p><h2 id="project-delete-title">Delete task?</h2></div></header>
      {deleteTarget && <div className="eba-project-delete-dialog__body">
        <p id="project-delete-description">Remove <strong>{deleteTarget.title}</strong> from Projects{deleteTarget.is_assignee ? "" : " for you and the assignee"}. Previous completion evidence is retained.</p>
        {deleteError && <p role="alert">{deleteError}</p>}
        <footer><button type="button" autoFocus disabled={Boolean(busy)} onClick={() => setDeleteTarget(null)}>Cancel</button><button className="eba-project-delete-dialog__confirm" type="button" disabled={Boolean(busy)} onClick={() => void deleteTask()}>{busy ? "Deleting…" : "Delete task"}</button></footer>
      </div>}
    </dialog>

    <dialog ref={dialogRef} className="eba-project-dialog" aria-labelledby="project-dialog-title" onClose={() => setDialogMode(null)} onCancel={(event) => { if (busy) event.preventDefault(); }}>
      <header>
        <div><p className="eba-plans__eyebrow">Projects</p><h2 id="project-dialog-title">{dialogTitle}</h2></div>
        <button type="button" aria-label="Close task dialog" onClick={() => { if (!busy) setDialogMode(null); }} disabled={Boolean(busy)}>×</button>
      </header>
      {dialogError && <p role="alert">{dialogError}</p>}
      {dialogMode === "self" && <form className="eba-project-dialog__form" onSubmit={(event) => { event.preventDefault(); void createTask(selfTitle, selfDueDate, userId, selfRequestId, setSelfRequestId); }}>
        <label>Task title<input autoFocus name="title" required maxLength={160} value={selfTitle} onChange={(event) => { setSelfTitle(event.target.value); setSelfRequestId(null); }} /></label>
        <label>Due date (optional)<input name="dueDate" type="date" value={selfDueDate} onChange={(event) => { setSelfDueDate(event.target.value); setSelfRequestId(null); }} /></label>
        <footer><button type="button" onClick={() => setDialogMode(null)} disabled={Boolean(busy)}>Cancel</button><button type="submit" disabled={Boolean(busy)}>{busy === "create" ? "Saving…" : "Add task"}</button></footer>
      </form>}
      {dialogMode === "employee" && <form className="eba-project-dialog__form" onSubmit={(event) => { event.preventDefault(); void createTask(employeeTitle, employeeDueDate, employeeAssigneeId, employeeRequestId, setEmployeeRequestId); }}>
        <label>Task title<input autoFocus name="title" required maxLength={160} value={employeeTitle} onChange={(event) => { setEmployeeTitle(event.target.value); setEmployeeRequestId(null); }} /></label>
        <label>Assign to<select name="assigneeId" value={employeeAssigneeId} required onChange={(event) => { setEmployeeAssigneeId(event.target.value); setEmployeeRequestId(null); }}>
          {!assignees.length && <option value="" disabled>Employees are unavailable</option>}
          {assignees.map((person) => <option key={person.user_id} value={person.user_id}>{person.display_name}{person.user_id === userId ? " (you)" : ""}</option>)}
        </select></label>
        <label>Due date (optional)<input name="dueDate" type="date" value={employeeDueDate} onChange={(event) => { setEmployeeDueDate(event.target.value); setEmployeeRequestId(null); }} /></label>
        <footer><button type="button" onClick={() => setDialogMode(null)} disabled={Boolean(busy)}>Cancel</button><button type="submit" disabled={Boolean(busy) || !assignees.length}>{busy === "create" ? "Saving…" : "Assign task"}</button></footer>
      </form>}
      {dialogMode === "multiple" && <div className="eba-project-dialog__form">
        {!bulkDrafts.length ? <>
          <label htmlFor="bulk-task-lines">Tasks, one per line<textarea autoFocus id="bulk-task-lines" rows={7} value={bulkText} onChange={(event) => setBulkText(event.target.value)} placeholder={"Prepare the monthly report\nReview the launch checklist\n1. Update the project timeline"} /></label>
          <p>Blank lines and simple bullets or numbering are ignored.</p>
          <footer><button type="button" onClick={() => setDialogMode(null)}>Cancel</button><button type="button" onClick={prepareBulkPreview}>Preview tasks</button></footer>
        </> : <>
          <p>Review each task before saving. Due dates are optional and remain blank unless you choose one.</p>
          <div className="eba-project-bulk-preview">
            {bulkDrafts.map((draft, index) => {
              const rowError = taskTitleError(draft.title) || taskDueDateError(draft.dueDate) || draft.saveError;
              return <fieldset key={draft.id} disabled={Boolean(draft.savedTaskId) || busy === "bulk"}>
                <legend>Task {index + 1}</legend>
                <label>Task title<input value={draft.title} aria-invalid={Boolean(rowError) || undefined} aria-describedby={rowError ? `bulk-task-error-${draft.id}` : undefined} onChange={(event) => updateBulkDraft(draft.id, { title: event.target.value })} /></label>
                <label>Due date (optional)<input type="date" value={draft.dueDate} aria-invalid={Boolean(rowError) || undefined} aria-describedby={rowError ? `bulk-task-error-${draft.id}` : undefined} onChange={(event) => updateBulkDraft(draft.id, { dueDate: event.target.value })} /></label>
                {rowError && <p id={`bulk-task-error-${draft.id}`} className="eba-project-bulk-preview__error" role="alert">{rowError}</p>}
                {draft.savedTaskId && <p role="status">Added to My tasks.</p>}
              </fieldset>;
            })}
          </div>
          <footer>
            {!bulkDrafts.some((draft) => draft.savedTaskId) && <button type="button" onClick={() => { setBulkDrafts([]); setDialogError(""); }}>Edit task list</button>}
            <button type="button" onClick={() => setDialogMode(null)} disabled={Boolean(busy)}>Close</button>
            {!bulkComplete && <button type="button" onClick={() => void saveBulkTasks()} disabled={Boolean(busy)}>{busy === "bulk" ? "Saving tasks…" : "Save tasks"}</button>}
          </footer>
        </>}
      </div>}
    </dialog>
  </section>;
}
