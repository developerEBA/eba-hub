export function parseBulkTaskLines(value: string) {
  return value.split(/\r?\n/).map((line) => line.trim())
    .map((line) => line.replace(/^(?:(?:[-*•‣▪])\s*|\d+[.)]\s+)/, "").trim())
    .filter(Boolean);
}

export function taskTitleError(value: string) {
  const title = value.trim();
  if (!title) return "Enter a task title.";
  if (title.length > 160) return "Keep task titles to 160 characters or fewer.";
  return "";
}

export function taskDueDateError(value: string) {
  if (!value) return "";
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return "Enter a valid due date.";
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value
    ? "Enter a valid due date."
    : "";
}
