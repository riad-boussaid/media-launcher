import assert from "node:assert/strict";
import { test } from "node:test";
import {
  availabilityLabel,
  availabilityMessage,
  classifyAvailability,
} from "../server/src/availability.ts";

// Real yt-dlp stderr lines. The wording differs per extractor and version, so
// these lock in the ones the Later tab relies on to explain a dead row.
const cases: { stderr: string; expected: string }[] = [
  {
    stderr:
      "ERROR: [youtube] dQw4w9WgXcQ: Private video. Sign in if you've been granted access to this video",
    expected: "private",
  },
  {
    stderr: "ERROR: [vimeo] 76979871: Private video.",
    expected: "private",
  },
  {
    stderr:
      "ERROR: [youtube] dQw4w9WgXcQ: Video unavailable. This video has been removed by the uploader",
    expected: "removed",
  },
  {
    stderr: "ERROR: [youtube] dQw4w9WgXcQ: Video unavailable",
    expected: "unavailable",
  },
  {
    stderr:
      "ERROR: [youtube] dQw4w9WgXcQ: The uploader has not made this video available in your country",
    expected: "region",
  },
  {
    stderr:
      "ERROR: [youtube] dQw4w9WgXcQ: Join this channel to get access to members-only content like this video, and other exclusive perks.",
    expected: "members",
  },
  {
    stderr:
      "ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm your age. This video may be inappropriate for some users.",
    expected: "age",
  },
  {
    // Environmental, not content: nothing to remember against the row.
    stderr: "ERROR: Unable to download webpage: [Errno -3] Temporary failure in name resolution",
    expected: "",
  },
  {
    // yt-dlp missing entirely: spawn fails without any stderr.
    stderr: "",
    expected: "",
  },
  {
    // A warning mentioning an unrelated unavailable item must not mask the
    // real error line.
    stderr: [
      "WARNING: [youtube:tab] Incomplete data received. Retrying (1/3)",
      "WARNING: [youtube] Skipping unavailable playlist entry",
      "ERROR: [youtube] dQw4w9WgXcQ: Private video. Sign in if you've been granted access to this video",
    ].join("\n"),
    expected: "private",
  },
];

for (const { stderr, expected } of cases) {
  test(`classifies as ${expected || "(none)"}: ${stderr.slice(0, 60)}`, () => {
    assert.equal(classifyAvailability(stderr), expected);
  });
}

test("every reason has a label and a message", () => {
  for (const reason of [
    "private",
    "members",
    "age",
    "region",
    "removed",
    "unavailable",
  ]) {
    assert.ok(availabilityLabel(reason).length > 0, reason);
    assert.ok(availabilityMessage(reason).length > 20, reason);
  }
  assert.equal(availabilityLabel(""), "");
  assert.equal(availabilityMessage(""), "");
});
