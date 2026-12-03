import { Hono } from "hono";
import { addHistory } from "../db.js";
import { launchPlayer } from "../player.js";
import {
  chapterNext,
  chapterPrev,
  clearPlaybackError,
  clearPlayedPlaylist,
  clearQueue,
  getPlayerStatus,
  insertUpcoming,
  moveQueueItem,
  moveQueueItemTo,
  playQueueItem,
  registerPlayer,
  rememberQueueSources,
  removePlaylistFromQueue,
  removeQueueItem,
  seekTo,
  setRepeatMode,
  setSpeed,
  setVolume,
  shuffleQueue,
  skipTrack,
  stopPlayback,
  toggleMute,
  togglePause,
} from "../player-ipc.js";
import {
  fetchPlaylistPage,
  isPlaylistUrl,
  PLAYLIST_ENTRY_LIMIT,
} from "../playlists.js";
import { clearSavedQueue, readSavedQueue } from "../saved-queue.js";
import {
  enrichMetadata,
  isQueueIndex,
  isUrl,
  playerCommand,
  playlistSources,
} from "./helpers.js";

const app = new Hono();

app.get("/player", (c) => {
  return c.json(getPlayerStatus());
});

app.get("/player/saved-queue", (c) => {
  return c.json(readSavedQueue());
});

app.delete("/player/saved-queue", (c) => {
  clearSavedQueue();
  return c.json({ data: "ok" });
});

app.post("/player/queue/restore", async (c) => {
  const saved = readSavedQueue();
  if (!saved || (!saved.current && saved.entries.length === 0)) {
    return c.json({ err: "No saved queue to restore" }, 404);
  }
  const player = getPlayerStatus();
  if (player.alive) {
    return c.json(
      { err: "Stop the current video before restoring a queue" },
      409,
    );
  }
  const items = saved.current
    ? [saved.current, ...saved.entries]
    : saved.entries;
  const first = items[0];
  const result = await launchPlayer(
    first.url,
    [],
    items.slice(1).map((entry) => entry.url),
  );
  if (!result.success) {
    return c.json({ err: result.error }, 503);
  }
  if (result.proc && result.pipePath) {
    registerPlayer(result.proc, result.pipePath, first.url);
  }
  rememberQueueSources(
    items.map((entry) => ({
      url: entry.url,
      source: entry.source,
      title: entry.title,
      thumbnail: entry.thumbnail,
      playlistId: entry.playlistId ?? undefined,
      playlistTitle: entry.playlistTitle ?? undefined,
      playlistUrl: entry.playlistUrl ?? undefined,
      playlistTotal: entry.playlistTotal ?? undefined,
      playlistTruncated: entry.playlistTruncated,
      playlistIndex: entry.playlistIndex ?? undefined,
    })),
  );
  const history = addHistory(first.url, first.title, first.thumbnail);
  if (!first.title || !first.thumbnail) {
    enrichMetadata(history.id, first.url);
  }
  return c.json({ data: "ok", count: items.length });
});

app.post("/player/pause", (c) => playerCommand(c, togglePause));

app.post("/player/skip", (c) => playerCommand(c, skipTrack));

app.post("/player/queue/play-next", async (c) => {
  const body: { url?: unknown; title?: unknown; thumbnail?: unknown } =
    await c.req.json().catch(() => ({}));
  if (!isUrl(body.url)) {
    return c.json({ err: "url must be a valid http(s) URL" }, 400);
  }
  const player = getPlayerStatus();
  if (!player.alive || !player.ipcReady) {
    return c.json({ err: "Start a video before queueing another" }, 409);
  }
  const title = typeof body.title === "string" ? body.title : "";
  const thumbnail = typeof body.thumbnail === "string" ? body.thumbnail : "";
  rememberQueueSources([{ url: body.url, source: "queue", title, thumbnail }]);
  if (!(await insertUpcoming([body.url], 0))) {
    return c.json({ err: "Could not add that video to the queue" }, 503);
  }
  return c.json({ data: "ok" });
});

