import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { createServer } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { app, shell } from "electron";
import { DEFAULT_PORT, MAX_PORT } from "./ports";

const MAX_LOG_BYTES = 5 * 1024 * 1024;

let serverProcess: ChildProcess | null = null;
let ownsServer = false;
/**
 * Why the embedded server is not running, in words the UI can show. Null
 * whenever a start attempt succeeded or is still in progress.
 */
let startupError: string | null = null;

let activePort = DEFAULT_PORT;

function getServerEntry(): string {
  if (app.isPackaged) {
    return join(process.resourcesPath, "server", "index.js");
  }
  return join(__dirname, "../../../server/dist/index.js");
}

export function getServerUrl(): string {
  return `http://localhost:${activePort}`;
}

export function getActivePort(): number {
  return activePort;
}

// The embedded server stores its database and auth token here. Overriding
// DATA_DIR keeps writes out of the (read-only) install directory.
function getDataDir(): string {
  return join(app.getPath("userData"), "server-data");
}

function getTokenPath(): string {
  return join(getDataDir(), "auth-token");
}

/** Opens the folder that holds the embedded server's log file. */
export async function openLogsFolder(): Promise<string> {
  const logDir = app.getPath("logs");
  mkdirSync(logDir, { recursive: true });
  return shell.openPath(logDir);
}

/** Opens the server's data directory (database, token, saved queue). */
export async function openDataFolder(): Promise<string> {
  const dataDir = getDataDir();
  mkdirSync(dataDir, { recursive: true });
  return shell.openPath(dataDir);
}

/**
 * Whether the "Remote control" toggle is on — persisted in the local config
 * next to serverUrl so the spawn environment knows the bind address before
 * the server (and its settings API) exists.
 */
function isRemoteEnabled(): boolean {
  try {
    const parsed = JSON.parse(
      readFileSync(join(app.getPath("userData"), "config.json"), "utf-8"),
    ) as { remoteEnabled?: boolean };
    return parsed.remoteEnabled === true;
  } catch {
    return false;
  }
}

export interface RemoteUrls {
  /** Pairing link over the LAN (Wi-Fi/Ethernet). */
  lan: string | null;
  /** Pairing link over Tailscale (works from outside the LAN too). */
  tailscale: string | null;
  /** When the displayed one-time codes expire. */
  expiresAt: number | null;
}

const REMOTE_TOKEN_RANGE = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/;

function pairingLink(
  ip: string,
  code: string,
  expiresAt?: number | null,
): string {
  const base = `http://${ip}:${activePort}/remote?c=${encodeURIComponent(code)}`;
  return expiresAt ? `${base}&e=${expiresAt}` : base;
}

interface IssuedPairingCode {
  code: string;
  expiresAt: number;
}

/** Mint one-time codes from the local server (master-token protected). */
async function fetchPairingCodes(
  count: number,
  fresh: boolean,
): Promise<IssuedPairingCode[]> {
  const token = readServerToken();
  if (!token || count < 1) return [];
  try {
    const res = await fetch(`${getServerUrl()}/remote/pairing-codes`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ count, fresh }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { codes?: unknown };
    if (!Array.isArray(data.codes)) return [];
    return data.codes.filter(
      (entry): entry is IssuedPairingCode =>
        !!entry &&
        typeof entry === "object" &&
        typeof (entry as { code?: unknown }).code === "string" &&
        typeof (entry as { expiresAt?: unknown }).expiresAt === "number",
    );
  } catch {
    return [];
  }
}

/**
 * Pairing links per transport: the LAN IP (Wi-Fi/Ethernet) and the machine's
 * Tailscale IP when its adapter is up. Null entries mean that transport
 * isn't currently available; remoteEnabled off means both are null.
 * `fresh` invalidates outstanding unused codes before minting a new batch.
 */
