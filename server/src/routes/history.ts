import { Hono } from "hono";
import {
  addHistory,
  clearHistory,
  deleteHistory,
  getHistory,
  importHistoryEntry,
  updateHistoryEntry,
} from "../db.js";
import {
  enrichMetadata,
  finitePositive,
  IMPORT_LIMIT,
  importLiveStatus,
  isUrl,
  nonNegative,
} from "./helpers.js";

const app = new Hono();

app.get("/history", (c) => {
  return c.json(getHistory());
});

app.post("/history", async (c) => {
  try {
    const { url, title, thumbnail, timestamp } = await c.req.json<{
      url?: string;
      title?: string;
      thumbnail?: string;
      timestamp?: number;
    }>();
    if (!isUrl(url)) {
      return c.json({ err: "url must be a valid http(s) URL" }, 400);
    }
    const entry = addHistory(
      url,
      typeof title === "string" ? title : "",
      typeof thumbnail === "string" ? thumbnail : "",
      typeof timestamp === "number" &&
        Number.isFinite(timestamp) &&
        timestamp > 0
        ? timestamp
        : undefined,
    );
    enrichMetadata(entry.id, url);
    return c.json(entry);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ err: message }, 400);
  }
});

// Restores a snapshot taken before "Clear history" so the desktop can offer
// an undo without keeping a separate trash table.
app.post("/history/restore", async (c) => {
  try {
    const body = await c.req.json<{ entries?: unknown }>();
    if (!Array.isArray(body.entries)) {
      return c.json({ err: "entries must be an array" }, 400);
    }
    if (body.entries.length > IMPORT_LIMIT) {
      return c.json({ err: `entries must be at most ${IMPORT_LIMIT}` }, 400);
    }
    let restored = 0;
    for (const raw of body.entries) {
      if (!raw || typeof raw !== "object") continue;
      const entry = raw as Record<string, unknown>;
      if (!isUrl(entry.url)) continue;
      importHistoryEntry({
        url: entry.url,
        title: typeof entry.title === "string" ? entry.title : "",
        thumbnail: typeof entry.thumbnail === "string" ? entry.thumbnail : "",
        timestamp: finitePositive(entry.timestamp) ?? Date.now(),
        position: nonNegative(entry.position),
        duration: nonNegative(entry.duration),
        completed: entry.completed === true,
        liveStatus: importLiveStatus(entry.liveStatus) ?? "",
        isShort: entry.isShort === true,
      });
      restored += 1;
    }
    return c.json({ restored });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ err: message }, 400);
  }
});

app.put("/history/:id", async (c) => {
  try {
    const id = c.req.param("id");
    const body =
      await c.req.json<
        Partial<{ title: string; thumbnail: string; position: number }>
      >();
    if (body.title !== undefined && typeof body.title !== "string") {
      return c.json({ err: "title must be a string" }, 400);
    }
    if (body.thumbnail !== undefined && typeof body.thumbnail !== "string") {
      return c.json({ err: "thumbnail must be a string" }, 400);
    }
    if (
      body.position !== undefined &&
      (typeof body.position !== "number" || !Number.isFinite(body.position))
    ) {
      return c.json({ err: "position must be a number" }, 400);
    }
    updateHistoryEntry(id, body);
    return c.json({ data: "updated" });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ err: message }, 400);
  }
});

app.delete("/history/:id", (c) => {
  const id = c.req.param("id");
  return c.json(deleteHistory(id));
});

app.delete("/history", (_c) => {
  clearHistory();
  return _c.json({ data: "cleared" });
});

export default app;
