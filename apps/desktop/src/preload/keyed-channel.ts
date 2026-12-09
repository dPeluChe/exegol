import { safe } from "./safe-ipc";

type Callback = (...args: unknown[]) => void;
type Listener = (event: unknown, ...args: unknown[]) => void;
interface Hooks {
  on: (listener: Listener) => void;
  off: (listener: Listener) => void;
}

const ipcHooks = (channel: string): Hooks => ({
  on: (l) => safe.on(channel, l as never),
  off: (l) => safe.off(channel, l as never),
});

/** One IPC listener per channel, routed by its first argument (a session id): a listener per
 *  terminal view meant every chunk ran every view's filter */
export function keyedChannel(channel: string, hooks: Hooks = ipcHooks(channel)) {
  // Arrays replaced on (un)subscribe, so a chunk loops over them as they are, no copy
  const byKey = new Map<string, readonly { cb: Callback }[]>();
  const route: Listener = (_event, key, ...args) => {
    // One view's throw must not starve the others, as separate listeners never did
    for (const sub of byKey.get(key as string) ?? []) {
      try {
        sub.cb(...args);
      } catch (err) {
        console.error(err);
      }
    }
  };
  return (key: string, cb: Callback): (() => void) => {
    if (byKey.size === 0) hooks.on(route);
    // Its own token: the same callback subscribed twice is two subscriptions
    const sub = { cb };
    byKey.set(key, [...(byKey.get(key) ?? []), sub]);
    return () => {
      const subs = byKey.get(key);
      if (!subs?.includes(sub)) return;
      const rest = subs.filter((s) => s !== sub);
      if (rest.length > 0) {
        byKey.set(key, rest);
        return;
      }
      byKey.delete(key);
      if (byKey.size === 0) hooks.off(route);
    };
  };
}
