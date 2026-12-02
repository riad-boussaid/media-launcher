// Roadmap content. Edit this file to change what the site publishes.
//
// Keep the columns honest: "Now" means work in progress, not a wish list. When
// an item ships, delete it here (the CHANGELOG is the record of what landed) and
// let the next item move up. The landing page shows the first few items of each
// column; /roadmap shows all of them.

export type RoadmapStatus = "now" | "next" | "later";

export interface RoadmapItem {
  title: string;
  body: string;
  /** Short area label shown beside the title, e.g. "Desktop". */
  tag: string;
}

export interface RoadmapColumn {
  status: RoadmapStatus;
  label: string;
  summary: string;
  items: RoadmapItem[];
}

/** ISO date of the last edit. Change it whenever the lists below change. */
export const roadmapUpdated = "2026-12-02";

export const roadmapColumns: RoadmapColumn[] = [
  {
    status: "now",
    label: "Now",
    summary: "Being worked on right now.",
    items: [
      {
        title: "1.3.0 release",
        tag: "Release",
        body: "Package the playlist import, per-site playback rules, in-page coverage, and Watch Later work, then submit the extension updates to Chrome, Edge, and Firefox.",
      },
    ],
  },
  {
    status: "next",
    label: "Next",
    summary: "Nothing queued yet; the next item moves up once 1.3.0 ships.",
    items: [],
  },
  {
    status: "later",
    label: "Later",
    summary: "Wanted, but not scheduled.",
    items: [
      {
        title: "Signed desktop builds",
        tag: "Release",
        body: "Code signing would remove the Gatekeeper prompt on macOS and the SmartScreen warning on Windows. Both need paid certificates, so unsigned builds stay the default for now.",
      },
      {
        title: "SponsorBlock category toggles",
        tag: "Desktop",
        body: "Choose which segment types are skipped — sponsor, intro, self-promo, and the rest — from Settings instead of editing the mpv script configuration by hand.",
      },
      {
        title: "Offline downloads",
        tag: "Desktop",
        body: "Download a queued video with the bundled yt-dlp and play it locally when the network is gone. The tools are already installed; the queue and history would need a local-file mode.",
      },
    ],
  },
];

/** "21 Nov 2026", formatted in UTC so the build is deterministic. */
export const roadmapUpdatedLabel = new Date(`${roadmapUpdated}T00:00:00Z`)
  .toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
  .replace(",", "");
