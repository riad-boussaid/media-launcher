import { randomBytes } from "node:crypto";
import { serve } from "@hono/node-server";
import type { MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { initAuthToken, requireToken } from "./auth.js";
import { getDataDir, getSettings, initDatabase } from "./db.js";
import {
  DEFAULT_PORT,
  fallbackPorts,
  MAX_PORT,
  parseRequestedPort,
} from "./ports.js";
import { remotePageHtml } from "./remote.js";
import {
  REMOTE_ICON_192_PNG,
  REMOTE_ICON_512_PNG,
  REMOTE_SERVICE_WORKER,
} from "./remote-assets.js";
import routes from "./routes.js";

function parseHost(raw: string | undefined): string {
  const host = raw?.trim();
  return host ? host : "127.0.0.1";
}

// PORT stays authoritative when set (the desktop app passes an already-checked
// port); otherwise the server falls forward through the discovery range.
const RAW_PORT = process.env.PORT;
const REQUESTED_PORT = parseRequestedPort(RAW_PORT);
// Loopback by default so the API is never reachable from the network.
const HOST = parseHost(process.env.HOST);

const app = new Hono();

function stripPort(host: string | undefined): string | null {
  if (!host) return null;
  let name = host;
  if (name.startsWith("[")) {
    // IPv6 literal, possibly "[::1]:5000"
    const end = name.indexOf("]");
    if (end !== -1) name = name.slice(0, end + 1);
  } else {
    const colon = name.lastIndexOf(":");
    if (colon !== -1) name = name.slice(0, colon);
  }
  return name;
}

function isLoopbackHost(name: string): boolean {
  return name === "localhost" || name === "127.0.0.1" || name === "[::1]";
}

// Phones and other LAN devices (private ranges, mDNS names), plus Tailscale's
// CGNAT range (100.64/10) so the remote works from outside the LAN too. Never
// matches public domains, so DNS-rebinding attacks from the internet stay
// blocked.
function isPrivateLanHost(name: string): boolean {
  if (
    /^10\.\d+\.\d+\.\d+$/.test(name) ||
    /^192\.168\.\d+\.\d+$/.test(name) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(name)
  ) {
    return true;
  }
  // Tailscale assigns addresses in 100.64.0.0/10.
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/.test(name)) {
    return true;
  }
  if (name.endsWith(".local")) return true;
  // Single-label hostname (e.g. "mypc" on the LAN)
  if (!name.includes(".") && !name.includes(":")) return true;
  return false;
}

