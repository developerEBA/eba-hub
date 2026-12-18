export type ActiveChatSetter = (active: boolean) => Promise<unknown>;

/** Serialize presence mutations while retaining visibility/focus transitions. */
export function createActiveChatPresence(setActive: ActiveChatSetter) {
  let desired = false;
  let inFlight: boolean | null = null;
  let disposed = false;
  let queue: boolean[] = [];
  let runner: Promise<void> | null = null;

  const drain = async () => {
    while (queue.length) {
      const next = queue.shift()!;
      inFlight = next;
      try {
        await setActive(next);
      } catch {
        // A failed heartbeat must not discard newer queued state transitions.
      } finally {
        inFlight = null;
      }
    }
    runner = null;
    // A caller may enqueue between the final loop check and runner release.
    if (queue.length) start();
  };

  const start = () => {
    if (!runner) runner = drain();
  };

  const update = (active: boolean, force = false) => {
    if (disposed) return;
    if (active === desired && !force) return;
    desired = active;
    if (queue.at(-1) !== active && !(queue.length === 0 && inFlight === active)) queue.push(active);
    start();
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    desired = false;
    // Drop stale queued activations. The final mutation must be inactive.
    queue = [false];
    start();
  };

  return {
    update,
    dispose,
    whenIdle: () => runner ?? Promise.resolve(),
  };
}
