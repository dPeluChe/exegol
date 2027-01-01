import type Database from "libsql";
import { getPipelineRun } from "../db/queries";

/** Who drives a run. Each step, resume and exit takes the turn, and work that waited for something
 *  (Git, a judge) goes on only while it has it: a Pause and a Resume during that wait started a
 *  second agent on the same worktree */
export class RunTurns {
  private turns = new Map<string, number>();

  /** Says whether the run is still running and nobody took the turn after this */
  take(db: Database.Database, runId: string): () => boolean {
    const turn = (this.turns.get(runId) ?? 0) + 1;
    this.turns.set(runId, turn);
    return () => this.turns.get(runId) === turn && getPipelineRun(db, runId)?.status === "running";
  }
}