// DNS-rebinding defense: a rebound domain resolves to 127.0.0.1 but arrives
// with the attacker's Host header, so reject anything that is not loopback —
// unless remote control is enabled, which opens the door to LAN devices only
// (all data routes still require the token).
const hostCheck: MiddlewareHandler = async (c, next) => {
  const name = stripPort(c.req.header("host"));
  if (name === null || isLoopbackHost(name)) {
    await next();
    return;
  }
  if (getSettings().remoteEnabled && isPrivateLanHost(name)) {
    await next();
    return;
  }
  return c.json({ err: "forbidden host" }, 403);
};

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    const u = new URL(origin);
    if (
      u.protocol === "chrome-extension:" ||
      u.protocol === "moz-extension:" ||
      u.hostname === "localhost" ||
      u.hostname === "127.0.0.1"
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

app.use("*", hostCheck);

app.use(
  "*",
  cors({
    origin: (origin) => (isAllowedOrigin(origin) ? origin : null),
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Auth-Token"],
  }),
);

// Every route except the health probe, the remote-control page (static,
// token-free) and its pairing endpoint (validates the master token itself)
// requires the shared token. This keeps drive-by requests from web pages
// (which can send POSTs even under CORS's no-cors mode) from reaching any
// handler.
app.use("*", async (c, next) => {
  if (
    c.req.path === "/api/health" ||
    c.req.path === "/remote" ||
    c.req.path === "/remote/pair" ||
    c.req.path === "/remote/manifest.webmanifest" ||
    c.req.path === "/remote/icon-192.png" ||
    c.req.path === "/remote/icon-512.png" ||
    c.req.path === "/remote-sw.js"
  ) {
    return next();
  }
  return requireToken()(c, next);
});

app.route("/", routes);
app.get("/remote", (c) => {
  const nonce = randomBytes(16).toString("base64");
  return c.html(remotePageHtml(nonce), 200, {
    "Cache-Control": "no-store",
    "Content-Security-Policy": [
      "default-src 'none'",
      `script-src 'nonce-${nonce}'`,
      `style-src 'nonce-${nonce}'`,
      "connect-src 'self'",
      "img-src 'self' data: blob:",
      "manifest-src 'self'",
      "worker-src 'self'",
      "base-uri 'none'",
      "form-action 'none'",
    ].join("; "),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
});

app.get("/remote/manifest.webmanifest", (c) => {
  return c.body(
    JSON.stringify({
      name: "media-launcher remote",
      short_name: "media-launcher",
      description: "Control media-launcher from your phone",
      start_url: "/remote",
      scope: "/remote",
      display: "standalone",
      background_color: "#0e1013",
      theme_color: "#0e1013",
      icons: [
        {
          src: "/remote/icon-192.png",
          sizes: "192x192",
          type: "image/png",
          purpose: "any",
        },
        {
          src: "/remote/icon-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "any maskable",
        },
      ],
    }),
    200,
    {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "public, max-age=3600",
    },
  );
});

app.get("/remote/icon-192.png", (c) => {
  return c.body(Buffer.from(REMOTE_ICON_192_PNG, "base64"), 200, {
    "Content-Type": "image/png",
    "Cache-Control": "public, max-age=86400",
  });
});

app.get("/remote/icon-512.png", (c) => {
  return c.body(Buffer.from(REMOTE_ICON_512_PNG, "base64"), 200, {
    "Content-Type": "image/png",
    "Cache-Control": "public, max-age=86400",
  });
});

app.get("/remote-sw.js", (c) => {
  return c.body(REMOTE_SERVICE_WORKER, 200, {
    "Content-Type": "application/javascript; charset=utf-8",
    "Cache-Control": "no-cache",
  });
});

function isAddressInUse(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "EADDRINUSE";
}

/**
 * Bind one port. Resolves false when the port is taken and lets other listen
 * errors (permissions, bad host) reject. A server that never bound accepts no
 * connections, so it can be left to the garbage collector.
 */
function listenOnPort(port: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const server = serve({ fetch: app.fetch, port, hostname: HOST }, () => {
      settled = true;
      resolve(true);
    });
    server.on("error", (error) => {
      if (settled) {
        console.error("Server error:", error);
        return;
      }
      settled = true;
      if (isAddressInUse(error)) resolve(false);
      else reject(error);
    });
  });
}

/** Try each candidate in order and return the port that bound, or null. */
async function listen(ports: number[]): Promise<number | null> {
  for (let index = 0; index < ports.length; index += 1) {
    const port = ports[index];
    if (await listenOnPort(port)) return port;
    if (index < ports.length - 1) {
      console.warn(
        `Port ${port} is already in use; trying ${ports[index + 1]}.`,
      );
    }
  }
  return null;
}

async function main(): Promise<void> {
  try {
    initDatabase();
    initAuthToken(getDataDir());
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Failed to initialize server: ${message}`);
    process.exit(1);
  }

  if (RAW_PORT?.trim() && !REQUESTED_PORT.explicit) {
    console.warn(
      `Ignoring invalid PORT "${RAW_PORT}"; using the default range.`,
    );
  }

  const ports = REQUESTED_PORT.explicit
    ? [REQUESTED_PORT.port]
    : fallbackPorts();
  const port = await listen(ports);
  if (port === null) {
    console.error(
      REQUESTED_PORT.explicit
        ? `Port ${REQUESTED_PORT.port} is already in use. Unset PORT to pick a free port in ${DEFAULT_PORT}-${MAX_PORT}, or set PORT to a different one.`
        : `Ports ${DEFAULT_PORT}-${MAX_PORT} are all in use. Set PORT to a free port.`,
    );
    process.exit(1);
  }

  console.log(`Server listening on http://${HOST}:${port}\n`);
}

main().catch((error) => {
  console.error("Server failed to start:", error);
  process.exit(1);
});
