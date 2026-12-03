import { Hono } from "hono";
import { availabilityMessage } from "../availability.js";
import {
  addWatchLater,
  clearWatchLater,
  clearWatchLaterPlaylists,
  deleteWatchLater,
  deleteWatchLaterMany,
  findWatchLater,
  getSettings,
  getWatchLater,
  importHistoryEntry,
  resetHistoryProgress,
  setWatchLaterOrder,
  setWatchLaterPlaylist,
  updateWatchLaterEntry,
} from "../db.js";
import { isLiveLike } from "../live.js";
import { fetchMetadata } from "../metadata.js";
import { launchPlayer } from "../player.js";
import {
  getPlayerStatus,
  playNow,
  queueUrl,
  registerPlayer,
} from "../player-ipc.js";
import {
  fetchPlaylistInfo,
  isPlaylistUrl,
  PLAYLIST_ENTRY_LIMIT,
} from "../playlists.js";
import { canonicalizeUrl } from "../url.js";
import {
  enrichWatchLater,
  finitePositive,
  IMPORT_LIMIT,
  importLiveStatus,
  isOptions,
  isUrl,
  nonNegative,
  rememberWatchLaterEntries,
  watchLaterSelection,
} from "./helpers.js";

const app = new Hono();

// Live statuses change while the stream is running; refresh them on list reads
// at most once every two minutes per URL.
const liveRefreshAt = new Map<string, number>();

app.get("/watch-later", (c) => {
  const entries = getWatchLater();
  const now = Date.now();
  // Drop refresh timestamps for bookmarks that no longer exist.
  const urls = new Set(entries.map((entry) => entry.url));
  for (const url of liveRefreshAt.keys()) {
    if (!urls.has(url)) liveRefreshAt.delete(url);
  }
  for (const entry of entries) {
    if (!isLiveLike(entry.liveStatus)) continue;
    const last = liveRefreshAt.get(entry.url) ?? 0;
    if (now - last < 2 * 60_000) continue;
    liveRefreshAt.set(entry.url, now);
    enrichWatchLater(entry.id, entry.url);
  }
  return c.json(entries);
});

app.get("/watch-later/status", (c) => {
  const url = c.req.query("url");
  if (!isUrl(url)) {
    return c.json({ err: "url must be a valid http(s) URL" }, 400);
  }
  const entry = findWatchLater(url);
  return c.json({ saved: Boolean(entry), id: entry?.id ?? null });
});

app.post("/watch-later/toggle", async (c) => {
  try {
    const { url, title, thumbnail, saved } = await c.req.json<{
      url?: string;
      title?: string;
      thumbnail?: string;
      saved?: boolean;
    }>();
    if (!isUrl(url)) {
      return c.json({ err: "url must be a valid http(s) URL" }, 400);
    }
    if (saved !== undefined && typeof saved !== "boolean") {
      return c.json({ err: "saved must be a boolean" }, 400);
    }
    const entryTitle = typeof title === "string" ? title.trim() : "";
    const entryThumbnail =
      typeof thumbnail === "string" ? thumbnail.trim() : "";

    // Newer clients send the desired state so stale UI can't flip a bookmark
    // the wrong way. Without it, fall back to a plain toggle.
    if (saved === true) {
      const entry = addWatchLater(url, entryTitle, entryThumbnail);
      enrichWatchLater(entry.id, entry.url);
      return c.json({ saved: true, entry });
    }
    if (saved === false) {
      const existing = findWatchLater(url);
      if (existing) deleteWatchLater(existing.id);
      return c.json({ saved: false });
    }

    const existing = findWatchLater(url);
    if (existing) {
      deleteWatchLater(existing.id);
      return c.json({ saved: false });
    }
    const entry = addWatchLater(url, entryTitle, entryThumbnail);
    // Same as saving directly: keep the live/Short flags current.
    enrichWatchLater(entry.id, entry.url);
    return c.json({ saved: true, entry });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ err: message }, 400);
  }
});

