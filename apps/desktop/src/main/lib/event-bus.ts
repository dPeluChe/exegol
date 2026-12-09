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
}

/**
 * Electron transport: sends events to all BrowserWindow webContents.
 * Lazy-imports electron to avoid issues in non-Electron environments.
 */
class ElectronTransport implements EventBusTransport {
  broadcast(channel: string, ...args: unknown[]): void {
    try {
      // Dynamic import to avoid hard dependency on electron
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const electron = require("electron") as typeof import("electron");
      const { BrowserWindow } = electron;
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send(channel, ...args);
      }
    } catch {
      // Not in Electron environment — silently ignore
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

/** Only these windows (webContents ids): output of a session nobody else shows */
export function sendToWindows(ids: Iterable<number>, channel: string, ...args: unknown[]): void {
  noteBroadcast(channel, args);
  try {
    const { webContents } = require("electron") as typeof import("electron");
    for (const id of ids) {
      const wc = webContents.fromId(id);
      if (wc && !wc.isDestroyed()) wc.send(channel, ...args);
    }
  } catch {
    // Not in Electron environment
  }
}