export async function getRemoteUrls(fresh = false): Promise<RemoteUrls> {
  if (!isRemoteEnabled()) {
    return { lan: null, tailscale: null, expiresAt: null };
  }
  // Pick the most likely LAN address. Skips loopback, link-local (169.254 —
  // adapters with no network) and virtual adapters (Hyper-V/WSL/Docker)
  // whose addresses the phone usually can't reach. Tailscale's own adapter
  // is handled separately below.
  const candidates: string[] = [];
  let tailscaleIp: string | null = null;
  for (const [name, list] of Object.entries(networkInterfaces())) {
    const isTailscale = /tailscale/i.test(name);
    if (/vethernet|wsl|docker|virtual/i.test(name)) continue;
    for (const ni of list ?? []) {
      if (ni.family !== "IPv4" || ni.internal) continue;
      if (ni.address.startsWith("169.254.")) continue;
      if (isTailscale && REMOTE_TOKEN_RANGE.test(ni.address)) {
        tailscaleIp = ni.address;
        continue;
      }
      candidates.push(ni.address);
    }
  }
  const lanIp =
    candidates.find((ip) => ip.startsWith("192.168.")) ??
    candidates.find((ip) => ip.startsWith("10.")) ??
    candidates.find((ip) => /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) ??
    candidates[0] ??
    null;
  // One independent one-time code per transport: scanning the LAN QR must not
  // consume the Tailscale QR (or vice versa).
  const needed = (lanIp ? 1 : 0) + (tailscaleIp ? 1 : 0);
  const codes = needed > 0 ? await fetchPairingCodes(needed, fresh) : [];
  const expiresAt =
    codes.length > 0
      ? Math.min(...codes.map((entry) => entry.expiresAt))
      : null;

  let codeIndex = 0;
  const lanCode = lanIp ? (codes[codeIndex++]?.code ?? null) : null;
  const tailscaleCode = tailscaleIp ? (codes[codeIndex++]?.code ?? null) : null;
  return {
    lan: lanIp && lanCode ? pairingLink(lanIp, lanCode, expiresAt) : null,
    tailscale:
      tailscaleIp && tailscaleCode
        ? pairingLink(tailscaleIp, tailscaleCode, expiresAt)
        : null,
    expiresAt,
  };
}

/**
 * The token the embedded server requires on every route except /api/health.
 * AUTH_TOKEN env passthrough covers talking to an externally started server.
 */
export function readServerToken(): string | null {
  const envToken = process.env.AUTH_TOKEN?.trim();
  if (envToken) return envToken;
  try {
    return readFileSync(getTokenPath(), "utf-8").trim() || null;
  } catch {
    return null;
  }
}

interface HealthResponse {
  app?: string;
  pid?: number;
}

async function probeHealthAt(
  port: number,
  timeoutMs = 1500,
): Promise<HealthResponse | null> {
  try {
    const res = await fetch(`http://localhost:${port}/api/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as HealthResponse;
    return data.app === "media-launcher" ? data : null;
  } catch {
    return null;
  }
}

async function probeHealth(timeoutMs = 1500): Promise<HealthResponse | null> {
  return probeHealthAt(activePort, timeoutMs);
}

/**
 * Whether a running server accepts this install's token. Health is public, so
 * a media-launcher started from another install (different DATA_DIR, hence a
 * different token) looks adoptable but would answer every authenticated
 * request with 401.
 */
async function acceptsTokenAt(port: number, token: string): Promise<boolean> {
  try {
    const res = await fetch(`http://localhost:${port}/settings`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(1000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Whether the loopback port can be bound without an EADDRINUSE race. */
function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.once("listening", () => {
      probe.close(() => resolve(true));
    });
    probe.listen(port, "127.0.0.1");
  });
}

export interface ServerStatus {
  online: boolean;
  /** Why the embedded server is not running, when it failed to start. */
  error: string | null;
}

/** Lightweight liveness probe for the renderer's status indicator. */
export async function getServerStatus(): Promise<ServerStatus> {
  const health = await probeHealth(1000);
  return { online: health !== null, error: health ? null : startupError };
}

