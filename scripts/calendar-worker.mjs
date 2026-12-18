import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";

export const workerUrl = "http://localhost:3000/api/calendar/sync";
export const intervalMs = 60_000;
export const pushIntervalMs = 5_000;
export const requestTimeoutMs = 150_000;
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export class WorkerConfigurationError extends Error {}
export function parseWorkerOptions(args) {
  if (args.some((arg) => arg !== "--tasks-only" && arg !== "--push-only") || args.length > 1)
    throw new WorkerConfigurationError(
      "The only supported options are --tasks-only and --push-only. This worker only targets localhost:3000.",
    );
  return { tasksOnly: args.includes("--tasks-only"), pushOnly: args.includes("--push-only") };
}
export function parseWorkerMode(args) {
  return parseWorkerOptions(args).tasksOnly;
}
function requireDevelopment() {
  if (process.env.NODE_ENV && process.env.NODE_ENV !== "development") {
    throw new WorkerConfigurationError(
      "This worker is for local development only. Use a deployed scheduler in production.",
    );
  }
  if (process.env.VERCEL === "1") {
    throw new WorkerConfigurationError(
      "This worker must run locally, not in a deployed environment.",
    );
  }
}
function validateSecret(secret) {
  if (!secret)
    throw new WorkerConfigurationError(
      "CALENDAR_SYNC_SECRET is missing. Configure it in .env.local and restart the worker.",
    );
  if (
    secret.length < 32 ||
    secret !== secret.trim() ||
    /[\r\n]/.test(secret) ||
    secret === "YOUR_RANDOM_SERVER_ONLY_WORKER_SECRET"
  ) {
    throw new WorkerConfigurationError(
      "CALENDAR_SYNC_SECRET must be at least 32 characters, without surrounding whitespace or line breaks, and must not be the example placeholder.",
    );
  }
}
export function loadLocalConfiguration(directory = projectRoot) {
  requireDevelopment();
  if (!existsSync(path.join(directory, ".env.local"))) {
    throw new WorkerConfigurationError(
      ".env.local is missing. Configure CALENDAR_SYNC_SECRET there before starting this worker.",
    );
  }
  let failed = false;

  try {
    nextEnv.loadEnvConfig(directory, true, {
      info() {},
      error() {
        failed = true;
      },
    });
  } catch {
    failed = true;
  }
  if (failed)
    throw new WorkerConfigurationError(
      "Could not load the local environment. Check .env.local without sharing its contents.",
    );
  requireDevelopment();
  const secret = process.env.CALENDAR_SYNC_SECRET;
  validateSecret(secret);
  return { secret };
}

function pause(signal, timers, delayMs = intervalMs) {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      timers.clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = timers.setTimeout(done, delayMs);
    signal.addEventListener("abort", done, { once: true });
    if (signal.aborted) done();
  });
}
function counts(data, { tasksOnly = false, pushOnly = false } = {}) {
  const tasks = data?.task_deadline_reminders;
  const taskReminders =
    tasks && [tasks.delivered, tasks.cancelled, tasks.checked].every((n) => Number.isSafeInteger(n) && n >= 0)
      ? ` task_deadline_reminders=${tasks.available === true ? "available" : "unavailable"} delivered=${tasks.delivered} cancelled=${tasks.cancelled} checked=${tasks.checked}`
      : "";
  if (tasksOnly || data?.mode === "task-reminders-only")
    return taskReminders.trim() || "task_deadline_reminders=unavailable";
  const push=data?.web_push;
  if(pushOnly || data?.mode === "work-push-only")
    return push && [push.checked,push.delivered,push.expired,push.retried,push.dead].every((n)=>Number.isSafeInteger(n)&&n>=0)
      ? `web_push checked=${push.checked} delivered=${push.delivered} expired=${push.expired} retried=${push.retried} dead=${push.dead}`
      : "web_push=unavailable";
  const ending = data?.call_ending;
  const calls =
    ending &&
    [ending.processed, ending.ended].every((n) => Number.isSafeInteger(n) && n >= 0) &&
    ending.ended <= ending.processed
      ? ` call_ending=${ending.available === true ? "available" : "unavailable"} ended=${ending.ended}`
      : "";
  const imported = data?.google_import;
  const incoming =
    imported && Number.isSafeInteger(imported.imported) && imported.imported >= 0
      ? ` google_import=${imported.available === true ? "available" : "unavailable"} imported=${imported.imported}`
      : "";
  const r = data?.reminders;
  const extra =
    r && [r.delivered, r.skipped, r.checked].every((n) => Number.isSafeInteger(n) && n >= 0)
      ? ` reminders=${r.available === true ? "available" : "unavailable"} delivered=${r.delivered} skipped=${r.skipped} checked=${r.checked}`
      : "";
  const { processed, recorded } = data ?? {};
  return Number.isSafeInteger(processed) &&
    processed >= 0 &&
    Number.isSafeInteger(recorded) &&
    recorded >= 0 &&
    recorded <= processed
    ? `processed=${processed} recorded=${recorded}${extra}${incoming}${calls}${taskReminders}`
    : `processing counts unavailable${taskReminders}`;
}

