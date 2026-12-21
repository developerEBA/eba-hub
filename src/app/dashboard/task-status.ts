const labels: Record<string, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  blocked: "Needs attention",
  completed: "Completed",
};

export function taskStatusLabel(status: string) {
  return labels[status] ?? status;
}

export function taskDateLabel(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "No due date";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${value}T12:00:00Z`));
}

export function taskIsOverdue(value: string | null | undefined, status: string, now = new Date()) {
  if (!value || status === "completed") return false;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return value < today;
}