app.post("/watch-later", async (c) => {
  try {
    const { url, title, thumbnail, addedAt } = await c.req.json<{
      url?: string;
      title?: string;
      thumbnail?: string;
      addedAt?: number;
    }>();
    if (!isUrl(url)) {
      return c.json({ err: "url must be a valid http(s) URL" }, 400);
    }
    const entry = addWatchLater(
      url,
      typeof title === "string" ? title.trim() : "",
      typeof thumbnail === "string" ? thumbnail.trim() : "",
      typeof addedAt === "number" && Number.isFinite(addedAt) && addedAt > 0
        ? addedAt
        : undefined,
    );
    // Always refresh metadata so the live/upcoming status is current, not just
    // when the title or thumbnail is missing.
    enrichWatchLater(entry.id, entry.url);
    return c.json(entry);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ err: message }, 400);
  }
});

app.post("/watch-later/import", async (c) => {
  try {
    const body = await c.req.json<{ entries?: unknown }>();
    if (!Array.isArray(body.entries)) {
      return c.json({ err: "entries must be an array" }, 400);
    }
    if (body.entries.length > IMPORT_LIMIT) {
      return c.json({ err: `entries must be at most ${IMPORT_LIMIT}` }, 400);
    }

    const ids = new Set<string>();
    let skipped = 0;
    for (const raw of body.entries) {
      if (!raw || typeof raw !== "object") {
        skipped += 1;
        continue;
      }
      const entry = raw as Record<string, unknown>;
      const url = entry.url;
      if (!isUrl(url)) {
        skipped += 1;
        continue;
      }
      const title = typeof entry.title === "string" ? entry.title : "";
      const thumbnail =
        typeof entry.thumbnail === "string" ? entry.thumbnail : "";
      const liveStatus = importLiveStatus(entry.liveStatus);
      const isShort = entry.isShort === true;
      const saved = addWatchLater(
        url,
        title,
        thumbnail,
        finitePositive(entry.addedAt),
      );
      if (liveStatus !== undefined || isShort) {
        updateWatchLaterEntry(saved.id, {
          ...(liveStatus !== undefined ? { liveStatus } : {}),
          ...(isShort ? { isShort: true } : {}),
        });
      }
      const lastPlayedAt = finitePositive(entry.lastPlayedAt);
      if (lastPlayedAt) {
        importHistoryEntry({
          url: saved.url,
          title: title || saved.title,
          thumbnail: thumbnail || saved.thumbnail,
          timestamp: lastPlayedAt,
          position: nonNegative(entry.position),
          duration: nonNegative(entry.duration),
          completed: entry.completed === true,
          liveStatus: liveStatus ?? "",
          isShort,
        });
      }
      ids.add(saved.id);
    }
    if (ids.size > 0) {
      setWatchLaterOrder([...ids]);
    }
    return c.json({ imported: ids.size, skipped });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ err: message }, 400);
  }
});

