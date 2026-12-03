import { Hono } from "hono";
import { addHistory, getHistoryPosition, getSettings } from "../db.js";
import { launchPlayer } from "../player.js";
import {
  getPlayerStatus,
  playNow,
  queueUrl,
  registerPlayer,
  rememberQueueSources,
} from "../player-ipc.js";
import { fetchPlaylistInfo, isPlaylistUrl } from "../playlists.js";
import {
  enqueueEntries,
  enrichMetadata,
  isOptions,
  isUrl,
  playlistSources,
} from "./helpers.js";

const app = new Hono();

app.post("/", async (c) => {
  try {
    const { url, options, title, thumbnail, queue } = await c.req.json<{
      url?: string;
      options?: string[];
      title?: string;
      thumbnail?: string;
      queue?: boolean;
    }>();
    if (!isUrl(url)) {
      return c.json({ err: "url must be a valid http(s) URL" }, 400);
    }
    if (!isOptions(options)) {
      return c.json({ err: "options must be an array of strings" }, 400);
    }
    const shouldQueue = queue === true;
    const titleText = typeof title === "string" ? title : "";
    const thumbnailText = typeof thumbnail === "string" ? thumbnail : "";

    const settings = getSettings();
    const isMpv = (settings.player || "mpv") === "mpv";
    const player = getPlayerStatus();

    // Queueing appends to a live mpv playlist. Without one there is nothing to
    // append to, and launching a player here would play the video instead of
    // queueing it.
    if (shouldQueue && !(isMpv && player.alive && player.ipcReady)) {
      return c.json({ err: "Start a video before queueing another" }, 409);
    }

    // Playlists are resolved up front so we can queue real video entries with
    // their titles, thumbnails, and playlist provenance instead of relying on
    // mpv's ytdl_hook (which defaults to --no-playlist).
    if (isMpv && isPlaylistUrl(url)) {
      const playlist = await fetchPlaylistInfo(url);
      if (!playlist) {
        return c.json({ err: "Could not read that playlist" }, 502);
      }
      if (playlist.entries.length === 0) {
        return c.json({ err: "That playlist is empty" }, 502);
      }
      const first = playlist.entries[0];
      const sources = playlistSources(playlist, url);
      const playlistMeta = {
        id: playlist.id,
        title: playlist.title,
        count: playlist.entries.length,
        truncated: playlist.truncated,
      };

      if (player.alive && player.ipcReady) {
        // Record provenance before any entry can start playing.
        rememberQueueSources(sources);
        if (!shouldQueue) {
          if (!(await playNow(first.url))) {
            return c.json(
              { err: "Could not control the running mpv instance" },
              503,
            );
          }
          if (
            !(await enqueueEntries(playlist.entries.slice(1).map((e) => e.url)))
          ) {
            return c.json({ err: "Could not add the whole playlist" }, 503);
          }
        } else if (
          !(await enqueueEntries(playlist.entries.map((e) => e.url)))
        ) {
          return c.json({ err: "Could not add the whole playlist" }, 503);
        }

        if (!shouldQueue) {
          const entry = addHistory(first.url, first.title, first.thumbnail);
          if (!first.title || !first.thumbnail) {
            enrichMetadata(entry.id, first.url);
          }
        }
        return c.json({
          data: shouldQueue ? "queued" : "success",
          playlist: playlistMeta,
        });
      }

      const launchOptions = [...(options ?? [])];
      // mpv's --start applies to every file in a playlist, so only resume a
      // single-entry "playlist"; multi-track playback must start at 0.
      if (settings.resumePlayback && playlist.entries.length === 1) {
        const position = getHistoryPosition(first.url);
        if (position > 60) {
          launchOptions.unshift(`--start=${Math.floor(position)}`);
        }
      }
      // Pass the whole resolved playlist on the command line so mpv's startup
      // cannot race with per-entry IPC appends.
      const result = await launchPlayer(
        first.url,
        launchOptions,
        playlist.entries.slice(1).map((entry) => entry.url),
      );
      if (!result.success) {
        return c.json({ err: result.error }, 503);
      }
      if (result.proc && result.pipePath) {
        registerPlayer(result.proc, result.pipePath, first.url);
      }
      rememberQueueSources(sources);
      const entry = addHistory(first.url, first.title, first.thumbnail);
      if (!first.title || !first.thumbnail) {
        enrichMetadata(entry.id, first.url);
      }
      return c.json({
        data: shouldQueue ? "queued" : "success",
        playlist: playlistMeta,
      });
    }

    // An mpv instance is already playing — enqueue, or replace it in place.
    if (isMpv && player.alive && player.ipcReady) {
      const ok = shouldQueue ? await queueUrl(url) : await playNow(url);
      if (!ok) {
        return c.json(
          { err: "Could not control the running mpv instance" },
          503,
        );
      }
      rememberQueueSources([
        { url, source: "queue", title: titleText, thumbnail: thumbnailText },
      ]);
      const entry = addHistory(url, titleText, thumbnailText);
      enrichMetadata(entry.id, url);
      return c.json({ data: shouldQueue ? "queued" : "success" });
    }

    const launchOptions = [...(options ?? [])];
    // Auto-resume: continue a partially watched video where it left off.
    if (isMpv && settings.resumePlayback) {
      const position = getHistoryPosition(url);
      if (position > 60) {
        launchOptions.unshift(`--start=${Math.floor(position)}`);
      }
    }

    const result = await launchPlayer(url, launchOptions);
    if (!result.success) {
      return c.json({ err: result.error }, 503);
    }
    if (result.proc && result.pipePath) {
      registerPlayer(result.proc, result.pipePath, url);
    }
    rememberQueueSources([
      { url, source: "queue", title: titleText, thumbnail: thumbnailText },
    ]);
    const entry = addHistory(url, titleText, thumbnailText);
    enrichMetadata(entry.id, url);
    return c.json({ data: shouldQueue ? "queued" : "success" });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    return c.json({ err: message }, 500);
  }
});

export default app;
