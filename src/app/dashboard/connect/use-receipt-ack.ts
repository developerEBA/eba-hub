"use client";
import { useCallback, useEffect, useRef } from "react";
import { acknowledgeReceipts, type ReceiptKind } from "./message-receipts";

const kinds: ReceiptKind[] = ["delivered", "read", "listened"];
export function useReceiptAck(userId: string) {
  const sent = useRef(new Map(kinds.map(kind => [kind, new Set<number>()])));
  const queue = useRef(new Map(kinds.map(kind => [kind, new Set<number>()])));
  const running = useRef(false);
  const flush = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (const kind of kinds) {
        const waiting = queue.current.get(kind)!;
        const ids = [...waiting];
        if (!ids.length) continue;
        if (await acknowledgeReceipts(kind, ids, userId)) {
          const done = sent.current.get(kind)!;
          ids.forEach(id => { done.add(id); waiting.delete(id); });
        }
      }
    } catch { /* retain and retry; no optimistic receipt claim */ }
    finally { running.current = false; }
  }, [userId]);
  useEffect(() => {
    const timer = window.setInterval(() => void flush(), 2500);
    return () => window.clearInterval(timer);
  }, [flush]);
  return useCallback((kind: ReceiptKind, ids: number[]) => {
    const done = sent.current.get(kind)!;
    const waiting = queue.current.get(kind)!;
    ids.forEach(id => { if (!done.has(id)) waiting.add(id); });
    void flush();
  }, [flush]);
}
