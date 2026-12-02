import assert from "node:assert/strict";
import { test } from "node:test";
import {
  findSiteRule,
  hostCandidates,
  normalizeHost,
  sanitizeSiteRules,
} from "../extensions/shared/src/site-rules.ts";

test("normalizeHost accepts pasted URLs and bare hosts", () => {
  assert.equal(normalizeHost("https://www.YouTube.com:443/watch?v=x"), "youtube.com");
  assert.equal(normalizeHost("music.youtube.com"), "music.youtube.com");
  assert.equal(normalizeHost("  WWW.example.com.  "), "example.com");
  assert.equal(normalizeHost("localhost"), "");
  assert.equal(normalizeHost("not a host"), "");
  assert.equal(normalizeHost(""), "");
});

test("hostCandidates walks subdomains but never a bare public suffix", () => {
  assert.deepEqual(hostCandidates("a.b.example.com"), [
    "a.b.example.com",
    "b.example.com",
    "example.com",
  ]);
  assert.deepEqual(hostCandidates("youtube.com"), ["youtube.com"]);
  assert.deepEqual(hostCandidates("localhost"), []);
});

test("findSiteRule matches the host and its parent domains", () => {
  const rules = {
    "youtube.com": { maxHeight: "a", codec: "any" },
    "music.example.com": { maxHeight: "720", codec: "h264" },
  };
  assert.deepEqual(
    findSiteRule(rules, "https://music.youtube.com/watch?v=1"),
    rules["youtube.com"],
  );
  assert.deepEqual(
    findSiteRule(rules, "https://www.music.example.com/track"),
    rules["music.example.com"],
  );
  // The more specific rule wins.
  assert.deepEqual(
    findSiteRule(
      { ...rules, "music.example.com": { maxHeight: "480", codec: "vp9" } },
      "https://music.example.com/track",
    ),
    { maxHeight: "480", codec: "vp9" },
  );
});

test("findSiteRule does not match lookalike hosts untouched by the rule", () => {
  const rules = { "youtube.com": { maxHeight: "a", codec: "any" } };
  assert.equal(findSiteRule(rules, "https://youtube.com.evil.example/"), null);
  assert.equal(findSiteRule(rules, "https://notyoutube.com/"), null);
  assert.equal(findSiteRule(rules, "https://example.com/"), null);
  assert.equal(findSiteRule(rules, "not a url"), null);
});

test("findSiteRule ignores malformed rules and normalizes imported keys", () => {
  const rules = {
    "WWW.YouTube.com": { maxHeight: "1080", codec: "av1" },
    "example.com": { maxHeight: "9000", codec: "any" },
    "another.com": null,
  };
  assert.deepEqual(findSiteRule(rules, "https://youtube.com/watch?v=1"), {
    maxHeight: "1080",
    codec: "av1",
  });
  assert.equal(findSiteRule(rules, "https://example.com/"), null);
});

test("sanitizeSiteRules drops invalid entries and normalizes hosts", () => {
  assert.deepEqual(
    sanitizeSiteRules({
      "https://www.YouTube.com/watch?v=1": { maxHeight: "1080", codec: "h264" },
      "example.com": { maxHeight: "a", codec: "vp9" },
      "bad.com": { maxHeight: "1080" },
      "worse.com": "audio",
      "localhost": { maxHeight: "720", codec: "any" },
    }),
    {
      "youtube.com": { maxHeight: "1080", codec: "h264" },
      "example.com": { maxHeight: "a", codec: "vp9" },
    },
  );
  assert.deepEqual(sanitizeSiteRules(null), {});
  assert.deepEqual(sanitizeSiteRules([1, 2]), {});
});
