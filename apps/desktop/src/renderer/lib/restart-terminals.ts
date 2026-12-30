// Restart terminals' confirm dialog: what ends, what comes back, what does not, from the impact
// main reads (`sidecar.restartImpact`)
import type { RestartImpact, RestartLostProgram, RestartSession } from "@exegol/shared";
import { formatUptime } from "../components/workspace/sections/resource-format";
import { AUTO_RESUME_CONCURRENCY } from "./auto-resume";
import { plural } from "./plural";

export const RESTART_TERMINALS_EVENT = "exegol:restart-terminals";

/** The palette, the menu and the health banner all open the one dialog */
export function openRestartTerminals(): void {
  window.dispatchEvent(new CustomEvent(RESTART_TERMINALS_EVENT));
}

const LIST_CAP = 5;

export interface RestartPlan {
  sidecar: string[];
  /** One line per kind of live session: none means nothing is live */
  groups: string[];
  comesBack: string[];
  lost: string[];
}

const GROUP_TITLES: Record<RestartSession["kind"], string> = {
  turn: "Mid-turn, their work in progress stops",
  waiting: "At their prompt or on a question",
  shell: "Shells",
};

function programLabel(p: RestartLostProgram): string {
  const ports = p.ports.length > 0 ? ` on port ${p.ports.join(", ")}` : "";
  return `${p.name}${p.count > 1 ? ` x${p.count}` : ""}${ports}`;
}

function sidecarLines(s: RestartImpact["sidecar"]): string[] {
  if (s.pid === null) return ["No terminal host is running."];
  const facts = [`pid ${s.pid}`];
  if (s.version) {
    facts.push(
      s.version === s.appVersion
        ? `version ${s.version}`
        : `version ${s.version} (this app ships ${s.appVersion})`,
    );
  }
  if (s.upSeconds !== null) facts.push(`up ${formatUptime(s.upSeconds)}`);
  const lines = [`Terminal host: ${facts.join(", ")}.`];
  if (s.runsFrom && s.runsFrom !== s.thisApp) {
    lines.push(`It runs from ${s.runsFrom}; this app is ${s.thisApp}.`);
  } else if (s.runsFrom) {
    lines.push(`It runs from ${s.runsFrom}.`);
  }
  if (s.olderBuild) {
    lines.push("It started before this build was installed, so it runs an older build's code.");
  }
  return lines;
}

function capped(items: string[], cap: number): string {
  return (
    items.slice(0, cap).join(", ") + (items.length > cap ? `, +${items.length - cap} more` : "")
  );
}

/** `comesBack`: auto-resume takes it by itself (its idle rule, the pins, a pane) */
export function restartPlan(
  impact: RestartImpact,
  comesBack: (s: RestartSession) => boolean,
  opts: { windows?: boolean; cap?: number } = {},
): RestartPlan {
  const cap = opts.cap ?? LIST_CAP;
  const { sessions } = impact;
  const sidecar = sidecarLines(impact.sidecar);
  if (sessions.length === 0) {
    return {
      sidecar,
      groups: [],
      comesBack: ["No session is live, so the restart is quick and harmless."],
      lost: [],
    };
  }
  const label = (s: RestartSession) => (s.projectName ? `${s.name} (${s.projectName})` : s.name);
  const groups = (["turn", "waiting", "shell"] as const).flatMap((kind) => {
    const of = sessions.filter((s) => s.kind === kind);
    return of.length > 0
      ? [`${GROUP_TITLES[kind]} (${of.length}): ${capped(of.map(label), cap)}`]
      : [];
  });

  const back = sessions.filter(comesBack);
  const agentsBack = back.filter((s) => s.kind !== "shell").length;
  const shellsBack = back.length - agentsBack;
  const kept = sessions.length - back.length;
  const backLines: string[] = [];
  if (agentsBack > 0) {
    backLines.push(
      `Resume their conversation by themselves: ${plural(agentsBack, "agent")}, ${AUTO_RESUME_CONCURRENCY} at a time, those on screen first.`,
    );
  }
  if (shellsBack > 0)
    backLines.push(`Reopen in their last folder: ${plural(shellsBack, "shell")}.`);
  if (kept > 0) {
    backLines.push(
      `Stay suspended (idle ${impact.resumeWithinDays}+ days, or no pane to resume in): ${plural(kept, "session")}. Resume from the pane or the sidebar.`,
    );
  }
  backLines.push("Scrollback and history stay.");
  if (opts.windows) backLines.push("Windows works the same way: an app update does this too.");

  const running = sessions.filter((s) => s.programs.length > 0);
  const lost = running
    .slice(0, cap)
    .map((s) => `${label(s)}: ${s.programs.map(programLabel).join(", ")}`);
  if (running.length > cap) {
    lost.push(`+${plural(running.length - cap, "more session")} with running programs`);
  }
  if (!impact.processesKnown) {
    lost.push("Running commands could not be read: check your terminals for servers or jobs.");
  }
  const turns = sessions.filter((s) => s.kind === "turn").length;
  if (turns > 0) {
    lost.push(`Turns in progress: ${plural(turns, "agent")}. The session resumes; ask again.`);
  }
  lost.push("Anything typed in a terminal and not sent yet.");
  return { sidecar, groups, comesBack: backLines, lost };
}
