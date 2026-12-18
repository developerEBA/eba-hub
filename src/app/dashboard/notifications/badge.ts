const accountStorageKey = "eba-hub-notification-badge-account";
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
  } catch { /* Badging is optional and can be denied by the platform. */ }
}

async function setBadge(count: number) {
  try {
    const browser = navigator as BadgeNavigator;
    if (browser.setAppBadge) await browser.setAppBadge(count);
    else {
      const registration = await browser.serviceWorker?.getRegistration("/");
      await (registration as BadgeRegistration | undefined)?.setAppBadge?.(count);
    }
  } catch { /* Badging is optional and can be denied by the platform. */ }
}

export async function syncNotificationBadge(userId: string, unreadCount: number) {
  if (typeof navigator === "undefined" || !Number.isSafeInteger(unreadCount) || unreadCount < 0) return;
  try {
    const priorUser = localStorage.getItem(accountStorageKey);
    if (priorUser && priorUser !== userId) await clearBadge();
    localStorage.setItem(accountStorageKey, userId);
  } catch { /* Continue to apply this session's authoritative count. */ }
  if (unreadCount === 0) await clearBadge();
  else await setBadge(unreadCount);
}
