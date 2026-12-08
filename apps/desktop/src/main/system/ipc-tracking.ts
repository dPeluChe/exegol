import { ipcMain } from "electron";
import { trackTask } from "../lib/main-stalls";

// T237: every IPC handler runs as a task named by its channel (fixed names), so a block of main
// during one shows in `[Stall]`. tRPC names its own procedure. Installed before any handler;
// `off` finds the wrapper of a listener and the listener still runs with ipcMain as `this`.

type Listener = (...args: unknown[]) => unknown;

export function trackIpcHandlers(): void {
  const handle = ipcMain.handle.bind(ipcMain);
  const on = ipcMain.on.bind(ipcMain);
  const off = ipcMain.removeListener.bind(ipcMain);
  const wrappers = new Map<string, WeakMap<Listener, Listener>>();
  const wrap = (channel: string, listener: Listener): Listener =>
    channel === "trpc"
      ? listener
      : (...args) => trackTask(`ipc ${channel}`, () => listener.apply(ipcMain, args));

  ipcMain.handle = (channel, listener) => handle(channel, wrap(channel, listener as Listener));
  ipcMain.on = (channel, listener) => {
    const byListener = wrappers.get(channel) ?? new WeakMap<Listener, Listener>();
    wrappers.set(channel, byListener);
    // The same listener twice gets the same wrapper, so two offs remove both, as Node does
    const w = byListener.get(listener as Listener) ?? wrap(channel, listener as Listener);
    byListener.set(listener as Listener, w);
    return on(channel, w);
  };
  const remove = (channel: string, listener: Listener) =>
    off(channel, wrappers.get(channel)?.get(listener) ?? listener);
  ipcMain.removeListener = remove as typeof ipcMain.removeListener;
  ipcMain.off = remove as typeof ipcMain.off;
}
