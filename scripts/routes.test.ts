import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const dataDir = mkdtempSync(join(tmpdir(), "ml-routes-"));
process.env.DATA_DIR = dataDir;
process.env.AUTH_TOKEN = "test-token";

let routes: {
  request: (path: string, init?: RequestInit) => Promise<Response>;
};
let db: typeof import("../server/src/db.ts");
let closeDatabase: () => void;

before(async () => {
  const { initAuthToken } = await import("../server/src/auth.ts");
  db = await import("../server/src/db.ts");
  initAuthToken(dataDir);
  db.initDatabase();
  closeDatabase = db.closeDatabase;
  routes = (await import("../server/src/routes.ts")).default;
});

after(() => {
  closeDatabase();
  rmSync(dataDir, { recursive: true, force: true });
});

test("health is mounted", async () => {
  const res = await routes.request("/api/health");
  assert.equal(res.status, 200);
  const body = (await res.json()) as { app: string };
  assert.equal(body.app, "media-launcher");
});

test("history and watch later lists are mounted", async () => {
  const history = await routes.request("/history");
  assert.equal(history.status, 200);
  assert.deepEqual(await history.json(), []);

  const later = await routes.request("/watch-later");
  assert.equal(later.status, 200);
  assert.deepEqual(await later.json(), []);
});

test("settings and player routes are mounted", async () => {
  const settings = await routes.request("/settings");
  assert.equal(settings.status, 200);
  const body = (await settings.json()) as {
    player?: string;
    volume?: number;
    speed?: number;
    subLang?: string;
    historyLimit?: number;
    sponsorblockCategories?: string;
    sponsorblockCategoriesOverride?: boolean;
  };
  assert.equal(body.player, "mpv");
  assert.equal(body.volume, 100);
  assert.equal(body.speed, 1);
  assert.equal(body.subLang, "");
  assert.equal(body.historyLimit, 200);
  assert.equal(body.sponsorblockCategories, "sponsor");
  assert.equal(body.sponsorblockCategoriesOverride, false);

  const updated = await routes.request("/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      volume: 55,
      speed: 1.5,
      subLang: "en,eng",
      historyLimit: 300,
      sponsorblockCategories: "sponsor;selfpromo;bogus;intro",
      sponsorblockCategoriesOverride: true,
    }),
  });
  assert.equal(updated.status, 200);
  const changed = (await updated.json()) as {
    volume: number;
    speed: number;
    subLang: string;
    historyLimit: number;
    sponsorblockCategories: string;
    sponsorblockCategoriesOverride: boolean;
  };
  assert.equal(changed.volume, 55);
  assert.equal(changed.speed, 1.5);
  assert.equal(changed.subLang, "en,eng");
  assert.equal(changed.historyLimit, 300);
  assert.equal(changed.sponsorblockCategories, "sponsor;selfpromo;intro");
  assert.equal(changed.sponsorblockCategoriesOverride, true);

  const invalid = await routes.request("/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ volume: -1 }),
  });
  assert.equal(invalid.status, 400);

  const player = await routes.request("/player");
  assert.equal(player.status, 200);

  const saved = await routes.request("/player/saved-queue");
  assert.equal(saved.status, 200);
});

test("remote session routes are mounted", async () => {
  const res = await routes.request("/remote/sessions", {
    headers: { Authorization: "Bearer test-token" },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), []);
});

test("pairing codes require the master token", async () => {
  const denied = await routes.request("/remote/pairing-codes", {
    method: "POST",
  });
  assert.equal(denied.status, 403);

  const allowed = await routes.request("/remote/pairing-codes", {
    method: "POST",
    headers: { Authorization: "Bearer test-token" },
  });
  assert.equal(allowed.status, 200);
});

test("validation errors keep their status codes", async () => {
  const thumb = await routes.request("/thumbnail?url=nope");
  assert.equal(thumb.status, 400);

  const ingest = await routes.request("/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: "nope" }),
  });
  assert.equal(ingest.status, 400);

  const playNextInvalid = await routes.request("/player/queue/play-next", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: "nope" }),
  });
  assert.equal(playNextInvalid.status, 400);

  const playNextNoPlayer = await routes.request("/player/queue/play-next", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: "https://example.com/video" }),
  });
  assert.equal(playNextNoPlayer.status, 409);
});

test("thumbnail proxy rejects private and loopback targets", async () => {
  const targets = [
    "http://localhost/",
    "http://localhost./",
    "http://127.0.0.1/",
    "http://127.1/",
    "http://[::1]/",
    "http://2130706433/",
  ];
  for (const target of targets) {
    const res = await routes.request(
      `/thumbnail?url=${encodeURIComponent(target)}`,
    );
    assert.equal(res.status, 400, target);
  }
});

test("history limit trims the oldest entries", () => {
  db.setSettings({ historyLimit: 2 });
  for (let i = 1; i <= 3; i += 1) {
    db.importHistoryEntry({
      url: `https://example.com/video-${i}`,
      title: `Video ${i}`,
      thumbnail: "",
      timestamp: Date.now() + i,
      position: 0,
      duration: 0,
      completed: false,
      liveStatus: "",
      isShort: false,
    });
  }
  const history = db.getHistory();
  assert.equal(history.length, 2);
  assert.equal(history[0].title, "Video 3");
  assert.equal(history[1].title, "Video 2");
});
