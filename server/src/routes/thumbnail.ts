import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Hono } from "hono";

const app = new Hono();

// The remote page's CSP keeps external images out, so it loads thumbnails
// through this token-protected proxy instead. Reject loopback/private targets
// to keep the proxy from being usable as an SSRF hop.
const THUMBNAIL_MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;

function isPrivateIPv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return true;
  }
  const [a, b, c] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );
}

function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isPrivateIPv4(address);
  if (version !== 6) return true;
  const lower = address.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  if (/^fe[89ab][0-9a-f]?:/.test(lower)) return true; // link-local fe80::/10
  if (/^f[cd][0-9a-f]{0,2}:/.test(lower)) return true; // unique local fc00::/7
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  return mapped ? isPrivateIPv4(mapped[1]) : false;
}

function blockedThumbnailHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  ) {
    return true;
  }
  if (host.includes(":")) return true; // IPv6 literal
  if (isIP(host) === 4) return isPrivateIPv4(host);
  // Numeric-looking non-IPs (127.1, 0177.0.0.1) can resolve to loopback, and
  // single-label hosts can be LAN names.
  if (/^[0-9.]+$/.test(host)) return true;
  if (!host.includes(".")) return true;
  return false;
}

/**
 * Parses a thumbnail URL and rejects hosts that are private, loopback or
 * link-local — including names that resolve to such addresses. Redirect
 * targets go through this again before they are followed.
 */
async function resolveThumbnailTarget(raw: string): Promise<URL | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (!host || blockedThumbnailHost(host)) return null;
  url.hostname = host;
  if (isIP(host) === 0) {
    try {
      const addresses = await lookup(host, { all: true, verbatim: true });
      if (addresses.length === 0) return null;
      if (addresses.some((entry) => isPrivateAddress(entry.address))) {
        return null;
      }
    } catch {
      return null;
    }
  }
  return url;
}

/** Fetches an image while validating every redirect hop manually. */
async function fetchThumbnail(target: URL): Promise<Response | null> {
  let current: URL | null = target;
  for (let hop = 0; hop <= MAX_REDIRECTS && current; hop += 1) {
    const res = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: { "User-Agent": "media-launcher" },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) return null;
      current = await resolveThumbnailTarget(
        new URL(location, current).toString(),
      );
      continue;
    }
    return res.ok ? res : null;
  }
  return null;
}

app.get("/thumbnail", async (c) => {
  const raw = c.req.query("url");
  const target = raw ? await resolveThumbnailTarget(raw) : null;
  if (!target) return c.json({ err: "invalid thumbnail url" }, 400);

  try {
    const res = await fetchThumbnail(target);
    if (!res) return c.json({ err: "thumbnail fetch failed" }, 502);

    const type = (res.headers.get("content-type") ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (!type.startsWith("image/")) {
      return c.json({ err: "not an image" }, 415);
    }
    const declared = Number(res.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > THUMBNAIL_MAX_BYTES) {
      return c.json({ err: "thumbnail too large" }, 413);
    }
    const body = await res.arrayBuffer();
    if (body.byteLength > THUMBNAIL_MAX_BYTES) {
      return c.json({ err: "thumbnail too large" }, 413);
    }
    return c.body(body, 200, {
      "Content-Type": type,
      "Content-Length": String(body.byteLength),
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    });
  } catch {
    return c.json({ err: "thumbnail fetch failed" }, 502);
  }
});

export default app;
