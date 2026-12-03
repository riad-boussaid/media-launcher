import { isLiveLike } from "../components/LiveBadge";
import { formatTime } from "./format";

/** Fields shared by History and Watch Later rows. */
export interface ProgressFields {
  liveStatus?: string;
  completed?: boolean;
  position?: number;
  duration?: number;
}

export function timeLabel(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function groupLabel(ts: number): string {
  const now = new Date();
  const today = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const yesterday = today - 86400000;
  const weekStart = today - now.getDay() * 86400000;
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  if (ts >= today) return "Today";
  if (ts >= yesterday) return "Yesterday";
  if (ts >= weekStart) return "Earlier this week";
  if (ts >= monthStart) return "This month";
  return "Older";
}

export function rowTime(ts: number): string {
  const date = new Date(ts);
  const group = groupLabel(ts);
  if (group === "Today" || group === "Yesterday") {
    return date.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  if (group === "Earlier this week") {
    return date.toLocaleDateString(undefined, { weekday: "short" });
  }
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

/** True for a row with a resumable position (not live, not finished). */
export function isInProgress(item: ProgressFields): boolean {
  return (
    !isLiveLike(item.liveStatus) && !item.completed && (item.position ?? 0) > 0
  );
}

export function progressPercent(item: ProgressFields): number {
  const duration = item.duration ?? 0;
  const position = item.position ?? 0;
  if (duration <= 0 || position <= 0) return 0;
  return Math.min(99, Math.max(1, Math.round((position / duration) * 100)));
}

export function remainingSeconds(item: ProgressFields): number {
  return Math.max(0, (item.duration ?? 0) - (item.position ?? 0));
}

/**
 * One-line state text for a row. History and Watch Later only differ in what
 * an untouched and a finished row say, so callers supply those two labels.
 */
export function stateLabel(
  item: ProgressFields,
  options: { fallback?: string; completedLabel?: string } = {},
): string {
  const { fallback = "Not started", completedLabel = "Finished" } = options;
  if (item.liveStatus === "live") return "Streaming now";
  if (item.liveStatus === "upcoming") return "Starts soon";
  if (item.liveStatus === "post_live" || item.liveStatus === "was_live") {
    return "Live ended";
  }
  if (item.completed) return completedLabel;
  if ((item.position ?? 0) > 0) {
    if ((item.duration ?? 0) > 0) {
      return `${progressPercent(item)}% watched · ${formatTime(
        remainingSeconds(item),
      )} left`;
    }
    return "Resume";
  }
  return fallback;
}
