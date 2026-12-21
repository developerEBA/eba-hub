const accountStorageKey = "eba-hub-notification-badge-account";
let latestBadgeOperation = 0;
let badgeQueue: Promise<void> = Promise.resolve();
type BadgeNavigator = Navigator & {
  clearAppBadge?: () => Promise<void>;
  setAppBadge?: (count: number) => Promise<void>;
};
type BadgeRegistration = ServiceWorkerRegistration & {
  clearAppBadge?: () => Promise<void>;
  setAppBadge?: (count: number) => Promise<void>;
};

async function clearBadge() {
  try {
    const browser = navigator as BadgeNavigator;
    if (browser.clearAppBadge) await browser.clearAppBadge();
    else {
      const registration = await browser.serviceWorker?.getRegistration("/");
      await (registration as BadgeRegistration | undefined)?.clearAppBadge?.();
    }
  } catch {
    try {
      const registration = await navigator.serviceWorker?.getRegistration("/");
      await (registration as BadgeRegistration | undefined)?.clearAppBadge?.();
    } catch { /* Badging is optional and can be denied by the platform. */ }
  }
}

async function setBadge(count: number) {
  try {
    const browser = navigator as BadgeNavigator;
    if (browser.setAppBadge) await browser.setAppBadge(count);
    else {
      const registration = await browser.serviceWorker?.getRegistration("/");
      await (registration as BadgeRegistration | undefined)?.setAppBadge?.(count);
    }
  } catch {
    try {
      const registration = await navigator.serviceWorker?.getRegistration("/");
      await (registration as BadgeRegistration | undefined)?.setAppBadge?.(count);
    } catch { /* Badging is optional and can be denied by the platform. */ }
  }
}

function enqueueBadgeOperation(operation: (sequence: number) => Promise<void>) {
  const sequence = ++latestBadgeOperation;
  const next = badgeQueue.catch(() => undefined).then(async () => {
    if (sequence === latestBadgeOperation) await operation(sequence);
  });
  badgeQueue = next.catch(() => undefined);
  return next;
}

export function clearNotificationBadge() {
  if (typeof navigator === "undefined") return Promise.resolve();
  return enqueueBadgeOperation(async (sequence) => {
    await clearBadge();
    if (sequence !== latestBadgeOperation) return;
    try { localStorage.removeItem(accountStorageKey); } catch { /* Badge state is still cleared. */ }
  });
}

export function prepareNotificationBadgeAccount(userId: string) {
  if (typeof navigator === "undefined" || !userId) return Promise.resolve();
  return enqueueBadgeOperation(async (sequence) => {
    let previous = "";
    try { previous = localStorage.getItem(accountStorageKey) ?? ""; } catch { /* Continue with platform clear. */ }
    if (previous && previous !== userId) await clearBadge();
    if (sequence !== latestBadgeOperation) return;
    try { localStorage.setItem(accountStorageKey, userId); } catch { /* The next server count still applies. */ }
  });
}

export function syncNotificationBadge(userId: string, unreadCount: number) {
  if (typeof navigator === "undefined" || !Number.isSafeInteger(unreadCount) || unreadCount < 0) return Promise.resolve();
  return enqueueBadgeOperation(async (sequence) => {
    try {
      const priorUser = localStorage.getItem(accountStorageKey);
      if (priorUser && priorUser !== userId) await clearBadge();
      if (sequence !== latestBadgeOperation) return;
      localStorage.setItem(accountStorageKey, userId);
    } catch { /* Continue to apply this session's authoritative count. */ }
    if (sequence !== latestBadgeOperation) return;
    if (unreadCount === 0) await clearBadge();
    else await setBadge(unreadCount);
  });
}
