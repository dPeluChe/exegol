import { noteBroadcast } from "../system/perf-log";

/**
 * T94: Abstraction layer for broadcasting events to connected clients.
 *
 * In Electron mode, events are sent to BrowserWindow webContents.
 * In daemon mode, events would be sent via WebSocket to connected clients.
 *
 * This replaces direct `BrowserWindow.getAllWindows().forEach(w => w.webContents.send())`
 * calls scattered across the codebase, centralizing the broadcast mechanism.
 */

interface EventBusTransport {
  /** Send an event to all connected clients */
  broadcast(channel: string, ...args: unknown[]): void;
  /** Send an event to these clients only (webContents ids) */
  sendTo(ids: Iterable<number>, channel: string, ...args: unknown[]): void;
}

/**
 * Electron transport: sends events to BrowserWindow webContents.
 * Loads electron on first use to avoid issues in non-Electron environments.
 */
class ElectronTransport implements EventBusTransport {
  private electron: typeof import("electron") | null | undefined;

  private load(): typeof import("electron") | null {
    if (this.electron === undefined) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        this.electron = require("electron") as typeof import("electron");
      } catch {
        this.electron = null;
      }
    }
    return this.electron;
  }

  broadcast(channel: string, ...args: unknown[]): void {
    try {
      for (const win of this.load()?.BrowserWindow.getAllWindows() ?? []) {
        win.webContents.send(channel, ...args);
      }
    } catch {
      // A window torn down mid-loop: the rest are reached on the next event
    }
  }

  sendTo(ids: Iterable<number>, channel: string, ...args: unknown[]): void {
    const electron = this.load();
    if (!electron) return;
    for (const id of ids) {
      // One window failing must not skip the others, nor the caller's own work on the chunk
      try {
        const wc = electron.webContents.fromId(id);
        if (wc && !wc.isDestroyed()) wc.send(channel, ...args);
      } catch {}
    }
  }
}

// ─── Singleton ──────────────────────────────────────────────────────────────

let transport: EventBusTransport | null = null;

/**
 * Get the global event bus transport (ElectronTransport).
 */
function getEventBus(): EventBusTransport {
  if (!transport) {
    transport = new ElectronTransport();
  }
  return transport;
}

/**
 * Convenience: broadcast an event on the global bus.
 */
export function broadcast(channel: string, ...args: unknown[]): void {
  noteBroadcast(channel, args);
  getEventBus().broadcast(channel, ...args);
}

/** Only these windows (webContents ids): output of a session the others do not show */
export function sendToWindows(ids: Iterable<number>, channel: string, ...args: unknown[]): void {
  noteBroadcast(channel, args);
  getEventBus().sendTo(ids, channel, ...args);
}