app.post("/player/queue/remove", async (c) => {
  const { index } = await c.req.json<{ index?: unknown }>();
  if (!isQueueIndex(index)) {
    return c.json({ err: "index must be a non-negative integer" }, 400);
  }
  return playerCommand(c, () => removeQueueItem(index), {
    error: "Could not remove that queued item",
  });
});

app.post("/player/queue/move", async (c) => {
  const { index, direction } = await c.req.json<{
    index?: unknown;
    direction?: unknown;
  }>();
  if (!isQueueIndex(index)) {
    return c.json({ err: "index must be a non-negative integer" }, 400);
  }
  if (direction !== "up" && direction !== "down") {
    return c.json({ err: "direction must be up or down" }, 400);
  }
  return playerCommand(c, () => moveQueueItem(index, direction), {
    error: "Could not move that queued item",
  });
});

app.post("/player/queue/move-to", async (c) => {
  const { index, target } = await c.req.json<{
    index?: unknown;
    target?: unknown;
  }>();
  if (!isQueueIndex(index) || !isQueueIndex(target)) {
    return c.json(
      { err: "index and target must be non-negative integers" },
      400,
    );
  }
  return playerCommand(c, () => moveQueueItemTo(index, target), {
    error: "Could not move that queued item",
  });
});

app.post("/player/queue/shuffle", (c) =>
  playerCommand(c, shuffleQueue, {
    error: "Need at least two queued items to shuffle",
  }),
);

app.post("/player/queue/play", async (c) => {
  const { index } = await c.req.json<{ index?: unknown }>();
  if (!isQueueIndex(index)) {
    return c.json({ err: "index must be a non-negative integer" }, 400);
  }
  return playerCommand(c, () => playQueueItem(index), {
    error: "Could not play that queued item",
  });
});

app.post("/player/queue/load-playlist", async (c) => {
  const body: { playlistUrl?: unknown; playlistId?: unknown } = await c.req
    .json<{ playlistUrl?: unknown; playlistId?: unknown }>()
    .catch(() => ({}));
  const playlistUrl =
    typeof body.playlistUrl === "string" ? body.playlistUrl : "";
  const playlistId = typeof body.playlistId === "string" ? body.playlistId : "";
  if (!isPlaylistUrl(playlistUrl) || !playlistId) {
    return c.json({ err: "playlistUrl and playlistId are required" }, 400);
  }
  const player = getPlayerStatus();
  if (!player.alive || !player.ipcReady) {
    return c.json({ err: "No mpv instance with IPC connected" }, 409);
  }

  let loadedMax = 0;
  const consider = (id: string | null, index: number | null) => {
    if (id === playlistId && index !== null) {
      loadedMax = Math.max(loadedMax, index);
    }
  };
  if (player.source === "playlist") {
    consider(player.playlistId, player.playlistIndex);
  }
  const queued = [...player.past, ...player.queue];
  for (const entry of queued) consider(entry.playlistId, entry.playlistIndex);
  if (loadedMax === 0) {
    return c.json({ err: "That playlist is not in the queue" }, 404);
  }

  const page = await fetchPlaylistPage(
    playlistUrl,
    loadedMax + 1,
    loadedMax + PLAYLIST_ENTRY_LIMIT,
  );
  if (!page) {
    return c.json({ err: "Could not read more of that playlist" }, 502);
  }
  if (page.id !== playlistId) {
    return c.json(
      { err: "The playlist changed; queue it again to continue" },
      409,
    );
  }

  const existing = new Set<string>(queued.map((entry) => entry.url));
  if (player.url) existing.add(player.url);
  const fresh = page.entries.filter((entry) => !existing.has(entry.url));
  if (fresh.length > 0) {
    // Insert the next page after the playlist's first contiguous run in the
    // upcoming queue, so a playlist doesn't split around manually queued
    // videos at the end of the queue.
    const upcoming = player.queue;
    let insertAt = -1;
    let inRun = false;
    for (let i = 0; i < upcoming.length; i++) {
      if (upcoming[i].playlistId === playlistId) {
        inRun = true;
        insertAt = i + 1;
      } else if (inRun) {
        break;
      }
    }
    if (insertAt < 0) {
      insertAt = player.playlistId === playlistId ? 0 : upcoming.length;
    }
    const order = fresh.map((entry) => entry.url);
    // Record provenance first: a track can start as soon as it is appended.
    rememberQueueSources(
      playlistSources({ ...page, entries: fresh }, playlistUrl),
    );
    if (!(await insertUpcoming(order, insertAt))) {
      return c.json({ err: "Could not insert the playlist page" }, 503);
    }
  }

  return c.json({
    data: "ok",
    added: fresh.length,
    total: page.total,
    loaded: fresh.reduce(
      (max, entry) => Math.max(max, entry.playlistIndex),
      loadedMax,
    ),
  });
});

