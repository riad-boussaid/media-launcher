export const MAX_HEIGHTS = ["2160", "1440", "1080", "720", "480", "a"] as const;
export const CODECS = ["any", "h264", "vp9", "av1", "h265"] as const;

export interface SiteRule {
  maxHeight: string;
  codec: string;
}

/** Host → playback overrides. Keys are normalized hosts, e.g. `youtube.com`. */
export type SiteRules = Record<string, SiteRule>;

export function isMaxHeight(value: unknown): boolean {
  return (
    typeof value === "string" &&
    (MAX_HEIGHTS as readonly string[]).includes(value)
  );
}

export function isCodec(value: unknown): boolean {
  return (
    typeof value === "string" && (CODECS as readonly string[]).includes(value)
  );
}

export function isSiteRule(value: unknown): value is SiteRule {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const rule = value as Record<string, unknown>;
  return isMaxHeight(rule.maxHeight) && isCodec(rule.codec);
}

export function isSiteRules(value: unknown): value is SiteRules {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every(isSiteRule);
}

/**
 * A hostname in the shape rules are stored in: lowercase, no scheme, port,
 * path, or leading `www.`. Hosts without a dot are rejected because a rule
 * such as `localhost` or a single word would match too broadly.
 */
export function normalizeHost(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  let host: string;
  try {
    host = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`)
      .hostname;
  } catch {
    return "";
  }
  host = host.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("www.")) host = host.slice(4);
  return host.includes(".") ? host : "";
}

/**
 * Hosts to try when matching, most specific first. `music.youtube.com` tries
 * `music.youtube.com` then `youtube.com`; the bare public suffix is never
 * tried, so `youtube.com.example.net` cannot match a `youtube.com` rule.
 */
export function hostCandidates(hostname: string): string[] {
  const host = normalizeHost(hostname);
  if (!host) return [];
  const labels = host.split(".");
  const candidates: string[] = [];
  for (let i = 0; i <= labels.length - 2; i += 1) {
    candidates.push(labels.slice(i).join("."));
  }
  return candidates;
}

/**
 * The rule that applies to a URL, or null when none does. Keys are normalized
 * on read as well, so an imported or edited settings file with `www.` or
 * uppercase hosts still matches.
 */
export function findSiteRule(rules: SiteRules, url: string): SiteRule | null {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return null;
  }
  const candidates = hostCandidates(hostname);
  if (candidates.length === 0) return null;

  const byHost = new Map<string, SiteRule>();
  for (const [host, rule] of Object.entries(rules)) {
    const key = normalizeHost(host);
    // First rule wins when two spellings normalize to the same host.
    if (key && !byHost.has(key) && isSiteRule(rule)) byHost.set(key, rule);
  }

  for (const candidate of candidates) {
    const rule = byHost.get(candidate);
    if (rule) return rule;
  }
  return null;
}

/** Drops malformed rules and normalizes their keys; safe for untrusted JSON. */
export function sanitizeSiteRules(value: unknown): SiteRules {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  const rules: SiteRules = {};
  for (const [host, rule] of Object.entries(value)) {
    const key = normalizeHost(host);
    if (key && isSiteRule(rule) && !(key in rules)) {
      rules[key] = { maxHeight: rule.maxHeight, codec: rule.codec };
    }
  }
  return rules;
}
