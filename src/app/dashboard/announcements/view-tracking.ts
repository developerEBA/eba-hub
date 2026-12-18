"use client";

import { useEffect } from "react";

export function useAnnouncementViewTracking(root: { current: HTMLElement | null }, refreshKey: unknown) {
  useEffect(() => {
    const container = root.current;
    if (!container) return;
    const sent = new WeakSet<HTMLElement>();
    const send = (element: HTMLElement) => {
      if (sent.has(element)) return;
      sent.add(element);
      void fetch("/dashboard/announcements/api/view", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: element.dataset.announcementId, revision: Number(element.dataset.announcementRevision) }),
        credentials: "same-origin",
        cache: "no-store",
      }).catch(() => undefined);
    };
    const elements = [...container.querySelectorAll<HTMLElement>("[data-announcement-view]")];
    if (!("IntersectionObserver" in window)) {
      elements.forEach(send);
      return;
    }
    const observer = new IntersectionObserver((records) => {
      for (const record of records) if (record.isIntersecting && record.target instanceof HTMLElement) {
        send(record.target);
        observer.unobserve(record.target);
      }
    }, { threshold: 0.2 });
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [root, refreshKey]);
}