app.post("/player/queue/clear", (c) =>
  playerCommand(c, clearQueue, { error: "Could not clear the queue" }),
);

app.post("/player/queue/remove-playlist", async (c) => {
  const body: { playlistId?: unknown } = await c.req
    .json<{ playlistId?: unknown }>()
    .catch(() => ({}));
  const { playlistId } = body;
  if (typeof playlistId !== "string" || !playlistId) {
    return c.json({ err: "playlistId is required" }, 400);
  }
  return playerCommand(c, () => removePlaylistFromQueue(playlistId), {
    error: "Could not remove that playlist",
  });
});

app.post("/player/queue/clear-played", async (c) => {
  const body: { playlistId?: unknown } = await c.req
    .json<{ playlistId?: unknown }>()
    .catch(() => ({}));
  const { playlistId } = body;
  if (playlistId !== undefined && typeof playlistId !== "string") {
    return c.json({ err: "playlistId must be a string" }, 400);
  }
  return playerCommand(
    c,
    () =>
      clearPlayedPlaylist(
        typeof playlistId === "string" ? playlistId : undefined,
      ),
    { error: "Could not clear played tracks" },
  );
});

app.post("/player/clear-error", async (c) => {
  clearPlaybackError();
  return c.json({ data: "ok" });
});

app.post("/player/chapter-prev", (c) => playerCommand(c, chapterPrev));

app.post("/player/chapter-next", (c) => playerCommand(c, chapterNext));

app.post("/player/seek", async (c) => {
  const { position } = await c.req.json<{ position?: number }>();
  if (
    typeof position !== "number" ||
    !Number.isFinite(position) ||
    position < 0
  ) {
    return c.json({ err: "position must be a non-negative number" }, 400);
  }
  return playerCommand(c, () => seekTo(position));
});

app.post("/player/volume", async (c) => {
  const { volume } = await c.req.json<{ volume?: number }>();
  if (typeof volume !== "number" || !Number.isFinite(volume)) {
    return c.json({ err: "volume must be a number" }, 400);
  }
  return playerCommand(c, () => setVolume(volume));
});

app.post("/player/mute", (c) => playerCommand(c, toggleMute));

app.post("/player/repeat", async (c) => {
  const { mode } = await c.req.json<{ mode?: unknown }>();
  if (mode !== "off" && mode !== "one" && mode !== "all") {
    return c.json({ err: "mode must be off, one, or all" }, 400);
  }
  return playerCommand(c, () => setRepeatMode(mode));
});

app.post("/player/speed", async (c) => {
  const { speed } = await c.req.json<{ speed?: number }>();
  if (typeof speed !== "number" || !Number.isFinite(speed)) {
    return c.json({ err: "speed must be a number" }, 400);
  }
  return playerCommand(c, () => setSpeed(speed));
});

app.post("/player/stop", (c) => playerCommand(c, stopPlayback));

export default app;