export async function runLocalCalendarWorker({
  secret,
  signal,
  tasksOnly = false,
  pushOnly = false,
  fetchImpl = globalThis.fetch,
  log = console.log,
  timers = { setTimeout, clearTimeout },
}) {
  requireDevelopment();
  validateSecret(secret);
  log(pushOnly
    ? "[calendar-worker] Work-push-only worker started. Logs contain aggregate delivery counts only."
    : tasksOnly
    ? "[calendar-worker] Task-reminders-only worker started. Logs contain aggregate task reminder counts only."
    : "[calendar-worker] Local worker started. Queued jobs may create real Google events, invitations, private reminders and end eligible active calls.");
  try {
    while (!signal.aborted) {
      const controller = new AbortController();
      let timedOut = false;
      const stopRequest = () => controller.abort();
      signal.addEventListener("abort", stopRequest, { once: true });
      const timeout = timers.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, requestTimeoutMs);
      try {
        if (signal.aborted) break;
        const response = await fetchImpl(workerUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${secret}`,
            Accept: "application/json",
            ...((tasksOnly || pushOnly) ? { "X-EBA-Worker-Mode": tasksOnly ? "task-reminders-only" : "work-push-only" } : {}),
          },
          redirect: "error",
          cache: "no-store",
          signal: controller.signal,
        });
        if (signal.aborted) break;
        if (!response.ok) {
          let data;
          try { data = await response.json(); } catch { await response.body?.cancel().catch(() => undefined); }
          const hint = [401, 403].includes(response.status)
            ? " Check that the local server and worker use the same secret."
            : "";
          log(`[calendar-worker] HTTP ${response.status}; ${counts(data, { tasksOnly,pushOnly })}; retrying after ${pushOnly?"5":"60"}s.${hint}`);
        } else {
          const data = await response.json();
          if (!signal.aborted) log(`[calendar-worker] HTTP ${response.status}; ${counts(data, { tasksOnly,pushOnly })}.`);
        }
      } catch {
        if (!signal.aborted)
          log(
            timedOut
              ? `[calendar-worker] Request timed out after 150s; retrying after ${pushOnly ? "5" : "60"}s.`
              : `[calendar-worker] Request or response failed; check the local server. Retrying after ${pushOnly ? "5" : "60"}s.`,
          );
      } finally {
        timers.clearTimeout(timeout);
        signal.removeEventListener("abort", stopRequest);
      }

      if (!signal.aborted) await pause(signal, timers, pushOnly?pushIntervalMs:intervalMs);
    }
  } finally {
    log("[calendar-worker] Stopped.");
  }
}

export async function main() {
  const stop = new AbortController();
  const shutdown = () => stop.abort();
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  try {
    const {tasksOnly,pushOnly}=parseWorkerOptions(process.argv.slice(2));
    const { secret } = loadLocalConfiguration();
    await runLocalCalendarWorker({ secret, signal: stop.signal, tasksOnly, pushOnly });
  } catch (error) {
    console.error(
      "[calendar-worker] " +
        (error instanceof WorkerConfigurationError
          ? error.message
          : "Worker could not start. Check local configuration."),
    );
    process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", shutdown);
    process.removeListener("SIGTERM", shutdown);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