app.post("/watch-later/import-playlist", async (c) => {
  try {
    const { url } = await c.req.json<{ url?: string }>();
    if (!isUrl(url) || !isPlaylistUrl(url)) {
      return c.json({ err: "url must be a YouTube or Vimeo playlist" }, 400);
    }
    const info = await fetchPlaylistInfo(url);
    if (!info) {
      return c.json({ err: "Could not read that playlist" }, 422);
    }
    if (info.entries.length === 0) {
      return c.json({ err: "That playlist has no playable videos" }, 422);
    }

    // Resolve the saved entries once; a playlist can hold hundreds of entries
    // and findWatchLater() re-reads the whole list for every call.
    const saved = new Map(
      getWatchLater().map((entry) => [canonicalizeUrl(entry.url), entry]),
    );
    const addedIds: string[] = [];
    const taggedIds: string[] = [];
    let skipped = 0;
    for (const video of info.entries) {
      const canonical = canonicalizeUrl(video.url);
      const current = saved.get(canonical);
      if (current) {
        // Already in this playlist (a re-import): keep its position and title in
        // sync in case the source playlist was reordered or renamed. A video
        // already claimed by another playlist is left alone.
        if (current.playlistId === info.id) {
          if (
            current.playlistIndex !== video.playlistIndex ||
            current.playlistTitle !== info.title
          ) {
            setWatchLaterPlaylist(current.id, {
              id: info.id,
              title: info.title,
              index: video.playlistIndex,
            });
          }
          skipped += 1;
          continue;
        }
        if (current.playlistId) {
          skipped += 1;
          continue;
        }
        // Saved on its own before: fold it into the group instead of leaving a
        // hole in the playlist's order.
        setWatchLaterPlaylist(current.id, {
          id: info.id,
          title: info.title,
          index: video.playlistIndex,
        });
        current.playlistId = info.id;
        current.playlistTitle = info.title;
        current.playlistIndex = video.playlistIndex;
        taggedIds.push(current.id);
        continue;
      }
      const entry = addWatchLater(
        video.url,
        video.title,
        video.thumbnail,
        undefined,
        {
          id: info.id,
          title: info.title,
          index: video.playlistIndex,
        },
      );
      saved.set(canonical, entry);
      addedIds.push(entry.id);
    }

    // Keep the playlist's order and put the new batch on top without disturbing
    // the relative order of what was already saved.
    if (addedIds.length > 0) {
      const added = new Set(addedIds);
      const existing = getWatchLater()
        .filter((entry) => !added.has(entry.id))
        .map((entry) => entry.id);
      setWatchLaterOrder([...addedIds, ...existing]);
    }

    return c.json({
      imported: addedIds.length,
      tagged: taggedIds.length,
      skipped,
      resolved: info.entries.length,
      total: info.total,
      truncated: info.truncated,
      playlistId: info.id,
      playlistTitle: info.title,
      addedIds,
      taggedIds,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ err: message }, 400);
  }
});

app.post("/watch-later/undo-import", async (c) => {
  try {
    const body = await c.req.json<{
      addedIds?: unknown;
      taggedIds?: unknown;
    }>();
    const idList = (value: unknown): string[] =>
      Array.isArray(value)
        ? value
            .filter((item): item is string => typeof item === "string")
            .slice(0, 1000)
        : [];
    deleteWatchLaterMany(idList(body.addedIds));
    clearWatchLaterPlaylists(idList(body.taggedIds));
    return c.json(getWatchLater());
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ err: message }, 400);
  }
});