/** Probe an arbitrary server URL (used by Settings' "Test connection"). */
export async function probeServerUrl(
  url: string,
): Promise<{ ok: boolean; detail?: string }> {
  const base = url.trim().replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/api/health`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return { ok: false, detail: `HTTP ${res.status}` };
    const data = (await res.json()) as HealthResponse;
    if (data.app !== "media-launcher") {
      return { ok: false, detail: "Reached a server, but not media-launcher" };
    }
    return { ok: true };
  } catch {
    return { ok: false, detail: "No response" };
  }
}

export async function startServer(): Promise<void> {
  startupError = null;
  const entry = getServerEntry();
  if (!existsSync(entry)) {
    console.warn("Server entry not found:", entry);
    startupError =
      "The embedded API server is missing from this install. Reinstall Media Launcher to restore it.";
    return;
  }

  // A server may already be running (standalone, or leaked from a previous
  // session). Probe the whole discovery range in parallel, then adopt one only
  // if it accepts our token: a foreign instance would otherwise make every
  // authenticated request fail with 401.
  const ports = Array.from(
    { length: MAX_PORT - DEFAULT_PORT + 1 },
    (_, index) => DEFAULT_PORT + index,
  );
  const healthByPort = await Promise.all(
    ports.map((port) => probeHealthAt(port, 800)),
  );
  const running = ports
    .map((port, index) => ({ port, health: healthByPort[index] }))
    .filter((entry) => entry.health?.pid !== undefined);
  const token = readServerToken();
  let adoptedPort: number | null = null;
  let adoptedPid: number | null = null;
  if (running.length > 0 && token) {
    const accepted = await Promise.all(
      running.map((entry) => acceptsTokenAt(entry.port, token)),
    );
    const index = accepted.indexOf(true);
    if (index !== -1) {
      adoptedPort = running[index].port;
      adoptedPid = running[index].health?.pid ?? null;
    }
  }
  if (adoptedPort !== null) {
    activePort = adoptedPort;
    console.log(
      `Server already running on port ${activePort} (pid ${adoptedPid}); adopting without spawning.`,
    );
    ownsServer = false;
    return;
  }
  if (running.length > 0) {
    console.warn(
      "Found a media-launcher server this install cannot authenticate to; starting a separate instance.",
    );
  }

  // Pick a bindable port. Port 5000 is commonly occupied by macOS AirPlay
  // Receiver, so falling forward keeps the mac build usable.
  let freePort: number | null = null;
  for (const port of ports) {
    if (await isPortFree(port)) {
      freePort = port;
      break;
    }
  }
  if (freePort === null) {
    console.warn(
      `No free server port in ${DEFAULT_PORT}-${MAX_PORT}; embedded server not started.`,
    );
    startupError = `Ports ${DEFAULT_PORT}–${MAX_PORT} are all in use. Quit the program using them (on macOS, AirPlay often holds ${DEFAULT_PORT}), then restart Media Launcher.`;
    return;
  }
  activePort = freePort;

  // Run the server on Electron's bundled Node instead of a system `node`,
  // which end users won't have. Server output goes to a log file.
  let logFd: number | null = null;
  try {
    const logDir = app.getPath("logs");
    mkdirSync(logDir, { recursive: true });
    const logPath = join(logDir, "server.log");
    try {
      if (statSync(logPath).size > MAX_LOG_BYTES) {
        rmSync(`${logPath}.1`, { force: true });
        renameSync(logPath, `${logPath}.1`);
      }
    } catch {
      // First run, or rotation is not possible; keep appending.
    }
    logFd = openSync(logPath, "a");
  } catch {
    logFd = null;
  }

  const proc = spawn(process.execPath, [entry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      DATA_DIR: getDataDir(),
      PORT: String(activePort),
      // Remote control binds all interfaces; otherwise loopback only.
      HOST: isRemoteEnabled() ? "0.0.0.0" : "127.0.0.1",
    },
    stdio: ["ignore", logFd ?? "ignore", logFd ?? "ignore"],
    detached: false,
  });
  if (logFd !== null) {
    // The child holds its own duplicate of the handle; release ours.
    try {
      closeSync(logFd);
    } catch {
      /* ignore */
    }
  }
  serverProcess = proc;

  proc.on("error", (err) => {
    console.error("Server process error:", err);
    startupError =
      "The local API server could not start. Restart Media Launcher; if it keeps failing, check the app logs.";
    serverProcess = null;
  });

  proc.on("exit", () => {
    if (serverProcess === proc) serverProcess = null;
  });

  const start = Date.now();
  while (Date.now() - start < 10000) {
    const health = await probeHealth();
    if (health && health.pid === proc.pid) {
      ownsServer = true;
      startupError = null;
      console.log(`Server ready on port ${activePort} (pid ${proc.pid}).`);
      return;
    }
    // If something else answered, our spawn is about to die from EADDRINUSE.
    if (health) {
      console.warn(
        `Port ${activePort} is owned by another process (pid ${health.pid}); not adopting.`,
      );
      startupError = `Port ${activePort} is held by another program. Restart Media Launcher to pick another port.`;
      serverProcess = null;
      return;
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  console.warn("Server did not become ready within timeout; see server.log");
  startupError ??=
    "The local API server did not start in time. Check the app logs and restart Media Launcher.";
  serverProcess = null;
}

export function stopServer(): void {
  if (!ownsServer || !serverProcess?.pid) return;
  const pid = serverProcess.pid;
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/F", "/T", "/PID", String(pid)], {
        stdio: "ignore",
      });
    } catch {
      serverProcess.kill("SIGKILL");
    }
  } else {
    serverProcess.kill("SIGTERM");
  }
  serverProcess = null;
  ownsServer = false;
}
