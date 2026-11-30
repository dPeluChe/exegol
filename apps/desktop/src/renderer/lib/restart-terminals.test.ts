import type { RestartImpact, RestartSession } from "@exegol/shared";
import { describe, expect, it } from "vitest";
import { restartPlan } from "./restart-terminals";

const sidecar: RestartImpact["sidecar"] = {
  pid: 123,
  version: "1.7.1",
  appVersion: "1.7.1",
  upSeconds: 3 * 86_400 + 4 * 3_600,
  runsFrom: "/Applications/Exegol.app",
  thisApp: "/Applications/Exegol.app",
  olderBuild: false,
};

const session = (over: Partial<RestartSession> = {}): RestartSession => ({
  id: "a1",
  projectId: "p1",
  projectName: "web",
  name: "Orion",
  kind: "waiting",
  recent: true,
  programs: [],
  ...over,
});

const impact = (sessions: RestartSession[], over: Partial<RestartImpact> = {}): RestartImpact => ({
  sidecar,
  sessions,
  resumeWithinDays: 3,
  processesKnown: true,
  ...over,
});

describe("restartPlan", () => {
  it("nothing live: quick and harmless, the sidecar still described", () => {
    const plan = restartPlan(impact([]), () => true);
    expect(plan.groups).toEqual([]);
    expect(plan.sidecar).toEqual([
      "Terminal host: pid 123, version 1.7.1, up 3d 4h.",
      "It runs from /Applications/Exegol.app.",
    ]);
    expect(plan.comesBack).toEqual(["No session is live, so the restart is quick and harmless."]);
    expect(plan.lost).toEqual([]);
  });

  it("an older build and another bundle are said; unknown facts left out", () => {
    const older = { ...sidecar, version: "1.7.0", runsFrom: "~/Old/Exegol.app", olderBuild: true };
    expect(restartPlan(impact([], { sidecar: older }), () => true).sidecar).toEqual([
      "Terminal host: pid 123, version 1.7.0 (this app ships 1.7.1), up 3d 4h.",
      "It runs from ~/Old/Exegol.app; this app is /Applications/Exegol.app.",
      "It started before this build was installed, so it runs an older build's code.",
    ]);
    const bare = { ...sidecar, version: null, upSeconds: null, runsFrom: null };
    expect(restartPlan(impact([], { sidecar: bare }), () => true).sidecar).toEqual([
      "Terminal host: pid 123.",
    ]);
    expect(
      restartPlan(impact([], { sidecar: { ...sidecar, pid: null } }), () => true).sidecar,
    ).toEqual(["No terminal host is running."]);
  });

  it("groups sessions, caps names, counts what comes back by the caller's rule", () => {
    const sessions = [
      session({ id: "t1", name: "A", kind: "turn" }),
      session({ id: "t2", name: "B", kind: "turn", recent: false }),
      session({ id: "w1", name: "C" }),
      session({ id: "s1", name: "Terminal", kind: "shell", projectName: "" }),
      session({ id: "s2", name: "Terminal", kind: "shell" }),
    ];
    const plan = restartPlan(impact(sessions), (s) => s.recent && s.id !== "s2", { cap: 1 });
    expect(plan.groups).toEqual([
      "Mid-turn, their work in progress stops (2): A (web), +1 more",
      "At their prompt or on a question (1): C (web)",
      "Shells (2): Terminal, +1 more",
    ]);
    expect(plan.comesBack).toEqual([
      "Resume their conversation by themselves: 2 agents, 3 at a time, those on screen first.",
      "Reopen in their last folder: 1 shell.",
      "Stay suspended (idle 3+ days, or no pane to resume in): 2 sessions. Resume from the pane or the sidebar.",
      "Scrollback and history stay.",
    ]);
    expect(plan.lost).toContain("Turns in progress: 2 agents. The session resumes; ask again.");
  });

  it("a single agent", () => {
    const plan = restartPlan(impact([session({ kind: "turn" })]), () => true);
    expect(plan.comesBack[0]).toBe(
      "Resume their conversation by themselves: 1 agent, 3 at a time, those on screen first.",
    );
    expect(plan.lost).toContain("Turns in progress: 1 agent. The session resumes; ask again.");
  });

  it("names running programs with ports, capped, and says when they could not be read", () => {
    const sessions = [
      session({ programs: [{ name: "vite", count: 1, ports: [5173] }] }),
      session({ id: "a2", name: "Vega", programs: [{ name: "node", count: 2, ports: [] }] }),
      session({ id: "a3", name: "Lyra", programs: [{ name: "tail", count: 1, ports: [] }] }),
    ];
    const plan = restartPlan(impact(sessions, { processesKnown: false }), () => true, {
      windows: true,
      cap: 2,
    });
    expect(plan.lost).toEqual([
      "Orion (web): vite on port 5173",
      "Vega (web): node x2",
      "+1 more session with running programs",
      "Running commands could not be read: check your terminals for servers or jobs.",
      "Anything typed in a terminal and not sent yet.",
    ]);
    expect(plan.comesBack).toContain("Windows works the same way: an app update does this too.");
  });
});
