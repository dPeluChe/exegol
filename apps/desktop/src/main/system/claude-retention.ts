import type { DoctorCheck } from "@exegol/shared";

/** Claude Code's own default when `cleanupPeriodDays` is not set */
const DEFAULT_DAYS = 30;

/** How long a suspended or ended Claude session can still be resumed. Read only: raising it is the
 *  person's call */
export function claudeRetentionCheck(settingsJson: string | null): DoctorCheck {
  const base = {
    id: "claude-retention",
    label: "Claude Code conversations",
    category: "config",
  } as const;
  const raise = "raise cleanupPeriodDays in ~/.claude/settings.json to keep them longer";
  let days: unknown;
  try {
    days = (JSON.parse(settingsJson ?? "{}") as Record<string, unknown> | null)?.cleanupPeriodDays;
  } catch {
    return { ...base, status: "warn", detail: "~/.claude/settings.json is not valid JSON" };
  }
  const set = typeof days === "number" && days > 0;
  return {
    ...base,
    status: "ok",
    detail: `Deleted after ${set ? days : DEFAULT_DAYS} days unused${set ? "" : " (its default)"}, and then they cannot be resumed; ${raise}`,
  };
}
