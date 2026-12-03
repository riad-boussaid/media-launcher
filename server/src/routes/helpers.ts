import type { Context } from "hono";
import {
  addHistory,
  getWatchLater,
  updateHistoryEntry,
  updateWatchLaterEntry,
} from "../db.js";
import { fetchMetadata } from "../metadata.js";
import { type QueueSourceInfo, queueUrl } from "../player-ipc.js";
import type { PlaylistInfo } from "../playlists.js";
import type { WatchLaterEntry } from "../types.js";

export function enrichMetadata(historyId: string, url: string): void {
  fetchMetadata(url)
    .then((meta) => {
      if (meta.title || meta.thumbnail || meta.liveStatus) {
        updateHistoryEntry(historyId, meta);
      }
    })
    .catch((err) => {
      console.error("metadata enrichment failed:", err);
    });
}

export function enrichWatchLater(id: string, url: string): void {
  fetchMetadata(url)
    .then((meta) => {
      if (meta.fetched) {
        updateWatchLaterEntry(id, {
          ...(meta.title ? { title: meta.title } : {}),
          ...(meta.thumbnail ? { thumbnail: meta.thumbnail } : {}),
          liveStatus: meta.liveStatus,
          isShort: meta.isShort,
          availability: "",
        });
      } else if (meta.availability) {
        // The video is gone or locked, not the network. Remember why so the
        // row can say so without running yt-dlp again.
        updateWatchLaterEntry(id, { availability: meta.availability });
      }
    })
    .catch((err) => {
      console.error("watch later enrichment failed:", err);
    });
}

export function isUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function isOptions(value: unknown): value is string[] {
  if (value === undefined) return true;
  return Array.isArray(value) && value.every((o) => typeof o === "string");
}

export function isQueueIndex(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** Runs a player command and maps failure to the usual 409 response. */
export async function playerCommand(
  c: Context,
  run: () => Promise<boolean>,
  options: { error?: string; status?: 409 | 503 } = {},
) {
  const ok = await run();
  if (!ok) {
    return c.json(
      { err: options.error ?? "No mpv instance with IPC connected" },
      options.status ?? 409,
    );
  }
  return c.json({ data: "ok" });
}

export function playlistSources(
  playlist: PlaylistInfo,
  sourceUrl: string,
): QueueSourceInfo[] {
  return playlist.entries.map((entry) => ({
    url: entry.url,
    source: "playlist",
    title: entry.title,
    thumbnail: entry.thumbnail,
    playlistId: playlist.id,
    playlistTitle: playlist.title,
    playlistUrl: sourceUrl,
    playlistTotal: playlist.total,
    playlistTruncated: playlist.truncated,
    playlistIndex: entry.playlistIndex,
  }));
}

export async function enqueueEntries(urls: string[]): Promise<boolean> {
  for (const url of urls) {
    if (!(await queueUrl(url))) return false;
  }
  return true;
}

export function watchLaterSelection(ids?: string[]): WatchLaterEntry[] {
  const all = getWatchLater();
  if (!ids) return all;
  const byId = new Map(all.map((entry) => [entry.id, entry]));
  return ids
    .map((id) => byId.get(id))
    .filter((entry): entry is WatchLaterEntry => entry !== undefined);
}

/** Records queued entries in history so their titles and thumbnails resolve. */
export function rememberWatchLaterEntries(entries: WatchLaterEntry[]): void {
  // Oldest first so the first entry ends up at the top of history.
  for (const entry of [...entries].reverse()) {
    const history = addHistory(entry.url, entry.title, entry.thumbnail);
    const patch: { liveStatus?: string; isShort?: boolean } = {};
    // Carry known flags into history so playback doesn't record a resume
    // position while metadata is still being fetched, and so the Short badge
    // survives the canonical URL rewrite.
    if (entry.liveStatus) patch.liveStatus = entry.liveStatus;
    if (entry.isShort) patch.isShort = true;
    if (Object.keys(patch).length > 0) {
      updateHistoryEntry(history.id, patch);
    }
  }
}

export const IMPORT_LIMIT = 10_000;

export function importLiveStatus(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return ["", "live", "upcoming", "post_live", "was_live", "none"].includes(
    value,
  )
    ? value
    : "";
}

export function finitePositive(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

export function nonNegative(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}