app.post("/watch-later/:id/refresh", async (c) => {
  try {
    const entry = getWatchLater().find((item) => item.id === c.req.param("id"));
    if (!entry) {
      return c.json({ err: "No such Watch Later item" }, 404);
    }
    const meta = await fetchMetadata(entry.url);
    if (meta.fetched) {
      updateWatchLaterEntry(entry.id, {
        ...(meta.title ? { title: meta.title } : {}),
        ...(meta.thumbnail ? { thumbnail: meta.thumbnail } : {}),
        liveStatus: meta.liveStatus,
        isShort: meta.isShort,
        availability: "",
      });
      return c.json({ status: "ok", message: "", entries: getWatchLater() });
    }
    if (meta.availability) {
      updateWatchLaterEntry(entry.id, { availability: meta.availability });
      return c.json({
        status: "unavailable",
        availability: meta.availability,
        message: availabilityMessage(meta.availability),
        entries: getWatchLater(),
      });
    }
    // Missing yt-dlp, no network, timeout: say so instead of pretending the
    // video was refreshed when nothing was checked.
    return c.json({
      status: "error",
      availability: entry.availability,
      message: "Could not check this video — try again later.",
      entries: getWatchLater(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    return c.json({ err: message }, 500);
  }
});

app.put("/watch-later/order", async (c) => {
  try {
    const { ids } = await c.req.json<{ ids?: string[] }>();
    if (!isOptions(ids) || ids.length === 0) {
      return c.json({ err: "ids must be a non-empty array of strings" }, 400);
    }
    const all = getWatchLater();
    const known = new Set(all.map((entry) => entry.id));
    const unique = new Set(ids);
    if (
      unique.size !== ids.length ||
      ids.length !== all.length ||
      ids.some((id) => !known.has(id))
    ) {
      return c.json(
        { err: "ids must include every Watch Later item exactly once" },
        400,
      );
    }
    setWatchLaterOrder(ids);
    return c.json(getWatchLater());
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ err: message }, 400);
  }
});

app.post("/watch-later/:id/unwatch", (c) => {
  const entry = getWatchLater().find((item) => item.id === c.req.param("id"));
  if (!entry) {
    return c.json({ err: "No such Watch Later item" }, 404);
  }
  resetHistoryProgress(entry.url);
  return c.json(getWatchLater());
});

app.delete("/watch-later/:id", (c) => {
  const id = c.req.param("id");
  return c.json(deleteWatchLater(id));
});

app.delete("/watch-later", (c) => {
  clearWatchLater();
  return c.json({ data: "cleared" });
});

app.post("/watch-later/play", async (c) => {
  try {
    const { ids, options } = await c.req.json<{
      ids?: string[];
      options?: string[];
    }>();
    if (!isOptions(ids)) {
      return c.json({ err: "ids must be an array of strings" }, 400);
    }
    if (!isOptions(options)) {
      return c.json({ err: "options must be an array of strings" }, 400);
    }
    const selected = watchLaterSelection(ids);
    if (selected.length === 0) {
      return c.json({ err: "No Watch Later videos to play" }, 404);
    }
    const settings = getSettings();
    if ((settings.player || "mpv") !== "mpv") {
      return c.json({ err: "Watch Later playback requires mpv" }, 409);
    }

    // A launch passes the queue on the command line, which has the same limit
    // as playlist playback; a live player queues over IPC without that cap.
    const player = getPlayerStatus();
    const canControl = player.alive && player.ipcReady;
    const entries = canControl
      ? selected
      : selected.slice(0, PLAYLIST_ENTRY_LIMIT);

    rememberWatchLaterEntries(entries);
    const [first, ...rest] = entries;

    if (canControl) {
      if (!(await playNow(first.url))) {
        return c.json(
          { err: "Could not control the running mpv instance" },
          503,
        );
      }
      for (let i = 0; i < rest.length; i += 1) {
        if (!(await queueUrl(rest[i].url))) {
          return c.json(
            {
              err: `Started the first video but queued only ${i} of ${rest.length}`,
              count: i + 1,
            },
            503,
          );
        }
      }
    } else {
      const result = await launchPlayer(
        first.url,
        [...(options ?? [])],
        rest.map((entry) => entry.url),
      );
      if (!result.success) {
        return c.json({ err: result.error }, 503);
      }
      if (result.proc && result.pipePath) {
        registerPlayer(result.proc, result.pipePath, first.url);
      }
    }
    return c.json({
      data: "success",
      count: entries.length,
      total: selected.length,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    return c.json({ err: message }, 500);
  }
});

app.post("/watch-later/queue", async (c) => {
  try {
    const { ids } = await c.req.json<{ ids?: string[] }>();
    if (!isOptions(ids)) {
      return c.json({ err: "ids must be an array of strings" }, 400);
    }
    const entries = watchLaterSelection(ids);
    if (entries.length === 0) {
      return c.json({ err: "No Watch Later videos to queue" }, 404);
    }
    const settings = getSettings();
    const player = getPlayerStatus();
    if (
      (settings.player || "mpv") !== "mpv" ||
      !player.alive ||
      !player.ipcReady
    ) {
      return c.json({ err: "Start a video before queueing another" }, 409);
    }

    rememberWatchLaterEntries(entries);
    for (let i = 0; i < entries.length; i += 1) {
      if (!(await queueUrl(entries[i].url))) {
        return c.json(
          { err: `Queued ${i} of ${entries.length} videos`, count: i },
          503,
        );
      }
    }
    return c.json({ data: "queued", count: entries.length });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    return c.json({ err: message }, 500);
  }
});

export default app;
