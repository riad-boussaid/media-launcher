// Why a saved video can no longer be fetched. yt-dlp exits non-zero for two
// very different reasons: the video is gone (worth remembering against the
// bookmark) or the check itself failed (missing binary, no network, timeout —
// worth forgetting immediately). Only the first kind becomes an availability
// reason; the second leaves whatever we knew alone.

export type AvailabilityReason =
  | ""
  | "private"
  | "members"
  | "age"
  | "region"
  | "removed"
  | "unavailable";

type KnownReason = Exclude<AvailabilityReason, "">;

/** Short label for badges. Kept narrow so rows stay scannable. */
const LABELS: Record<KnownReason, string> = {
  private: "Private",
  members: "Members only",
  age: "Sign-in required",
  region: "Region-locked",
  removed: "Removed",
  unavailable: "Unavailable",
};

/** What the user can actually do about it. */
const MESSAGES: Record<KnownReason, string> = {
  private:
    "This video is private. It only plays if the site is signed in to an account that can watch it.",
  members:
    "This video is members-only. It needs a paid membership on the site to play.",
  age: "This video needs a signed-in account to confirm your age.",
  region: "The uploader blocked this video in your country.",
  removed: "This video was removed by the uploader.",
  unavailable: "This video is no longer available.",
};

export function availabilityLabel(reason: AvailabilityReason | string): string {
  return LABELS[reason as KnownReason] ?? "";
}

export function availabilityMessage(
  reason: AvailabilityReason | string,
): string {
  return MESSAGES[reason as KnownReason] ?? "";
}

// Order matters: a region-blocked or members-only video also says "unavailable"
// in some yt-dlp versions, and "private video ... not available" would otherwise
// land on the generic bucket.
const PATTERNS: [RegExp, KnownReason][] = [
  [/private video|this video is private/, "private"],
  [/members-only|members only|join this channel|premium members/, "members"],
  [/confirm your age|age-restricted|inappropriate for some users/, "age"],
  [
    /not (?:made this video )?available in your country|not available in your country|blocked it in your country|geo-?restrict/,
    "region",
  ],
  [
    /removed by (?:the )?(?:uploader|user)|video has been removed|has been deleted|no longer available/,
    "removed",
  ],
  [
    /video unavailable|this video is not available|this video is unavailable|content is not available|unavailable/,
    "unavailable",
  ],
];

/**
 * Reads yt-dlp's stderr and names the content problem, if there is one.
 * Returns "" when the failure was environmental (or when there was none).
 */
export function classifyAvailability(stderr: string): AvailabilityReason {
  if (!stderr) return "";
  const lines = stderr.split(/\r?\n/).map((line) => line.trim());
  const errors = lines.filter((line) => /^error:/i.test(line));
  const text = (errors.length > 0 ? errors.join("\n") : stderr).toLowerCase();
  if (!text) return "";
  for (const [pattern, reason] of PATTERNS) {
    if (pattern.test(text)) return reason;
  }
  return "";
}
