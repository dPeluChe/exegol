import { pathSegments, pathSep } from "@exegol/shared";
/** Relative time: "now", "5m", "3h", "2d" */
export function formatTimeAgo(unixSeconds: number | null | undefined): string {
  if (!unixSeconds) return "";
  const seconds = Math.floor(Date.now() / 1000) - unixSeconds;
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

/** Relative time with "ago" suffix: "just now", "5m ago", "3h ago" */
export function formatTimeAgoLong(unixSeconds: number | null | undefined): string {
  if (!unixSeconds) return "";
  const seconds = Math.floor(Date.now() / 1000) - unixSeconds;
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

/** Format token count: 1500 → "1.5k", 1500000 → "1.5M" */
export function formatTokens(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(count);
}

/** Format USD cost: 0.005 → "$0.005", 1.50 → "$1.50" */
export function formatCost(usd: number): string {
  if (usd < 0.01) return usd > 0 ? `$${usd.toFixed(4)}` : "$0.00";
  if (usd < 1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}

/** Elapsed time between two epoch-second stamps. Was written four times across
 *  the sections (comparator, dashboard, pipeline run, history). */
export function formatDuration(from: number | null, to: number | null): string | null {
  if (!from || !to || to < from) return null;
  const mins = Math.round((to - from) / 60);
  if (mins < 1) return "<1m";
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

/** A length in seconds, to the second while it is under an hour: "42s", "3m 5s", "1h 5m" */
export function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  if (mins >= 60) return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  return seconds % 60 > 0 ? `${mins}m ${seconds % 60}s` : `${mins}m`;
}

/** Last few segments: enough to recognise the repo without wrapping. */
export function tailPath(path: string | undefined, segments = 3): string {
  if (!path) return "…";
  const parts = pathSegments(path);
  const sep = pathSep(path);
  return parts.length <= segments ? path : `…${sep}${parts.slice(-segments).join(sep)}`;
}

/** Short age from milliseconds against a ticking `now`: "5s", "3m", "2h" (the sidebar's clock) */
export function timeAgo(ts: number, now: number): string {
  const diff = Math.floor((now - ts) / 1000);
  if (diff < 60) return `${diff}s`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  return `${Math.floor(diff / 86400)}d`;
}

export function elapsed(startedAt: number | null, now: number): string {
  if (!startedAt) return "";
  return timeAgo(startedAt * 1000, now);
}
