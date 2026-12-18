const refreshEvent = "eba-today-focus-task-change";
const refreshKey = (userId: string) => `eba-today-focus-refresh:v1:${userId}`;

export function announceTodayFocusTaskChange(userId: string) {
  if (typeof window === "undefined") return;
  const key = refreshKey(userId);
  const version = `${Date.now()}:${crypto.randomUUID()}`;
  try { window.localStorage.setItem(key, version); } catch { /* Same-tab event still refreshes the mounted Overview. */ }
  window.dispatchEvent(new CustomEvent(refreshEvent, { detail: { userId, key, version } }));
}

export function subscribeTodayFocusTaskChanges(userId: string, onChange: () => void) {
  const key = refreshKey(userId);
  const onTaskChange = (event: Event) => {
    const detail = (event as CustomEvent<{ userId?: string; key?: string; version?: string }>).detail;
    if (detail?.userId !== userId) return;
    try { if (detail.version) window.sessionStorage.setItem(key, detail.version); } catch { /* Refresh remains useful without session storage. */ }
    onChange();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== key || !event.newValue) return;
    try { window.sessionStorage.setItem(key, event.newValue); } catch { /* Refresh remains useful without session storage. */ }
    onChange();
  };
  window.addEventListener(refreshEvent, onTaskChange);
  window.addEventListener("storage", onStorage);

  try {
    const latest = window.localStorage.getItem(key);
    const seen = window.sessionStorage.getItem(key);
    if (latest && latest !== seen) {
      window.sessionStorage.setItem(key, latest);
      onChange();
    }
  } catch { /* Storage is optional; same-tab events still work. */ }

  return () => {
    window.removeEventListener(refreshEvent, onTaskChange);
    window.removeEventListener("storage", onStorage);
  };
}
