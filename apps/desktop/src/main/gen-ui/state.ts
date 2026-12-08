import { randomUUID } from "node:crypto";
import { type GenUiOutcome, type GenUiView, genUiEnded } from "@exegol/shared";

/** One UI per session (a tab in its project's window); with `wait` the agent polls ui_wait until it ends or this passes */
export const GEN_UI_WAIT_MS = 10 * 60_000;
/** Under the shim's 30 s call ceiling, like browser_wait_for_user */
export const GEN_UI_POLL_MS = 25_000;
/** A finished UI's full answer stays readable with ui_wait this long, per session this many */
export const GEN_UI_RESULT_TTL_MS = 60 * 60_000;
const RESULTS_PER_SESSION = 10;

export const GEN_UI_ID = /^ui_[0-9a-f]{8}$/;

export interface GenUiEffects {
  /** Open the project's window, or add or refresh this session's tab in it */
  show(view: GenUiView): void;
  /** This session's tab is done (the window goes with its last tab) */
  close(view: GenUiView): void;
  /** A wait:true UI makes the session need the person until it ends */
  needsYou(view: GenUiView, open: boolean): void;
  /** A wait:false UI's end reaches the agent as a message; false when it could not be queued */
  deliver(view: GenUiView, outcome: GenUiOutcome): boolean;
}

interface Entry {
  view: GenUiView;
  wait: boolean;
  deadline: number;
  timer: ReturnType<typeof setTimeout> | null;
  wake: Set<(o: GenUiOutcome) => void>;
}

interface Result {
  agentId: string;
  outcome: GenUiOutcome;
  at: number;
}

export type FinishResult = "ok" | "gone" | "undelivered";

export class GenUiError extends Error {}

export class GenUiRegistry {
  private live = new Map<string, Entry>();
  /** By UI id: the full answer, for a poll that comes after the end or a capped message */
  private results = new Map<string, Result>();

  constructor(
    private fx: GenUiEffects,
    private now: () => number = Date.now,
  ) {}

  current(agentId: string): GenUiView | null {
    return this.live.get(agentId)?.view ?? null;
  }

  /** A project's open UIs, oldest first: the tabs of its window */
  inProject(projectId: string): GenUiView[] {
    return [...this.live.values()].filter((e) => e.view.projectId === projectId).map((e) => e.view);
  }

  /** Sessions with a UI open that waits on the person */
  waitingAgents(): string[] {
    return [...this.live.values()].filter((e) => e.wait).map((e) => e.view.agentId);
  }

  show(req: Omit<GenUiView, "id">, wait: boolean): GenUiView {
    const before = this.live.get(req.agentId);
    if (before) this.end(before, genUiEnded("replaced", before.view.title), false);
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

  /** The person answered or closed it. A wait:false answer that could not be queued keeps the
   *  UI open (`undelivered`), unless the window is gone anyway (`force`) */
  finish(agentId: string, id: string, outcome: GenUiOutcome, force = false): FinishResult {
    const entry = this.live.get(agentId);
    if (!entry || entry.view.id !== id) return "gone";
    if (!entry.wait && !this.fx.deliver(entry.view, outcome) && !force) return "undelivered";
    this.end(entry, outcome);
    return "ok";
  }

  /** The outcome, or null after `ms` with the UI still open (the agent polls again) */
  async wait(agentId: string, id: string, ms = GEN_UI_POLL_MS): Promise<GenUiOutcome | null> {
    this.prune();
    const done = this.results.get(id);
    if (done && done.agentId === agentId) return done.outcome;
    const entry = this.live.get(agentId);
    if (!entry || entry.view.id !== id) throw new GenUiError("No such UI from this session");
    if (!entry.wait) {
      throw new GenUiError("This UI does not wait: its answer reaches you as a message");
    }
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
    if (entry) this.end(entry, genUiEnded("closed", entry.view.title));
    for (const [id, r] of this.results) if (r.agentId === agentId) this.results.delete(id);
  }

  private keep(view: GenUiView, outcome: GenUiOutcome): void {
    this.prune();
    this.results.set(view.id, { agentId: view.agentId, outcome, at: this.now() });
    const mine = [...this.results].filter(([, r]) => r.agentId === view.agentId);
    for (const [id] of mine.slice(0, Math.max(0, mine.length - RESULTS_PER_SESSION))) {
      this.results.delete(id);
    }
  }

  private prune(): void {
    const cutoff = this.now() - GEN_UI_RESULT_TTL_MS;
    for (const [id, r] of this.results) if (r.at < cutoff) this.results.delete(id);
  }

  private end(entry: Entry, outcome: GenUiOutcome, closeTab = true): void {
    const { view } = entry;
    if (this.live.get(view.agentId) !== entry) return;
    this.live.delete(view.agentId);
    if (entry.timer) clearTimeout(entry.timer);
    this.keep(view, outcome);
    for (const wake of entry.wake) wake(outcome);
    entry.wake.clear();
    if (entry.wait) this.fx.needsYou(view, false);
    if (closeTab) this.fx.close(view);
  }
}
