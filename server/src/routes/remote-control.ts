import { randomBytes } from "node:crypto";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono } from "hono";
import {
  consumePairingCode,
  extractToken,
  hashToken,
  issuePairingCodes,
  matchesMasterToken,
} from "../auth.js";
import {
  createRemoteSession,
  deleteAllRemoteSessions,
  deleteRemoteSession,
  findRemoteSession,
  getRemoteSessions,
} from "../db.js";

const app = new Hono();

// --- Remote-control pairing + session management ---

// Pairing presents the master token, so brute-force attempts are throttled
// per source IP (10 failed attempts per minute — generous for humans,
// hostile for scripts). Only FAILED attempts count: a correct pairing is
// never locked out by the limiter.
const pairAttempts = new Map<string, { count: number; window: number }>();
const PAIR_ATTEMPTS_LIMIT = 5000;

function prunePairAttempts(now: number): void {
  if (pairAttempts.size < PAIR_ATTEMPTS_LIMIT) return;
  for (const [key, entry] of pairAttempts) {
    if (now - entry.window > 60_000) pairAttempts.delete(key);
  }
  // A burst of distinct IPs can still fill the map; drop the oldest entries
  // rather than growing without bound.
  for (const key of pairAttempts.keys()) {
    if (pairAttempts.size < PAIR_ATTEMPTS_LIMIT) break;
    pairAttempts.delete(key);
  }
}

function pairRateLimited(ip: string): boolean {
  const now = Date.now();
  prunePairAttempts(now);
  const entry = pairAttempts.get(ip);
  if (!entry || now - entry.window > 60000) {
    pairAttempts.set(ip, { count: 1, window: now });
    return false;
  }
  entry.count += 1;
  return entry.count > 10;
}

// Desktop-only: mint one-time codes for the QR/manual flow. Session tokens
// from paired phones must not be able to mint more codes. `fresh` invalidates
// previously issued unused codes (used by the "New code" action).
app.post("/remote/pairing-codes", async (c) => {
  if (!matchesMasterToken(extractToken(c))) {
    return c.json({ err: "master token required" }, 403);
  }
  let body: { count?: unknown; fresh?: unknown } = {};
  try {
    body = await c.req.json();
  } catch {
    /* empty body is fine */
  }
  const count = typeof body.count === "number" ? body.count : 1;
  return c.json({
    codes: issuePairingCodes(count, body.fresh === true),
  });
});

app.post("/remote/pair", async (c) => {
  try {
    const ip = getConnInfo(c).remote.address ?? "unknown";
    const { code, device } = await c.req.json<{
      code?: string;
      device?: string;
    }>();
    const result = consumePairingCode(typeof code === "string" ? code : "");
    if (result !== "ok") {
      // Only failed attempts count toward the limiter, so legitimate retries
      // are never locked out — but a burst of wrong codes still hits 429.
      if (pairRateLimited(ip)) {
        return c.json(
          { err: "Too many pairing attempts — try again in a minute." },
          429,
        );
      }
      if (result === "used") {
        return c.json(
          {
            err: "This pairing code was already used — refresh the code in the desktop app.",
          },
          409,
        );
      }
      if (result === "expired") {
        return c.json(
          { err: "This pairing code expired — refresh it in the desktop app." },
          410,
        );
      }
      return c.json({ err: "invalid pairing code" }, 401);
    }
    const session = randomBytes(24).toString("base64url");
    const label =
      typeof device === "string" && device.trim()
        ? device.trim().slice(0, 60)
        : "Remote device";
    createRemoteSession(hashToken(session), label);
    return c.json({ session });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ err: message }, 400);
  }
});

// Phone-side unpair: the caller authenticates with its own session token and
// deletes exactly that session. Master tokens never match a session row.
app.delete("/remote/session", (c) => {
  const provided = extractToken(c);
  if (!provided) {
    return c.json({ err: "unauthorized" }, 401);
  }
  const id = hashToken(provided);
  if (!findRemoteSession(id)) {
    return c.json({ err: "no such session" }, 404);
  }
  deleteRemoteSession(id);
  return c.json({ data: "unpaired" });
});

// Desktop-only session management — these require the master token.
app.get("/remote/sessions", (c) => {
  if (!matchesMasterToken(extractToken(c))) {
    return c.json({ err: "master token required" }, 403);
  }
  return c.json(getRemoteSessions());
});

app.delete("/remote/sessions/:id", (c) => {
  if (!matchesMasterToken(extractToken(c))) {
    return c.json({ err: "master token required" }, 403);
  }
  deleteRemoteSession(c.req.param("id"));
  return c.json(getRemoteSessions());
});

app.delete("/remote/sessions", (c) => {
  if (!matchesMasterToken(extractToken(c))) {
    return c.json({ err: "master token required" }, 403);
  }
  deleteAllRemoteSessions();
  return c.json({ data: "cleared" });
});

export default app;
