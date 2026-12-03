/** Domain types shared by the desktop main process and renderer. */

export interface HistoryEntry {
  id: string;
  url: string;
  title: string;
  thumbnail: string;
  timestamp: number;
  position: number;
  duration?: number;
  completed?: boolean;
  liveStatus?: string;
  isShort?: boolean;
}

export interface WatchLaterEntry {
  id: string;
  url: string;
  title: string;
  thumbnail: string;
  addedAt: number;
  position?: number;
  duration?: number;
  completed?: boolean;
  lastPlayedAt?: number;
  liveStatus?: string;
  isShort?: boolean;
  /** Why the video can no longer be fetched ("" = fine or unchecked). */
  availability?: string;
  /** Badge text for `availability`, derived by the server. */
  availabilityLabel?: string;
  /** Source playlist for imported rows (null when saved on its own). */
  playlistId?: string | null;
  playlistTitle?: string | null;
  playlistIndex?: number | null;
  /** Full explanation for the badge, derived by the server. */
  availabilityMessage?: string;
}

export interface WatchLaterRefreshResult {
  status: "ok" | "unavailable" | "error";
  availability?: string;
  /** Why the refresh failed, ready to show in a toast ("" on success). */
  message: string;
  entries: WatchLaterEntry[];
}

export interface Settings {
  serverUrl: string;
  player: string;
  playerArgs: Record<string, string>;
  customPlayerPath: string;
  customPlayerArgs: string;
  binDir: string;
  volume: number;
  speed: number;
  subLang: string;
  historyLimit: number;
  sponsorblockCategories: string;
  sponsorblockCategoriesOverride: boolean;
  autoStart: boolean;
  startMinimized: boolean;
  resumePlayback: boolean;
  remoteEnabled: boolean;
}

export interface PlayerQueueEntry {
  index: number;
  url: string;
  title: string;
  thumbnail: string;
  liveStatus?: string;
  isShort?: boolean;
  source: "queue" | "playlist";
  playlistId: string | null;
  playlistTitle: string | null;
  playlistUrl: string | null;
  playlistTotal: number | null;
  playlistTruncated: boolean;
  playlistIndex: number | null;
}

export interface PlaybackError {
  url: string;
  title: string;
  playlistTitle: string | null;
  playlistIndex: number | null;
  message: string;
}

export interface SavedQueueEntry {
  url: string;
  title: string;
  thumbnail: string;
  source: "queue" | "playlist";
  playlistId: string | null;
  playlistTitle: string | null;
  playlistUrl: string | null;
  playlistTotal: number | null;
  playlistTruncated: boolean;
  playlistIndex: number | null;
}

export interface SavedQueue {
  savedAt: number;
  current: SavedQueueEntry | null;
  entries: SavedQueueEntry[];
}

export interface PlayerChapter {
  title: string;
  time: number;
}

export interface PlayerStatus {
  supported: boolean;
  alive: boolean;
  ipcReady: boolean;
  url: string | null;
  title: string;
  thumbnail: string;
  source: "queue" | "playlist" | null;
  playlistId: string | null;
  playlistTitle: string | null;
  playlistUrl: string | null;
  playlistTotal: number | null;
  playlistTruncated: boolean;
  playlistIndex: number | null;
  error: PlaybackError | null;
  position: number;
  duration: number;
  live: boolean;
  isShort: boolean;
  paused: boolean;
  queue: PlayerQueueEntry[];
  past: PlayerQueueEntry[];
  chapters: PlayerChapter[];
  chapter: number | null;
  volume: number;
  muted: boolean;
  speed: number;
  repeat: "off" | "one" | "all";
}
