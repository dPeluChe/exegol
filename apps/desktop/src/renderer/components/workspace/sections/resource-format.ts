import { limitThreshold } from "@exegol/shared";

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatUptime(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.floor(seconds))}s`;
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function thresholdColor(percent: number): string {
  if (percent >= 90) return "text-red-400";
  if (percent >= 70) return "text-yellow-400";
  return "text-green-400";
}

export function thresholdBarColor(percent: number): string {
  if (percent >= 90) return "bg-red-500";
  if (percent >= 70) return "bg-yellow-500";
  return "bg-accent";
}

/** Budgets and CLI limits, on the same 80 and 100 they warn at */
export function limitBarColor(percent: number): string {
  const threshold = limitThreshold(percent);
  return threshold === 100 ? "bg-error" : threshold === 80 ? "bg-warning" : "bg-accent";
}

export function limitTextColor(percent: number): string {
  const threshold = limitThreshold(percent);
  return threshold === 100 ? "text-error" : threshold === 80 ? "text-warning" : "text-text-muted";
}
