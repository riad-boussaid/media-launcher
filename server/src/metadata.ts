import {
  type AvailabilityReason,
  classifyAvailability,
} from "./availability.js";
import { getSettings } from "./db.js";
import { parseLiveStatus } from "./live.js";
import { isShortMetadata } from "./shorts.js";
import { findYtDlp, runYtDlp } from "./ytdlp.js";

export interface VideoMetadata {
  title: string;
  thumbnail: string;
  /** "live", "upcoming", "post_live", "was_live", "none", or "" if unknown. */
  liveStatus: string;
  isShort: boolean;
  /** True when yt-dlp returned usable JSON for the video. */
  fetched: boolean;
  /** Named content problem ("private", "removed", …) or "" when there is none. */
  availability: AvailabilityReason;
}

function emptyResult(
  fetched: boolean,
  availability: AvailabilityReason = "",
): VideoMetadata {
  return {
    title: "",
    thumbnail: "",
    liveStatus: "",
    isShort: false,
    fetched,
    availability,
  };
}

// Rapid replays of the same URL would otherwise pile up yt-dlp processes.
const inflight = new Map<string, Promise<VideoMetadata>>();

export function fetchMetadata(
  url: string,
  signal?: AbortSignal,
): Promise<VideoMetadata> {
  const existing = inflight.get(url);
  if (existing) return existing;
  const promise = runFetchMetadata(url, signal).finally(() =>
    inflight.delete(url),
  );
  inflight.set(url, promise);
  return promise;
}

async function runFetchMetadata(
  url: string,
  signal?: AbortSignal,
): Promise<VideoMetadata> {
  const settings = getSettings();
  const ytDlpPath = findYtDlp(settings.binDir);

  // --print-json emits a single JSON object per video on stdout, which is
  // robust against titles containing newlines (unlike separate --print
  // fields, where line parsing breaks).
  const result = await runYtDlp(
    ytDlpPath,
    ["--no-playlist", "--no-download", "--print-json", url],
    { timeoutMs: 15_000, signal },
  );

  if (result.error) {
    console.error(`[metadata] yt-dlp error: ${result.error.message}`);
    return emptyResult(false);
  }
  if (result.code !== 0 || !result.stdout.trim()) {
    // Exit codes don't say why. Private, removed and region-blocked videos
    // all exit the same way as a DNS failure, so the reason comes from the
    // message yt-dlp printed.
    return emptyResult(false, classifyAvailability(result.stderr));
  }
  const lines = result.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const obj = JSON.parse(lines[i]) as Record<string, unknown>;
      const title = typeof obj.title === "string" ? obj.title : "";
      const thumbnail = typeof obj.thumbnail === "string" ? obj.thumbnail : "";
      const liveStatus = parseLiveStatus(
        obj.live_status,
        obj.is_live,
        obj.was_live,
      );
      const isShort = isShortMetadata(obj);
      if (
        title ||
        thumbnail ||
        liveStatus !== "none" ||
        typeof obj.live_status === "string" ||
        isShort
      ) {
        return {
          title,
          thumbnail,
          liveStatus,
          isShort,
          fetched: true,
          availability: "",
        };
      }
    } catch {
      // Not JSON (e.g. a warning leaked to stdout) — keep scanning.
    }
  }
  return emptyResult(false, classifyAvailability(result.stderr));
}
