import "server-only";
import { calendarAdmin } from "../../app/dashboard/calendar/server";

export type TaskReminderCounts = { available: boolean; delivered: number; cancelled: number; checked: number };

export async function runTaskDeadlineReminders(): Promise<TaskReminderCounts> {
  const empty: TaskReminderCounts = { available: false, delivered: 0, cancelled: 0, checked: 0 };
  try {
    const client = calendarAdmin();
    if (!client) return empty;
    const result = await client.rpc("deliver_task_deadline_reminders", { p_limit: 25 }).abortSignal(AbortSignal.timeout(8_000));
    const data = result.data;
    if (result.error || !data || ![data.delivered, data.cancelled, data.checked].every((value) => Number.isSafeInteger(value) && value >= 0)) return empty;
    return { available: true, delivered: data.delivered, cancelled: data.cancelled, checked: data.checked };
  } catch { return empty; }
}
