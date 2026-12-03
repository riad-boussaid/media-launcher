import { Hono } from "hono";

const app = new Hono();

// The remote page's CSP keeps external images out, so it loads thumbnails
// through this token-protected proxy instead. Reject loopback/private targets
// to keep the proxy from being usable as an SSRF hop.
const THUMBNAIL_MAX_BYTES = 5 * 1024 * 1024;

function blockedThumbnailHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local")) return true;
  if (host.includes(":")) return true; // IPv6 literal
  // Thumbnail CDNs use dotted names; single-label hosts can resolve to LAN
  // services or be decimal/hex forms of loopback addresses.
  if (!host.includes(".")) return true;
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!v4) return false;
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function thumbnailUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (blockedThumbnailHost(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

app.get("/thumbnail", async (c) => {
  const raw = c.req.query("url");
  const target = raw ? thumbnailUrl(raw) : null;
  if (!target) return c.json({ err: "invalid thumbnail url" }, 400);

  try {
    const res = await fetch(target, {
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
      headers: { "User-Agent": "media-launcher" },
    });
    if (!res.ok) return c.json({ err: "thumbnail fetch failed" }, 502);
    if (!thumbnailUrl(res.url)) {
      return c.json({ err: "invalid thumbnail redirect" }, 502);
    }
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
    });
  } catch {
    return c.json({ err: "thumbnail fetch failed" }, 502);
  }
});

export default app;
