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
export const roadmapUpdated = "2026-11-29";

export const roadmapColumns: RoadmapColumn[] = [
  {
    status: "now",
    label: "Now",
    summary: "Being worked on right now.",
    items: [
      {
        title: "Watch Later refinements",
        tag: "Desktop",
        body: "Follow-up work from 1.2.0: fewer dead ends when a saved video is private, removed, or region-locked, and clearer failure messages in the Later tab and the remote.",
      },
      {
        title: "Broader in-page coverage",
        tag: "Extension",
        body: "In-page buttons only appear where a site exposes stable player markup. The next pass adds them to the remaining sites that currently rely on the popup and context menu.",
      },
    ],
  },
  {
    status: "next",
    label: "Next",
    summary: "Queued behind the current work.",
    items: [
      {
        title: "Chrome Web Store listing",
        tag: "Release",
        body: "The build is store-ready; publishing needs the store's one-time developer registration fee. Until then the ZIP stays the free install path.",
      },
      {
        title: "Per-site playback rules",
        tag: "Extension",
        body: "Remember resolution, codec, and audio-only preferences per host, so music sites open audio-only while video sites open at your maximum resolution.",
      },
      {
        title: "Playlist import into Watch Later",
        tag: "Server",
        body: "Paste a YouTube or Vimeo playlist and save every entry at once, keeping titles and thumbnails and collapsing duplicates against existing bookmarks.",
      },
    ],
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
