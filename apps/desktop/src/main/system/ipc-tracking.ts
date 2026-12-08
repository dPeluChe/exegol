import { ipcMain } from "electron";
import { trackTask } from "../lib/main-stalls";

// T237: every IPC handler runs as a task named by its channel (fixed names), so a block of main
// during one shows in `[Stall]`. tRPC names its own procedure. Installed before any handler.

type Listener = (...args: unknown[]) => unknown;

export function trackIpcHandlers(): void {
  const handle = ipcMain.handle.bind(ipcMain);
  const on = ipcMain.on.bind(ipcMain);
  const wrap = (channel: string, listener: Listener): Listener =>
    channel === "trpc"
      ? listener
      : (...args) => trackTask(`ipc ${channel}`, () => listener(...args));
  ipcMain.handle = (channel, listener) => handle(channel, wrap(channel, listener as Listener));
  ipcMain.on = (channel, listener) => on(channel, wrap(channel, listener as Listener));
}
