import { randomUUID } from "node:crypto";
import { type GenUiOutcome, type GenUiView, genUiEnded } from "@exegol/shared";

/** One UI per session; with `wait` the agent polls ui_wait until it ends or this passes */
export const GEN_UI_WAIT_MS = 10 * 60_000;
/** Under the shim's 30 s call ceiling, like browser_wait_for_user */
export const GEN_UI_POLL_MS = 25_000;
const KEEP_ENDED = 20;

export interface GenUiEffects {
  /** Open or refresh the session's window on this view */
  show(view: GenUiView): void;
  close(agentId: string): void;
  /** A wait:true UI makes the session need the person until it ends */
  needsYou(view: GenUiView, open: boolean): void;
  /** A wait:false UI's end reaches the agent as a message */
  deliver(view: GenUiView, outcome: GenUiOutcome): void;
}

interface Entry {
  view: GenUiView;
  wait: boolean;
  deadline: number;
  timer: ReturnType<typeof setTimeout> | null;
  wake: Set<(o: GenUiOutcome) => void>;
}

export class GenUiRegistry {
  private live = new Map<string, Entry>();
  /** By UI id: what a later ui_wait returns once the UI ended between two polls */
  private ended = new Map<string, { agentId: string; outcome: GenUiOutcome }>();

  constructor(
    private fx: GenUiEffects,
    private now: () => number = Date.now,
  ) {}

  current(agentId: string): GenUiView | null {
    return this.live.get(agentId)?.view ?? null;
  }

  show(req: Omit<GenUiView, "id">, wait: boolean): GenUiView {
    const before = this.live.get(req.agentId);
    if (before) this.end(before, genUiEnded("replaced", before.view.title), { close: false });
    const view = { ...req, id: `ui_${randomUUID().slice(0, 8)}` } as GenUiView;
    const entry: Entry = {
      view,
      wait,
      deadline: this.now() + GEN_UI_WAIT_MS,
      timer: null,
      wake: new Set(),
    };
    if (wait) {
      entry.timer = setTimeout(
        () => this.end(entry, genUiEnded("timed_out", view.title)),
        GEN_UI_WAIT_MS,
      );
      entry.timer.unref?.();
    }
    this.live.set(req.agentId, entry);
    this.fx.show(view);
    if (wait) this.fx.needsYou(view, true);
    return view;
  }

  /** The person answered or closed it; false when that UI is no longer the session's */
  finish(agentId: string, id: string, outcome: GenUiOutcome): boolean {
    const entry = this.live.get(agentId);
    if (!entry || entry.view.id !== id) return false;
    this.end(entry, outcome);
    return true;
  }

  /** The outcome, or null after `ms` with the UI still open (the agent polls again) */
  async wait(agentId: string, id: string, ms = GEN_UI_POLL_MS): Promise<GenUiOutcome | null> {
    const done = this.ended.get(id);
    if (done && done.agentId === agentId) return done.outcome;
    const entry = this.live.get(agentId);
    if (!entry || entry.view.id !== id) throw new Error("unknown ui id");
    return new Promise((resolve) => {
      const wake = (o: GenUiOutcome) => {
        clearTimeout(timer);
        resolve(o);
      };
      const timer = setTimeout(
        () => {
          entry.wake.delete(wake);
          resolve(null);
        },
        Math.min(ms, Math.max(0, entry.deadline - this.now())),
      );
      entry.wake.add(wake);
    });
  }

  remainingMs(agentId: string): number {
    const entry = this.live.get(agentId);
    return entry ? Math.max(0, entry.deadline - this.now()) : 0;
  }

  /** The session ended: its window goes, nobody is told */
  forget(agentId: string): void {
    const entry = this.live.get(agentId);
    if (entry) this.end(entry, genUiEnded("closed", entry.view.title), { notify: false });
    for (const [id, e] of this.ended) if (e.agentId === agentId) this.ended.delete(id);
  }

  private end(
    entry: Entry,
    outcome: GenUiOutcome,
    opts: { close?: boolean; notify?: boolean } = {},
  ): void {
    const { view } = entry;
    if (this.live.get(view.agentId) !== entry) return;
    this.live.delete(view.agentId);
    if (entry.timer) clearTimeout(entry.timer);
    this.ended.set(view.id, { agentId: view.agentId, outcome });
    while (this.ended.size > KEEP_ENDED) {
      const oldest = this.ended.keys().next().value;
      if (oldest === undefined) break;
      this.ended.delete(oldest);
    }
    for (const wake of entry.wake) wake(outcome);
    entry.wake.clear();
    if (entry.wait) this.fx.needsYou(view, false);
    else if (opts.notify !== false && outcome.status !== "replaced") this.fx.deliver(view, outcome);
    if (opts.close !== false) this.fx.close(view.agentId);
  }
}
