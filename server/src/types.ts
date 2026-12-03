export interface Settings {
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

export type SettingsUpdate = Partial<Settings>;

export interface HistoryEntry {
  id: string;
  url: string;
  title: string;
  thumbnail: string;
  timestamp: number;
  position: number;
  duration: number;
  completed: boolean;
  /** "live", "upcoming", "post_live", "was_live", "none", or "" if unknown. */
  liveStatus: string;
  isShort: boolean;
}

export interface WatchLaterEntry {
  id: string;
  url: string;
  title: string;
  thumbnail: string;
  addedAt: number;
  /** "live", "upcoming", "post_live", "was_live", "none", or "" if unknown. */
  liveStatus: string;
  isShort: boolean;
  /**
   * Why the video can no longer be fetched: "private", "members", "age",
   * "region", "removed", "unavailable", or "" when it is fine or unchecked.
   */
  availability: string;
  /** Badge text for `availability` ("" when there is nothing to show). */
  availabilityLabel?: string;
  /** Full explanation for the badge, e.g. for a tooltip. */
  availabilityMessage?: string;
  /** Source playlist for imported rows (null when saved on its own). */
  playlistId?: string | null;
  playlistTitle?: string | null;
  /** 1-based position in the source playlist. */
  playlistIndex?: number | null;
  /** Playback progress from history, when the URL has been played. */
  position?: number;
  duration?: number;
  completed?: boolean;
  lastPlayedAt?: number;
}

export interface RemoteSession {
  id: string;
  device: string;
  createdAt: number;
  lastSeen: number;
}
