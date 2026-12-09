type Listener = (event: unknown, ...args: unknown[]) => void;

/** One IPC listener per channel, routed by its first argument (a session id): a listener per
 *  terminal view meant every chunk ran every view's filter */
export function keyedChannel(on: (listener: Listener) => void, off: (listener: Listener) => void) {
  const byKey = new Map<string, Set<(...args: unknown[]) => void>>();
  const route: Listener = (_event, key, ...args) => {
    const callbacks = byKey.get(key as string);
    if (!callbacks) return;
    // One view's throw must not starve the others, as separate listeners never did
    for (const cb of [...callbacks]) {
      try {
        cb(...args);
      } catch (err) {
        console.error(err);
      }
    }
  };
  return (key: string, cb: (...args: unknown[]) => void): (() => void) => {
    if (byKey.size === 0) on(route);
    let set = byKey.get(key);
    if (!set) {
      set = new Set();
      byKey.set(key, set);
    }
    set.add(cb);
    return () => {
      const current = byKey.get(key);
      if (!current?.delete(cb) || current.size > 0) return;
      byKey.delete(key);
      if (byKey.size === 0) off(route);
    };
  };
}
