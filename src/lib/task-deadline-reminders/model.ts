import { lagosToday } from "../../app/dashboard/today-focus-model";

const DAY_MS = 24 * 60 * 60 * 1000;
const WAT_OFFSET_MS = 60 * 60 * 1000;

export function deadlineReminderAt(dueDate: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new Error("A valid date-only deadline is required.");
  const [year, month, day] = dueDate.split("-").map(Number);
  const dueMidnight = Date.UTC(year, month - 1, day);
  if (new Date(dueMidnight).toISOString().slice(0, 10) !== dueDate) throw new Error("A valid date-only deadline is required.");
  // 09:00 WAT on the previous Lagos calendar day; Lagos is UTC+1 year-round.
  return new Date(dueMidnight - DAY_MS + 9 * 60 * 60 * 1000 - WAT_OFFSET_MS);
}

export function scheduleTaskDeadlineReminder(dueDate: string, now: Date): Date | null {
  if (dueDate < lagosToday(now)) return null;
  const target = deadlineReminderAt(dueDate);
  return target > now ? target : new Date(now);
}

export function taskReminderIsCurrent(input: {
  status: string;
  assigneeId: string;
  recipientId: string;
  dueDate: string | null;
  expectedDueDate: string;
  revision: number;
  expectedRevision: number;
  planSubmitted?: boolean;
}, now: Date): boolean {
  return input.status !== "completed" && input.assigneeId === input.recipientId
    && input.dueDate === input.expectedDueDate && input.revision === input.expectedRevision
    && input.planSubmitted !== false && Boolean(input.dueDate && input.dueDate >= lagosToday(now));
}
