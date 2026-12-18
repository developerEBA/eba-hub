const labels: Record<string, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  blocked: "Needs attention",
  completed: "Completed",
};

export function taskStatusLabel(status: string) {
  return labels[status] ?? status;
}
