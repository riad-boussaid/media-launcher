import QRCode from "qrcode";
import {
  type JSX,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Toast } from "../components/Toast";
import type {
  AppUpdateInfo,
  DownloadItem,
  ProbeResult,
  Settings,
  ToolInfo,
  UpdateCheck,
} from "../lib/api";
import {
  cancelDownload,
  checkAppUpdate,
  checkPlayer,
  checkUpdate,
  deleteDownload,
  getAppUpdateState,
  getAutoUpdateYtDlp,
  getDownloads,
  getPlatform,
  getRemoteSessions,
  getRemoteUrls,
  getSettings,
  getToolChannels,
  getToolInfo,
  importTool,
  openDataFolder,
  openExternal,
  openLogsFolder,
  openToolsFolder,
  pickExecutable,
  probeServerUrl,
  type RemoteSessionInfo,
  type RemoteUrls,
  recheckDownloads,
  revealTool,
  revokeAllRemoteSessions,
  revokeRemoteSession,
  setAutoUpdateYtDlp,
  setSettings,
  setToolChannel,
  startDownload,
} from "../lib/api";
import { useToast } from "../lib/useToast";
import { useTheme } from "../theme-provider";

const PLAYERS = [
  { value: "mpv", label: "mpv" },
  { value: "iina", label: "IINA (macOS)" },
  { value: "potplayer", label: "PotPlayer" },
  { value: "custom", label: "Custom..." },
];

const HISTORY_LIMITS = [100, 200, 500, 1000];

const SPONSORBLOCK_CATEGORIES = [
  { value: "sponsor", label: "Sponsor" },
  { value: "selfpromo", label: "Unpaid/self promotion" },
  { value: "interaction", label: "Interaction reminder" },
  { value: "intro", label: "Intermission/intro" },
  { value: "outro", label: "Endcards/credits" },
  { value: "preview", label: "Preview/recap" },
  { value: "filler", label: "Filler tangent" },
  { value: "music_offtopic", label: "Non-music section" },
  { value: "poi_highlight", label: "Highlight" },
  { value: "chapter", label: "Chapter" },
];

const PLAYER_EXE: Record<string, (s: Settings) => string> = {
  mpv: () => "mpv",
  iina: () => "iina",
  potplayer: () => "PotPlayerMini64",
  custom: (s) => s.customPlayerPath || "mpv",
};

const UPDATE_CHECK_IDS = ["mpv", "yt-dlp", "ffmpeg", "potplayer"] as const;

const TOOL_NAMES: Record<string, string> = {
  mpv: "mpv",
  "yt-dlp": "yt-dlp",
  ffmpeg: "FFmpeg",
  potplayer: "PotPlayer",
};

const CHANNEL_OPTIONS: Record<string, { value: string; label: string }[]> = {
  "yt-dlp": [
    { value: "stable", label: "Stable" },
    { value: "nightly", label: "Nightly" },
    { value: "master", label: "Master" },
  ],
  mpv: [
    { value: "stable", label: "Stable" },
    { value: "nightly", label: "Nightly" },
  ],
  ffmpeg: [
    { value: "stable", label: "Stable" },
    { value: "nightly", label: "Nightly" },
  ],
  potplayer: [
    { value: "stable", label: "Stable" },
    { value: "beta", label: "Beta" },
  ],
};

function channelLabel(id: string, value: string): string {
  return (
    CHANNEL_OPTIONS[id]?.find((option) => option.value === value)?.label ??
    value
  );
}

function ChannelSelect({
  id,
  value,
  disabled,
  onChange,
}: {
  id: string;
  value: string;
  disabled?: boolean;
  onChange: (channel: string) => void;
}): JSX.Element | null {
  const options = CHANNEL_OPTIONS[id];
  if (!options) return null;
  return (
    <label className="inline-flex items-center gap-1.5 text-[11px] text-muted">
      <span className="text-[10px] font-medium uppercase tracking-[0.05em]">
        Channel
      </span>
      <select
        className="mini-select"
        value={value}
        disabled={disabled}
        aria-label={`${TOOL_NAMES[id] ?? id} update channel`}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function hasUpdateCheck(id: string): boolean {
  return (UPDATE_CHECK_IDS as readonly string[]).includes(id);
}

const GROUP_LABEL =
  "mt-4 mb-2 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted";

type SaveState = "idle" | "pending" | "saving" | "saved" | "error";

const SETTINGS_SECTIONS = [
  { id: "playback", label: "Playback" },
  { id: "appearance", label: "Theme" },
  { id: "remote", label: "Remote" },
  { id: "startup", label: "Startup" },
  { id: "downloads", label: "Tools" },
  { id: "about", label: "About" },
  { id: "advanced", label: "Advanced" },
];

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${
    units[unit]
  }`;
}

function versionLabel(id: string, version: string | null): string {
  if (!version) return "";
  return id === "yt-dlp" ? `v${version}` : version;
}

function RefreshIcon({
  className = "h-3.5 w-3.5",
}: {
  className?: string;
}): JSX.Element {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <polyline points="21 3 21 9 15 9" />
    </svg>
  );
}

function CheckIcon(): JSX.Element {
  return (
    <svg
      className="h-3 w-3"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function FolderIcon(): JSX.Element {
  return (
    <svg
      className="h-3.5 w-3.5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}

function ToolGlyph({ id }: { id: string }): JSX.Element {
  let glyph: ReactNode;
  if (id === "mpv") {
    glyph = (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M10 8.5l6 3.5-6 3.5z" />
      </>
    );
  } else if (id === "yt-dlp") {
    glyph = (
      <>
        <path d="M12 4v11" />
        <path d="M8 11l4 4 4-4" />
        <path d="M5 20h14" />
      </>
    );
  } else if (id === "ffmpeg") {
    glyph = <path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4" />;
  } else if (id === "sponsorblock") {
    glyph = (
      <>
        <path d="M5 6l6 6-6 6z" />
        <path d="M13 6l6 6-6 6z" />
      </>
    );
  } else {
    glyph = (
      <>
        <rect x="3" y="4" width="18" height="13" rx="2" />
        <path d="M10 8l4 2.5-4 2.5z" />
        <path d="M8 21h8" />
      </>
    );
  }
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {glyph}
    </svg>
  );
}

function Section({
  id,
  title,
  description,
  icon,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className="card mb-3 scroll-mt-20 overflow-hidden">
      <div className="flex items-start gap-2.5 border-b border-border px-4 py-3">
        <span className="grid h-7 w-7 flex-none place-items-center rounded-lg bg-accent/10 text-accent">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="m-0 text-[13px] font-semibold text-text">{title}</h2>
          {description && (
            <p className="mt-0.5 text-[11px] leading-snug text-muted">
              {description}
            </p>
          )}
        </div>
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: JSX.Element;
  children: ReactNode;
}) {
  return (
    <div className="mb-4 last:mb-0">
      <label className="field-label">{label}</label>
      {children}
      {hint && (
        <p className="text-[12px] text-muted mt-1.5 leading-snug">{hint}</p>
      )}
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-3 py-2 cursor-pointer">
      <span className="toggle">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="track" />
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-sm text-text">{label}</span>
        <span className="text-[12px] text-muted leading-snug">
          {description}
        </span>
      </span>
    </label>
  );
}

function SettingsSkeleton() {
  return (
    <div
      className="flex flex-col gap-4"
      role="status"
      aria-label="Loading settings"
    >
      {[0, 1, 2].map((index) => (
        <div key={index} className="card p-4 animate-pulse">
          <div className="h-2.5 w-24 rounded bg-elevated mb-4" />
          <div className="h-9 w-full rounded-lg bg-elevated/80 mb-2" />
          <div className="h-9 w-2/3 rounded-lg bg-elevated/60" />
        </div>
      ))}
    </div>
  );
}

export default function SettingsPage() {
  const [settings, setLocal] = useState<Settings | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [playerStatus, setPlayerStatus] = useState<
    "unknown" | "ok" | "missing"
  >("unknown");
  const [checking, setChecking] = useState(false);
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [toolInfo, setToolInfo] = useState<ToolInfo[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [autoUpdateYtDlp, setAutoUpdateState] = useState(true);
  const [checkingDownloads, setCheckingDownloads] = useState(false);
  const [copiedCommand, setCopiedCommand] = useState(false);
  const [appUpdate, setAppUpdate] = useState<AppUpdateInfo | null>(null);
  const [checkingAppUpdate, setCheckingAppUpdate] = useState(false);
  const [token, setToken] = useState("");
  const [copied, setCopied] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
  const [probing, setProbing] = useState(false);
  const [updateChecks, setUpdateChecks] = useState<
    Record<string, UpdateCheck | undefined>
  >({});
  const [checkingIds, setCheckingIds] = useState<Record<string, boolean>>({});
  const [toolChannels, setToolChannels] = useState<Record<string, string>>({});
  const [remoteUrls, setRemoteUrls] = useState<RemoteUrls | null>(null);
  const [qrLan, setQrLan] = useState<string | null>(null);
  const [qrTailscale, setQrTailscale] = useState<string | null>(null);
  const [sessions, setSessions] = useState<RemoteSessionInfo[]>([]);
  const [copiedTransport, setCopiedTransport] = useState<
    "lan" | "tailscale" | null
  >(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [pairTransport, setPairTransport] = useState<"lan" | "tailscale">(
    "lan",
  );
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [settingsError, setSettingsError] = useState(false);
  const { theme, setTheme } = useTheme();
  const { toast, showToast, hideToast, pauseToast, resumeToast } =
    useToast("toast-error");

  const loadedRef = useRef(false);
  const settingsRef = useRef<Settings | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadRemoteUrls = useCallback(
    async (fresh = false, isCancelled?: () => boolean): Promise<RemoteUrls> => {
      try {
        const urls = await getRemoteUrls(fresh);
        if (isCancelled?.()) return urls;
        const lanQr = urls.lan
          ? await QRCode.toDataURL(urls.lan, { margin: 1 })
          : null;
        const tailscaleQr = urls.tailscale
          ? await QRCode.toDataURL(urls.tailscale, { margin: 1 })
          : null;
        if (isCancelled?.()) return urls;
        setRemoteUrls(urls);
        setQrLan(lanQr);
        setQrTailscale(tailscaleQr);
        return urls;
      } catch {
        if (isCancelled?.()) {
          return { lan: null, tailscale: null, expiresAt: null };
        }
        const empty: RemoteUrls = {
          lan: null,
          tailscale: null,
          expiresAt: null,
        };
        setRemoteUrls(empty);
        setQrLan(null);
        setQrTailscale(null);
        return empty;
      }
    },
    [],
  );

  useEffect(() => {
    window.electronAPI.server.getToken().then((t) => setToken(t ?? ""));
  }, []);

  const verifyPlayer = useCallback(async (s: Settings) => {
    const exe = PLAYER_EXE[s.player]?.(s);
    if (!exe) return;
    setChecking(true);
    const ok = await checkPlayer(exe);
    setPlayerStatus(ok ? "ok" : "missing");
    setChecking(false);
  }, []);

  const flushSave = useCallback(
    async (next: Settings) => {
      setSaveState("saving");
      try {
        await setSettings(next);
        setSaveState("saved");
        setTimeout(
          () => setSaveState((s) => (s === "saved" ? "idle" : s)),
          1800,
        );
      } catch (err: unknown) {
        setSaveState("error");
        const message = err instanceof Error ? err.message : String(err);
        showToast(`Save failed: ${message}`);
      }
    },
    [showToast],
  );

  const scheduleSave = useCallback(
    (next: Settings) => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      setSaveState("pending");
      saveTimer.current = setTimeout(() => void flushSave(next), 600);
    },
    [flushSave],
  );

  const loadSettings = useCallback(() => {
    setSettingsError(false);
    getSettings()
      .then((s) => {
        settingsRef.current = s;
        setLocal(s);
        loadedRef.current = true;
        verifyPlayer(s);
      })
      .catch(() => setSettingsError(true));
    void getDownloads()
      .then(setDownloads)
      .catch(() => {});
  }, [verifyPlayer]);

  const refreshToolInfo = useCallback(async () => {
    try {
      setToolInfo(await getToolInfo());
    } catch {
      /* leave the last known versions */
    }
  }, []);

  const refreshUpdateCheck = useCallback(async (id: string) => {
    try {
      const result = await checkUpdate(id);
      setUpdateChecks((prev) => ({ ...prev, [result.id]: result }));
      return result;
    } catch {
      return null;
    }
  }, []);

  const refreshUpdateChecks = useCallback(
    async (ids: readonly string[] = UPDATE_CHECK_IDS) => {
      const results = await Promise.all(
        ids.map((id) => refreshUpdateCheck(id)),
      );
      return results.filter((result): result is UpdateCheck => result !== null);
    },
    [refreshUpdateCheck],
  );

  const handleCheckToolUpdate = useCallback(
    async (id: string) => {
      setCheckingIds((prev) => ({ ...prev, [id]: true }));
      try {
        const result = await refreshUpdateCheck(id);
        const name = TOOL_NAMES[id] ?? id;
        if (!result) {
          showToast(`Could not check ${name} for updates`);
          return;
        }
        if (result.source === null) {
          showToast(`No ${name} installation found`);
          return;
        }
        if (!result.latestVersion) {
          showToast(`Could not check ${name} for updates`);
          return;
        }
        if (result.updateAvailable) {
          showToast(`Update available: ${name}`, "toast-success");
        } else if (result.installedVersion) {
          showToast(`${name} is up to date`, "toast-success");
        } else {
          showToast(`Could not check ${name} for updates`);
        }
      } finally {
        setCheckingIds((prev) => ({ ...prev, [id]: false }));
      }
    },
    [refreshUpdateCheck, showToast],
  );

  useEffect(() => {
    loadSettings();
    void refreshToolInfo();
    void getAutoUpdateYtDlp()
      .then(setAutoUpdateState)
      .catch(() => {});
    void getToolChannels()
      .then(setToolChannels)
      .catch(() => {});
    void refreshUpdateChecks();
    void getAppUpdateState()
      .then((info) => {
        setAppUpdate(info);
        if (!info) {
          return checkAppUpdate().then(setAppUpdate);
        }
        return undefined;
      })
      .catch(() => {});
    // Flush a pending debounced save when leaving the page.
    return () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
        if (loadedRef.current && settingsRef.current) {
          void setSettings(settingsRef.current).catch(() => {});
        }
      }
    };
  }, [loadSettings, refreshToolInfo, refreshUpdateChecks]);

  const refreshDownloads = useCallback(async () => {
    setDownloads(await getDownloads());
  }, []);

  // Poll while something is downloading so the progress bars move.
  useEffect(() => {
    if (!downloads.some((d) => d.status === "downloading")) return;
    const t = setInterval(() => void refreshDownloads(), 1000);
    return () => clearInterval(t);
  }, [downloads, refreshDownloads]);

  // The remote pairing links (LAN + Tailscale) come from main; the embedded
  // server restarts briefly after the toggle, so poll a few times while on.
  useEffect(() => {
    if (!settings?.remoteEnabled) {
      setRemoteUrls(null);
      setQrLan(null);
      setQrTailscale(null);
      return;
    }
    let cancelled = false;
    let tries = 0;
    let quick: ReturnType<typeof setInterval> | null = null;
    const stopQuick = () => {
      if (quick) {
        clearInterval(quick);
        quick = null;
      }
    };
    const load = async () => {
      const urls = await loadRemoteUrls(false, () => cancelled);
      if (cancelled) return;
      // Stop the startup retry loop once the server has answered; each call
      // mints new one-time codes, so don't churn them unnecessarily.
      if (urls.lan || urls.tailscale) stopQuick();
    };
    void load();
    quick = setInterval(() => {
      tries += 1;
      if (tries > 6) {
        stopQuick();
        return;
      }
      void load();
    }, 1500);
    return () => {
      cancelled = true;
      stopQuick();
    };
  }, [settings?.remoteEnabled, loadRemoteUrls]);

  // Refresh the QR only when its codes are about to expire, so the displayed
  // code stays stable instead of changing every minute.
  useEffect(() => {
    const expiresAt = remoteUrls?.expiresAt;
    if (!expiresAt) return;
    const delay = Math.max(0, expiresAt - Date.now() + 500);
    const timer = setTimeout(() => void loadRemoteUrls(false), delay);
    return () => clearTimeout(timer);
  }, [remoteUrls?.expiresAt, loadRemoteUrls]);

  // Tick the one-time-code countdown while codes are displayed.
  useEffect(() => {
    if (!remoteUrls?.expiresAt) return;
    setNowTs(Date.now());
    const timer = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [remoteUrls?.expiresAt]);

  // Paired devices: keep the list live while the page is open (phones pair
  // and unpair independently of this page).
  useEffect(() => {
    if (!settings?.remoteEnabled) {
      setSessions([]);
      return;
    }
    let cancelled = false;
    const load = () => {
      void getRemoteSessions().then((list) => {
        if (!cancelled) setSessions(list);
      });
    };
    load();
    const t = setInterval(load, 3000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [settings?.remoteEnabled]);

  const handleRevokeSession = async (id: string) => {
    setSessions(await revokeRemoteSession(id));
  };

  const handleRevokeAllSessions = async () => {
    await revokeAllRemoteSessions();
    setSessions([]);
  };

  const pairBlock = (
    label: string,
    hint: string,
    url: string,
    qr: string,
    transport: "lan" | "tailscale",
  ) => {
    let pairingCode = "";
    try {
      pairingCode = new URL(url).searchParams.get("c") ?? "";
    } catch {
      pairingCode = "";
    }
    const remotePage = url.split("?")[0];
    return (
      <div className="flex flex-wrap items-start gap-3 mt-3 first:mt-2">
        {qr && (
          <img
            src={qr}
            alt={`${label} pairing QR code`}
            className="w-28 h-28 flex-shrink-0 rounded-lg border border-border bg-white p-1"
          />
        )}
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-[12px] text-text font-medium leading-snug m-0">
            {label}
          </p>
          <p className="text-[11px] text-muted leading-snug m-0">{hint}</p>
          {pairingCode && (
            <div className="mt-2">
              <div className="text-[10px] text-muted uppercase tracking-[0.06em] font-semibold mb-1">
                One-time code
              </div>
              <div className="flex items-center gap-2 rounded-md border border-border bg-background/40 px-2 py-1">
                <code className="min-w-0 flex-1 select-all font-mono text-[12px] tracking-[0.08em] text-accent break-all">
                  {pairingCode}
                </code>
                <button
                  type="button"
                  className="btn-ghost btn-sm flex-shrink-0"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(pairingCode);
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 2000);
                    } catch {
                      showToast("Copy failed — select the code manually");
                    }
                  }}
                >
                  {copiedCode ? "Copied" : "Copy code"}
                </button>
              </div>
            </div>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  setCopiedTransport(transport);
                  setTimeout(() => setCopiedTransport(null), 2000);
                } catch {
                  showToast("Copy failed — select the URL manually");
                }
              }}
            >
              {copiedTransport === transport ? "Copied" : "Copy link"}
            </button>
            <span className="min-w-0 truncate text-[11px] text-muted">
              {remotePage}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const handleDownload = async (id: string) => {
    // startDownload resolves only when the download finishes, so poll while it
    // runs to show the progress bar and Cancel button.
    const poll = setInterval(() => void refreshDownloads(), 500);
    const kick = setTimeout(() => void refreshDownloads(), 100);
    try {
      setDownloads(await startDownload(id));
      void refreshToolInfo();
      // Refresh the update badge (a fresh install may close the gap).
      void refreshUpdateCheck(id);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      showToast(`Download failed: ${message}`);
      void refreshDownloads();
    } finally {
      clearInterval(poll);
      clearTimeout(kick);
    }
  };

  const handleCancel = async (id: string) => {
    try {
      const cancelled = await cancelDownload(id);
      if (!cancelled) {
        showToast("Download is finishing up and can't be cancelled");
      }
      await refreshDownloads();
    } catch (err: unknown) {
      showToast(
        `Could not cancel: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDownload(id);
      setConfirmDelete(null);
      void refreshDownloads();
      void refreshToolInfo();
      void refreshUpdateCheck(id);
    } catch (err: unknown) {
      showToast(
        `Could not remove tool: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  };

  const handleRecheck = async () => {
    try {
      setDownloads(await recheckDownloads());
      await refreshToolInfo();
      showToast("Rechecked installed tools", "toast-success");
    } catch (err: unknown) {
      showToast(
        `Recheck failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const handleImport = async () => {
    try {
      const id = await importTool();
      if (!id) return;
      await refreshDownloads();
      await refreshToolInfo();
      showToast(`${id} imported`, "toast-success");
    } catch (err: unknown) {
      showToast(
        `Import failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const handleOpenFolder = async () => {
    try {
      await openToolsFolder();
    } catch (err: unknown) {
      showToast(
        `Could not open the tools folder: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  };

  const handleOpenLogs = async () => {
    try {
      await openLogsFolder();
    } catch (err: unknown) {
      showToast(
        `Could not open the logs folder: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  };

  const handleOpenData = async () => {
    try {
      await openDataFolder();
    } catch (err: unknown) {
      showToast(
        `Could not open the data folder: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  };

  const handleReveal = async (path: string) => {
    if (!(await revealTool(path))) {
      showToast("That tool file no longer exists");
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingDownloads(true);
    try {
      const results = await refreshUpdateChecks();
      const updatable = results.filter((result) => result.updateAvailable);
      const found = results.filter((result) => result.source !== null);
      const failed = found.filter((result) => !result.latestVersion);
      if (updatable.length > 0) {
        showToast(
          `Update available: ${updatable
            .map((result) => TOOL_NAMES[result.id] ?? result.id)
            .join(", ")}`,
          "toast-success",
        );
      } else if (failed.length > 0) {
        showToast("Could not check for updates");
      } else if (found.some((result) => result.installedVersion)) {
        showToast("Installed tools are up to date", "toast-success");
      } else {
        showToast("No mpv, yt-dlp, or FFmpeg installation found");
      }
    } catch {
      showToast("Could not check for updates");
    } finally {
      setCheckingDownloads(false);
    }
  };

  const handleApplyUpdate = async (id: string) => {
    const item = downloads.find((d) => d.id === id);
    if (item && !item.canDownload) {
      // Installers the app cannot run silently (PotPlayer) open their official
      // download in the browser instead.
      if (item.url) await openExternal(item.url);
      return;
    }
    await handleDownload(id);
  };

  const handleUpdateAll = async () => {
    const pending = UPDATE_CHECK_IDS.filter(
      (id) => updateChecks[id]?.updateAvailable,
    );
    if (pending.length === 0) {
      await handleCheckUpdates();
      return;
    }
    for (const id of pending) {
      await handleApplyUpdate(id);
    }
  };

  const handleChannelChange = async (id: string, channel: string) => {
    const name = TOOL_NAMES[id] ?? id;
    const label = channelLabel(id, channel);
    try {
      setToolChannels(await setToolChannel(id, channel));
      void refreshDownloads();
      const result = await refreshUpdateCheck(id);
      showToast(
        result?.updateAvailable
          ? `${name} update available on the ${label} channel`
          : `${name} channel set to ${label}`,
        "toast-success",
      );
    } catch (err: unknown) {
      showToast(
        `Could not change channel: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  };

  const handleAutoUpdate = async (enabled: boolean) => {
    setAutoUpdateState(enabled);
    try {
      setAutoUpdateState(await setAutoUpdateYtDlp(enabled));
    } catch {
      showToast("Could not save the auto-update setting");
    }
  };

  const handleCheckAppUpdate = async () => {
    setCheckingAppUpdate(true);
    try {
      const info = await checkAppUpdate();
      setAppUpdate(info);
      if (info.error) {
        showToast(`Update check failed: ${info.error}`);
      } else if (info.updateAvailable) {
        showToast(
          `Version ${info.latestVersion} is available`,
          "toast-success",
        );
      } else {
        showToast("media-launcher is up to date", "toast-success");
      }
    } catch {
      showToast("Could not check for updates");
    } finally {
      setCheckingAppUpdate(false);
    }
  };

  const copyInstallCommand = async (command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedCommand(true);
      setTimeout(() => setCopiedCommand(false), 1800);
    } catch {
      showToast("Copy failed — select the command manually");
    }
  };

  const platform = getPlatform();
  const infoById = new Map(toolInfo.map((info) => [info.id, info]));
  const downloadById = new Map(downloads.map((item) => [item.id, item]));
  const isReady = (item: DownloadItem) =>
    item.installed || item.systemAvailable;
  const pick = (ids: string[]) =>
    ids
      .map((id) => downloadById.get(id))
      .filter((item): item is DownloadItem => Boolean(item));

  const engine = pick(["mpv", "yt-dlp", "ffmpeg"]);
  const missingManual = engine.filter(
    (item) =>
      !isReady(item) &&
      !item.canDownload &&
      (item.id === "mpv" || item.id === "ffmpeg"),
  );
  const visibleEngine = engine.filter(
    (item) => !missingManual.some((missing) => missing.id === item.id),
  );
  const extras = pick(["sponsorblock"]);
  const sponsorblock = downloadById.get("sponsorblock");
  const sponsorblockReady = Boolean(sponsorblock && isReady(sponsorblock));
  const sponsorblockActive =
    sponsorblockReady && settings?.sponsorblockCategoriesOverride === true;
  const otherPlayers = pick(["iina", "potplayer"]).filter(
    (item) => item.platform !== null || isReady(item),
  );
  const installCommand =
    missingManual.length > 0
      ? `${
          platform === "darwin" ? "brew install" : "sudo apt install"
        } ${missingManual.map((item) => item.id).join(" ")}`
      : "";
  const portableBytes = toolInfo
    .filter((info) => info.source === "portable")
    .reduce((sum, info) => sum + (info.sizeBytes ?? 0), 0);
  const portableSize = formatBytes(portableBytes);
  const updatableIds = UPDATE_CHECK_IDS.filter(
    (id) => updateChecks[id]?.updateAvailable,
  );

  const renderDownload = (d: DownloadItem) => {
    const info = infoById.get(d.id);
    const check = updateChecks[d.id];
    const rowChecking = checkingIds[d.id] === true;
    const version = versionLabel(d.id, info?.version ?? null);
    const source =
      info?.source === "portable"
        ? "Portable"
        : info?.source === "system"
          ? "System"
          : null;
    const size = formatBytes(info?.sizeBytes ?? null) || d.size;
    const inUse =
      info?.source !== null &&
      info?.source !== undefined &&
      ((d.id === "mpv" && settings?.player === "mpv") ||
        (d.id === "iina" && settings?.player === "iina") ||
        (d.id === "potplayer" && settings?.player === "potplayer") ||
        d.id === "yt-dlp" ||
        d.id === "ffmpeg");
    const toolPath = info?.path ?? null;
    const verifiedAt = info?.verifiedAt ?? null;
    const imported = info?.imported ?? false;
    const platformSupported = d.platform !== null;
    const canCheck =
      hasUpdateCheck(d.id) &&
      platformSupported &&
      isReady(d) &&
      d.status !== "downloading";
    const channelValue = toolChannels[d.id];
    const showChannel = Boolean(
      CHANNEL_OPTIONS[d.id] && channelValue && platformSupported,
    );
    const progressPercent =
      d.progress !== null && d.progress >= 0
        ? Math.round(d.progress * 100)
        : null;

    let action: ReactNode;
    if (d.status === "downloading") {
      action = (
        <button
          type="button"
          className="btn-ghost btn-sm"
          onClick={() => void handleCancel(d.id)}
        >
          Cancel
        </button>
      );
    } else if (d.systemAvailable && !d.installed) {
      action = (
        <span className="whitespace-nowrap rounded-full bg-success/10 px-2 py-0.5 text-[10.5px] font-medium text-success">
          On system
        </span>
      );
    } else if (d.canDownload) {
      if (!d.installed) {
        action = (
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={() => void handleDownload(d.id)}
          >
            {d.status === "error" ? "Retry" : "Download"}
          </button>
        );
      } else if (confirmDelete === d.id) {
        action = (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="text-[11px] font-medium text-danger cursor-pointer hover:underline"
              onClick={() => void handleDelete(d.id)}
            >
              Remove
            </button>
            <button
              type="button"
              className="text-[11px] text-muted cursor-pointer hover:text-text"
              onClick={() => setConfirmDelete(null)}
            >
              Cancel
            </button>
          </div>
        );
      } else {
        action = (
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={() => setConfirmDelete(d.id)}
          >
            Remove
          </button>
        );
      }
    } else if (d.url) {
      action = (
        <button
          type="button"
          className="btn-ghost btn-sm"
          onClick={() => {
            if (d.url) void openExternal(d.url);
          }}
        >
          {d.id === "potplayer" ? "Download" : "Website"}
        </button>
      );
    } else if (d.installed) {
      action = (
        <span className="whitespace-nowrap text-[11.5px] text-success">
          Installed
        </span>
      );
    } else {
      action = (
        <span className="whitespace-nowrap text-[11px] text-muted">
          Install separately
        </span>
      );
    }

    return (
      <div
        key={d.id}
        className={`mb-2 rounded-xl border bg-surface p-3 transition-colors last:mb-0 ${
          check?.updateAvailable ? "border-warning/35" : "border-border"
        }`}
      >
        <div className="flex items-start gap-3">
          <span className="grid h-8 w-8 flex-none place-items-center rounded-lg bg-elevated text-accent">
            <ToolGlyph id={d.id} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <strong className="text-[13px] font-semibold text-text">
                {d.name}
              </strong>
              {version && (
                <span className="rounded-md bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-text-dim">
                  {version}
                </span>
              )}
              {inUse && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.05em] text-accent">
                  <span
                    className="h-1 w-1 rounded-full bg-accent"
                    aria-hidden="true"
                  />
                  In use
                </span>
              )}
              {imported && (
                <span className="rounded-full bg-elevated px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.05em] text-muted">
                  Imported
                </span>
              )}
            </div>
            <p className="mt-1 mb-0 text-[12px] leading-snug text-muted">
              {d.description}
            </p>
            {(source || size || showChannel || verifiedAt || canCheck) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-muted/85">
                {source && (
                  <span className="text-[10px] font-medium uppercase tracking-[0.05em] text-muted">
                    {source}
                  </span>
                )}
                {source && (size || showChannel || verifiedAt || canCheck) && (
                  <span className="text-muted/40" aria-hidden="true">
                    ·
                  </span>
                )}
                {size && <span>{size}</span>}
                {size && (showChannel || verifiedAt || canCheck) && (
                  <span className="text-muted/40" aria-hidden="true">
                    ·
                  </span>
                )}
                {showChannel && (
                  <ChannelSelect
                    id={d.id}
                    value={channelValue ?? ""}
                    disabled={d.status === "downloading"}
                    onChange={(channel) =>
                      void handleChannelChange(d.id, channel)
                    }
                  />
                )}
                {showChannel && (verifiedAt || canCheck) && (
                  <span className="text-muted/40" aria-hidden="true">
                    ·
                  </span>
                )}
                {verifiedAt && (
                  <span
                    className="inline-flex items-center gap-1 text-success"
                    title={`Checksum verified ${new Date(
                      verifiedAt,
                    ).toLocaleDateString()}`}
                  >
                    <CheckIcon />
                    Verified
                  </span>
                )}
                {verifiedAt && canCheck && (
                  <span className="text-muted/40" aria-hidden="true">
                    ·
                  </span>
                )}
                {canCheck && (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 p-0 text-[11px] text-muted cursor-pointer transition-colors hover:text-accent disabled:cursor-default disabled:opacity-60"
                    disabled={rowChecking}
                    onClick={() => void handleCheckToolUpdate(d.id)}
                  >
                    {rowChecking ? (
                      <span className="spinner h-3 w-3" aria-hidden="true" />
                    ) : (
                      <RefreshIcon className="h-3 w-3" />
                    )}
                    {rowChecking ? "Checking…" : "Check update"}
                  </button>
                )}
                {canCheck &&
                  check?.installedVersion &&
                  check.latestVersion &&
                  !check.updateAvailable && (
                    <>
                      <span className="text-muted/40" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-success">Up to date</span>
                    </>
                  )}
              </div>
            )}
            {check?.updateAvailable && d.status !== "downloading" && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/5 px-2.5 py-2">
                <div className="min-w-0">
                  <div className="text-[11px] leading-snug text-warning">
                    Update available:{" "}
                    {versionLabel(d.id, check.installedVersion)} →{" "}
                    {versionLabel(d.id, check.latestVersion)}
                  </div>
                  {check.source === "system" && (
                    <div className="mt-0.5 text-[10.5px] leading-snug text-muted">
                      {d.canDownload
                        ? "System install — download a portable copy to update from the app."
                        : "System install — open the official installer to update."}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="btn-primary btn-sm flex-none"
                  onClick={() => void handleApplyUpdate(d.id)}
                >
                  {!d.canDownload
                    ? "Download installer"
                    : check.source === "system"
                      ? "Download portable"
                      : "Update"}
                </button>
              </div>
            )}
            {d.status === "downloading" && (
              <div className="mt-2">
                <div className="mb-1 flex items-center justify-between text-[10.5px] text-accent">
                  <span className="font-medium">Downloading…</span>
                  <span className="tabular-nums">
                    {progressPercent !== null ? `${progressPercent}%` : "…"}
                  </span>
                </div>
                <div
                  className="progress-track"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progressPercent ?? undefined}
                  aria-valuetext={
                    progressPercent !== null
                      ? `${progressPercent}%`
                      : "Downloading"
                  }
                >
                  <div
                    className={`progress-fill ${
                      progressPercent === null ? "indeterminate" : ""
                    }`}
                    style={
                      progressPercent !== null
                        ? { width: `${progressPercent}%` }
                        : undefined
                    }
                  />
                </div>
              </div>
            )}
            {d.status === "error" && d.error && (
              <p
                className="mt-2 mb-0 break-words text-[11px] leading-snug text-danger"
                title={d.error}
              >
                {d.error}
              </p>
            )}
          </div>
          <div className="flex flex-none items-center gap-1 self-start">
            {toolPath && (
              <button
                type="button"
                className="flex h-7 w-7 items-center justify-center rounded-lg bg-transparent text-muted cursor-pointer transition-colors hover:bg-elevated hover:text-text"
                title="Show in folder"
                aria-label={`Show ${d.name} in folder`}
                onClick={() => void handleReveal(toolPath)}
              >
                <FolderIcon />
              </button>
            )}
            {action}
          </div>
        </div>
      </div>
    );
  };

  if (!settings) {
    return (
      <div className="pb-4">
        <div className="mb-3">
          <h1 className="text-[20px] font-semibold leading-tight tracking-[-0.01em] text-text">
            Settings
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Player, appearance, remote control, and tools.
          </p>
        </div>
        {settingsError ? (
          <div className="card p-6 text-center">
            <p className="text-sm font-medium text-text m-0">
              Couldn't load settings
            </p>
            <p className="text-xs text-muted mt-1.5 mb-0">
              The local server may still be starting.
            </p>
            <button
              type="button"
              className="btn-primary mt-4"
              onClick={loadSettings}
            >
              Retry
            </button>
          </div>
        ) : (
          <SettingsSkeleton />
        )}
      </div>
    );
  }

  const isHttpUrl = (value: string) => {
    try {
      const u = new URL(value);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch {
      return false;
    }
  };
  const urlInvalid =
    settings.serverUrl.trim() !== "" && !isHttpUrl(settings.serverUrl.trim());
  const codeRemainingMs = remoteUrls?.expiresAt
    ? Math.max(0, remoteUrls.expiresAt - nowTs)
    : null;
  const codeRemainingLabel =
    codeRemainingMs === null
      ? null
      : codeRemainingMs > 0
        ? `${Math.floor(codeRemainingMs / 60000)}:${String(
            Math.floor((codeRemainingMs % 60000) / 1000),
          ).padStart(2, "0")}`
        : "Expired";

  const lanPairReady = Boolean(remoteUrls?.lan && qrLan);
  const tailscalePairReady = Boolean(remoteUrls?.tailscale && qrTailscale);
  const activePairTransport: "lan" | "tailscale" =
    pairTransport === "tailscale" && tailscalePairReady
      ? "tailscale"
      : lanPairReady
        ? "lan"
        : "tailscale";
  const activePairUrl =
    activePairTransport === "lan" ? remoteUrls?.lan : remoteUrls?.tailscale;
  const activePairQr = activePairTransport === "lan" ? qrLan : qrTailscale;

  const handleProbe = async () => {
    setProbing(true);
    setProbeResult(null);
    setProbeResult(await probeServerUrl(settings.serverUrl));
    setProbing(false);
  };

  const handleBrowsePlayer = async () => {
    const path = await pickExecutable();
    if (!path) return;
    update({ player: "custom", customPlayerPath: path });
  };

  const update = (partial: Partial<Settings>) => {
    const next: Settings = {
      ...settings,
      ...partial,
      playerArgs: { ...settings.playerArgs, ...(partial.playerArgs || {}) },
    };
    settingsRef.current = next;
    setLocal(next);
    scheduleSave(next);
    if (partial.serverUrl !== undefined) setProbeResult(null);
    if (
      partial.player !== undefined ||
      partial.customPlayerPath !== undefined
    ) {
      void verifyPlayer(next);
    }
  };

  const copyToken = async () => {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast("Copy failed — select the token manually");
    }
  };

  const statusDot =
    checking || playerStatus === "unknown" ? (
      <span className="inline-block w-[7px] h-[7px] rounded-full bg-[var(--color-muted)] mr-1.5" />
    ) : playerStatus === "ok" ? (
      <span className="status-dot online inline-block mr-1.5" />
    ) : (
      <span className="status-dot offline inline-block mr-1.5" />
    );
  const statusText = checking
    ? "checking…"
    : playerStatus === "ok"
      ? "detected"
      : playerStatus === "missing"
        ? "not found on this system"
        : "";

  return (
    <div className="pb-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[20px] font-semibold leading-tight tracking-[-0.01em] text-text">
            Settings
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Player, appearance, remote control, and tools.
          </p>
        </div>
        {saveState !== "idle" && (
          <span
            className={`flex flex-shrink-0 items-center gap-1.5 text-[11px] ${
              saveState === "error" ? "text-danger" : "text-muted"
            }`}
          >
            {saveState === "pending" || saveState === "saving" ? (
              <>
                <span className="spinner" /> Saving…
              </>
            ) : saveState === "saved" ? (
              <>
                <span className="status-dot online" /> Saved
              </>
            ) : (
              "Not saved"
            )}
          </span>
        )}
      </div>

      <nav
        className="sticky top-0 z-10 -mx-4 mb-3 border-b border-border bg-base/95 px-4 py-2 backdrop-blur before:absolute before:-top-4 before:left-0 before:right-0 before:h-4 before:bg-base before:content-['']"
        aria-label="Settings sections"
      >
        <div className="flex flex-wrap gap-1.5">
          {SETTINGS_SECTIONS.map((section) => (
            <button
              key={section.id}
              type="button"
              className="rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] text-text-dim transition-colors hover:border-border-strong hover:text-text"
              onClick={() =>
                document
                  .getElementById(section.id)
                  ?.scrollIntoView({ behavior: "smooth", block: "start" })
              }
            >
              {section.label}
            </button>
          ))}
        </div>
      </nav>

      <Section
        id="playback"
        title="Playback"
        description="Choose the player, extra arguments, and resume behavior."
        icon={<PlaySectionIcon />}
      >
        <Field
          label="Media player"
          hint={
            statusText ? (
              <span
                className={
                  playerStatus === "missing" ? "text-warning" : "text-muted"
                }
              >
                {statusDot}
                {PLAYERS.find((p) => p.value === settings.player)?.label ||
                  settings.player}{" "}
                {statusText}
                {playerStatus === "missing" &&
                  settings.player === "mpv" &&
                  " — you can download a portable copy in Downloads below"}
              </span>
            ) : undefined
          }
        >
          <select
            className="input select"
            value={settings.player}
            onChange={(e) => update({ player: e.target.value })}
          >
            {PLAYERS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>

        {playerStatus === "missing" && (
          <div className="flex items-center justify-between gap-3 mb-3 -mt-1">
            <p className="text-[12px] text-warning leading-snug m-0">
              Player executable not found in PATH. Install it, download it
              below, or locate it manually.
            </p>
            {settings.player !== "custom" && (
              <button
                type="button"
                className="btn-ghost flex-shrink-0"
                onClick={() => void handleBrowsePlayer()}
              >
                Browse…
              </button>
            )}
          </div>
        )}

        {settings.player !== "custom" && (
          <Field
            label={`Extra arguments for ${
              PLAYERS.find((p) => p.value === settings.player)?.label ||
              settings.player
            }`}
          >
            <input
              type="text"
              value={settings.playerArgs[settings.player] || ""}
              onChange={(e) =>
                update({
                  playerArgs: {
                    ...settings.playerArgs,
                    [settings.player]: e.target.value,
                  },
                })
              }
              placeholder="e.g. --volume=50 --ytdl-format=best"
              className="input"
              spellCheck={false}
            />
          </Field>
        )}

        {settings.player === "custom" && (
          <>
            <Field label="Player executable path">
              <input
                type="text"
                value={settings.customPlayerPath}
                onChange={(e) => update({ customPlayerPath: e.target.value })}
                placeholder="e.g. C:\Players\myplayer.exe"
                className="input"
                spellCheck={false}
              />
            </Field>
            <Field
              label="Command arguments"
              hint={
                <>
                  Use <code className="text-accent">{`{url}`}</code> as a
                  placeholder for the video URL
                </>
              }
            >
              <input
                type="text"
                value={settings.customPlayerArgs}
                onChange={(e) => update({ customPlayerArgs: e.target.value })}
                placeholder="use {url} as placeholder, e.g. --play {url}"
                className="input"
                spellCheck={false}
              />
            </Field>
          </>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Default volume"
            hint={<span>Used when mpv starts a video (0–150).</span>}
          >
            <input
              type="number"
              min={0}
              max={150}
              step={1}
              value={settings.volume}
              onChange={(e) =>
                update({
                  volume: Math.max(
                    0,
                    Math.min(150, Math.round(Number(e.target.value) || 0)),
                  ),
                })
              }
              className="input"
            />
          </Field>
          <Field
            label="Default speed"
            hint={<span>Used when mpv starts a video (0.25×–4×).</span>}
          >
            <input
              type="number"
              min={0.25}
              max={4}
              step={0.05}
              value={settings.speed}
              onChange={(e) =>
                update({
                  speed: Math.max(
                    0.25,
                    Math.min(4, Number(e.target.value) || 1),
                  ),
                })
              }
              className="input"
            />
          </Field>
        </div>

        <Field
          label="Subtitle language"
          hint={
            <>
              Passed to mpv as <code>--sub-lang</code> (for example{" "}
              <code>en,eng</code>). Leave blank for the player default.
            </>
          }
        >
          <input
            type="text"
            value={settings.subLang}
            onChange={(e) => update({ subLang: e.target.value })}
            placeholder="en"
            className="input"
            spellCheck={false}
          />
        </Field>

        <ToggleRow
          label="Override SponsorBlock categories"
          description="Off leaves the installed script's own configuration untouched. On makes Media Launcher pass the categories below."
          checked={settings.sponsorblockCategoriesOverride}
          onChange={(checked) =>
            update({ sponsorblockCategoriesOverride: checked })
          }
        />

        <Field
          label="SponsorBlock categories"
          hint={
            !sponsorblockReady ? (
              <span className="text-warning">
                SponsorBlock is not installed — add the script in{" "}
                <strong>Tools</strong> to use these categories.
              </span>
            ) : settings.sponsorblockCategoriesOverride ? (
              <>
                Uncheck every category to disable it. Extra player arguments
                still override these.
              </>
            ) : (
              <>
                The script is using its own configuration. Turn on Override
                above to set categories here.
              </>
            )
          }
        >
          <div
            className={`grid gap-1.5 sm:grid-cols-2 ${
              sponsorblockActive ? "" : "pointer-events-none opacity-50"
            }`}
          >
            {SPONSORBLOCK_CATEGORIES.map(({ value, label }) => {
              const selected = settings.sponsorblockCategories
                .split(";")
                .includes(value);
              return (
                <label
                  key={value}
                  className="flex cursor-pointer items-center gap-2 text-[12px] text-text-dim"
                >
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 accent-accent"
                    checked={selected}
                    disabled={!sponsorblockActive}
                    onChange={(e) => {
                      const next = new Set(
                        settings.sponsorblockCategories
                          .split(";")
                          .filter(Boolean),
                      );
                      if (e.target.checked) next.add(value);
                      else next.delete(value);
                      update({
                        sponsorblockCategories: SPONSORBLOCK_CATEGORIES.filter(
                          (category) => next.has(category.value),
                        )
                          .map((category) => category.value)
                          .join(";"),
                      });
                    }}
                  />
                  {label}
                </label>
              );
            })}
          </div>
        </Field>

        <ToggleRow
          label="Resume where you left off"
          description="Continue partially watched videos from their last position."
          checked={settings.resumePlayback}
          onChange={(checked) => update({ resumePlayback: checked })}
        />
      </Section>

      <Section
        id="appearance"
        title="Appearance"
        description="Theme for the app window and interface."
        icon={<PaletteSectionIcon />}
      >
        <Field
          label="Theme"
          hint={<>System follows your OS light/dark setting.</>}
        >
          <div className="seg" role="radiogroup" aria-label="Theme">
            {(["light", "dark", "system"] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`seg-btn ${theme === t ? "active" : ""}`}
                onClick={() => setTheme(t)}
              >
                {t.charAt(0).toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
        </Field>
      </Section>

      <Section
        id="remote"
        title="Remote control"
        description="Pair a phone and control playback from your network."
        icon={<PhoneSectionIcon />}
      >
        <ToggleRow
          label="Allow devices on this network"
          description="Serve a mobile remote page on your LAN so phones can send URLs and control playback."
          checked={settings.remoteEnabled}
          onChange={(checked) => update({ remoteEnabled: checked })}
        />
        {settings.remoteEnabled && (
          <p className="text-[11px] text-muted leading-snug mt-2 mb-0">
            Use this on a trusted LAN or over Tailscale. The LAN page is plain
            HTTP; Tailscale encrypts the connection.
          </p>
        )}
        {settings.remoteEnabled && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-text-dim">
              One-time pairing
            </span>
            <div className="flex items-center gap-2">
              {codeRemainingLabel && (
                <span
                  className={`text-[11px] ${
                    codeRemainingMs === 0 ? "text-danger" : "text-muted"
                  }`}
                >
                  {codeRemainingMs === 0
                    ? "Expired — click New code"
                    : `Expires in ${codeRemainingLabel}`}
                </span>
              )}
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => void loadRemoteUrls(true)}
              >
                New code
              </button>
            </div>
          </div>
        )}
        {settings.remoteEnabled &&
          (remoteUrls && (remoteUrls.lan || remoteUrls.tailscale) ? (
            <>
              {lanPairReady && tailscalePairReady && (
                <div
                  className="seg mt-3"
                  role="radiogroup"
                  aria-label="Pairing connection"
                >
                  <button
                    type="button"
                    className={`seg-btn ${
                      activePairTransport === "lan" ? "active" : ""
                    }`}
                    onClick={() => {
                      setPairTransport("lan");
                      setCopiedCode(false);
                    }}
                  >
                    LAN
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${
                      activePairTransport === "tailscale" ? "active" : ""
                    }`}
                    onClick={() => {
                      setPairTransport("tailscale");
                      setCopiedCode(false);
                    }}
                  >
                    Tailscale
                  </button>
                </div>
              )}
              {activePairUrl &&
                activePairQr &&
                pairBlock(
                  activePairTransport === "lan"
                    ? "On this network"
                    : "Via Tailscale — works anywhere",
                  activePairTransport === "lan"
                    ? "Scan while your phone is on the same Wi-Fi, or enter the code."
                    : "Scan while signed in to Tailscale on the phone, or enter the code.",
                  activePairUrl,
                  activePairQr,
                  activePairTransport,
                )}
              {sessions.length > 0 && (
                <div className="mt-3 pt-3 border-t border-border">
                  <div className="flex items-center justify-between mb-1">
                    <div className="text-[11px] font-semibold text-text-dim">
                      Paired devices
                    </div>
                    <button
                      type="button"
                      className="text-[11px] text-danger hover:underline"
                      onClick={() => void handleRevokeAllSessions()}
                    >
                      Unpair all
                    </button>
                  </div>
                  {sessions.map((s) => (
                    <div key={s.id} className="flex items-center gap-2 py-1">
                      <span className="text-xs text-text flex-1 truncate">
                        {s.device}
                      </span>
                      <span className="text-[11px] text-muted flex-shrink-0">
                        seen{" "}
                        {new Date(s.lastSeen).toLocaleString(undefined, {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      <button
                        type="button"
                        className="text-[11px] text-danger hover:underline flex-shrink-0"
                        onClick={() => void handleRevokeSession(s.id)}
                      >
                        Revoke
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-muted leading-snug mt-2 mb-0">
                Can't scan? Copy the link to your phone, or open the remote page
                and enter the pairing code. The QR refreshes automatically when
                its one-time code is about to expire; codes last five minutes.
              </p>
            </>
          ) : (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-[12px] text-warning leading-snug m-0">
                No pairing link yet — check that the server is running and that
                Wi-Fi/Ethernet or Tailscale is connected.
              </p>
              <button
                type="button"
                className="btn-ghost btn-sm flex-shrink-0"
                onClick={() => void loadRemoteUrls(false)}
              >
                Retry
              </button>
            </div>
          ))}
      </Section>

      <Section
        id="startup"
        title="Startup"
        description="Launch and tray behavior."
        icon={<PowerSectionIcon />}
      >
        <ToggleRow
          label="Start on boot"
          description="Launch Media Launcher when you sign in to Windows."
          checked={settings.autoStart}
          onChange={(checked) => update({ autoStart: checked })}
        />
        <ToggleRow
          label="Start minimized to tray"
          description="Open silently in the tray instead of showing the window."
          checked={settings.startMinimized}
          onChange={(checked) => update({ startMinimized: checked })}
        />
      </Section>

      <Section
        id="downloads"
        title="Downloads"
        description="Portable tools and scripts with no admin rights required."
        icon={<DownloadSectionIcon />}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="m-0 text-[12px] leading-snug text-muted">
            Saved in the app's data folder and used ahead of system installs.
          </p>
          {portableSize && (
            <span className="flex-none whitespace-nowrap rounded-full border border-border bg-surface px-2 py-0.5 text-[10.5px] font-medium text-muted">
              {portableSize} portable
            </span>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-ghost btn-sm"
            disabled={checkingDownloads}
            onClick={() => void handleCheckUpdates()}
          >
            {checkingDownloads ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <RefreshIcon />
            )}
            {checkingDownloads ? "Checking…" : "Check updates"}
          </button>
          <div className="ml-auto flex items-center gap-3">
            <button
              type="button"
              className="p-0 text-[11px] font-medium text-text-dim cursor-pointer transition-colors hover:text-text"
              onClick={() => void handleImport()}
            >
              Import binary
            </button>
            <button
              type="button"
              className="p-0 text-[11px] font-medium text-text-dim cursor-pointer transition-colors hover:text-text"
              onClick={() => void handleOpenFolder()}
            >
              Open folder
            </button>
          </div>
        </div>

        {updatableIds.length > 0 && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2">
            <span className="flex min-w-0 items-center gap-2 text-[12px] font-medium text-warning">
              <span
                className="h-1.5 w-1.5 flex-none rounded-full bg-warning"
                aria-hidden="true"
              />
              <span className="truncate">
                {updatableIds.length === 1
                  ? `${TOOL_NAMES[updatableIds[0] ?? ""] ?? updatableIds[0]} update available`
                  : `${updatableIds.length} updates available`}
              </span>
            </span>
            <button
              type="button"
              className="btn-primary btn-sm flex-none"
              onClick={() => void handleUpdateAll()}
            >
              Update all
            </button>
          </div>
        )}

        <div className={GROUP_LABEL}>Playback engine</div>
        {visibleEngine.map(renderDownload)}

        {installCommand && (
          <div className="mt-2 rounded-xl border border-border bg-surface p-3">
            <div className="text-[11px] font-semibold text-text-dim">
              {platform === "darwin"
                ? "Install with Homebrew"
                : "Install with your package manager"}
            </div>
            <div className="mt-2 flex items-center gap-2 rounded-lg border border-border bg-base/50 px-2.5 py-1.5">
              <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-[11.5px] text-text-dim">
                {installCommand}
              </code>
              <button
                type="button"
                className="shrink-0 rounded-md border border-border px-2 py-1 text-[10.5px] text-muted transition-colors hover:border-border-strong hover:text-text"
                onClick={() => void copyInstallCommand(installCommand)}
              >
                {copiedCommand ? "Copied" : "Copy"}
              </button>
            </div>
            {platform === "linux" && (
              <p className="mt-1.5 mb-0 text-[10.5px] leading-snug text-muted">
                Debian/Ubuntu example — use your distribution's package manager.
              </p>
            )}
            <button
              type="button"
              className="mt-2 p-0 text-[11px] text-accent cursor-pointer hover:underline"
              onClick={() => void openExternal("https://mpv.io/installation/")}
            >
              Installation guide
            </button>
          </div>
        )}

        {extras.length > 0 && (
          <>
            <div className={GROUP_LABEL}>Extras</div>
            {extras.map(renderDownload)}
          </>
        )}

        {otherPlayers.length > 0 && (
          <>
            <div className={GROUP_LABEL}>Other players</div>
            {otherPlayers.map(renderDownload)}
          </>
        )}

        <div className="mt-4 border-t border-border pt-2">
          <ToggleRow
            label="Keep yt-dlp updated automatically"
            description="Checks at startup and updates the app's portable yt-dlp copy from the selected channel. System installs and manually imported copies are left alone."
            checked={autoUpdateYtDlp}
            onChange={(checked) => void handleAutoUpdate(checked)}
          />
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="text-[10.5px] text-muted">
              Already installed a tool elsewhere?
            </span>
            <button
              type="button"
              className="inline-flex items-center gap-1 p-0 text-[11px] text-muted cursor-pointer transition-colors hover:text-text"
              onClick={() => void handleRecheck()}
            >
              <RefreshIcon className="h-3 w-3" />
              Recheck tools
            </button>
          </div>
        </div>
      </Section>

      <Section
        id="about"
        title="About"
        description="Version and update status."
        icon={<InfoSectionIcon />}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-text">
              media-launcher
            </div>
            <div className="text-[11.5px] text-muted">
              Version {appUpdate?.currentVersion ?? "…"}
            </div>
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm flex-shrink-0"
            disabled={checkingAppUpdate}
            onClick={() => void handleCheckAppUpdate()}
          >
            {checkingAppUpdate ? "Checking…" : "Check for updates"}
          </button>
        </div>

        {appUpdate?.updateAvailable ? (
          <div className="mt-3 rounded-lg border border-accent/30 bg-accent/5 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-accent">
                  Version {appUpdate.latestVersion} is available
                </div>
                {appUpdate.publishedAt && (
                  <div className="text-[10.5px] text-muted">
                    Released{" "}
                    {new Date(appUpdate.publishedAt).toLocaleDateString()}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="btn-primary btn-sm flex-shrink-0"
                onClick={() => {
                  const url =
                    appUpdate.downloadUrl ?? appUpdate.releaseUrl ?? null;
                  if (url) void openExternal(url);
                }}
              >
                Download update
              </button>
            </div>
            {appUpdate.releaseUrl &&
              appUpdate.releaseUrl !== appUpdate.downloadUrl && (
                <button
                  type="button"
                  className="mt-2 p-0 text-[11px] text-accent cursor-pointer hover:underline"
                  onClick={() => {
                    if (appUpdate.releaseUrl) {
                      void openExternal(appUpdate.releaseUrl);
                    }
                  }}
                >
                  Release page
                </button>
              )}
            {appUpdate.notes && (
              <details className="mt-2">
                <summary className="text-[11px] text-muted cursor-pointer hover:text-text">
                  Release notes
                </summary>
                <p className="mt-1 mb-0 max-h-40 overflow-y-auto whitespace-pre-wrap text-[11px] leading-snug text-muted">
                  {appUpdate.notes}
                </p>
              </details>
            )}
          </div>
        ) : (
          <p className="mt-2 mb-0 text-[11.5px] leading-snug text-muted">
            {checkingAppUpdate
              ? "Checking for updates…"
              : appUpdate?.error
                ? "Could not check for updates."
                : appUpdate
                  ? "You're up to date."
                  : "Update status not checked yet."}
          </p>
        )}

        {appUpdate?.error && (
          <p className="mt-1.5 mb-0 text-[11px] leading-snug text-danger">
            {appUpdate.error}
          </p>
        )}
        {appUpdate?.checkedAt && (
          <p className="mt-2 mb-0 text-[10.5px] text-muted">
            Last checked {new Date(appUpdate.checkedAt).toLocaleString()}
          </p>
        )}
      </Section>

      <Section
        id="advanced"
        title="Advanced"
        description="Server URL and extension token — usually leave these as they are."
        icon={<WrenchSectionIcon />}
      >
        <Field
          label="Server URL"
          hint={
            urlInvalid ? (
              <span className="text-danger">Enter a valid http(s) URL</span>
            ) : probeResult ? (
              <span className={probeResult.ok ? "text-success" : "text-danger"}>
                {probeResult.ok
                  ? "Server reachable — it's a media-launcher instance"
                  : (probeResult.detail ?? "No response")}
              </span>
            ) : undefined
          }
        >
          <div className="flex gap-2">
            <input
              type="text"
              value={settings.serverUrl}
              onChange={(e) => update({ serverUrl: e.target.value })}
              placeholder="http://localhost:5000"
              className={`input font-mono text-[12px] ${
                urlInvalid ? "border-danger/60" : ""
              }`}
              spellCheck={false}
            />
            <button
              type="button"
              className="btn-ghost flex-shrink-0 disabled:opacity-40 disabled:pointer-events-none"
              disabled={probing || urlInvalid || !settings.serverUrl.trim()}
              onClick={() => void handleProbe()}
            >
              {probing ? "Testing…" : "Test"}
            </button>
          </div>
        </Field>
        <Field
          label="API token"
          hint={
            <>
              Paste this token in the browser extension options so it can talk
              to the server.
            </>
          }
        >
          <div className="relative">
            <input
              type={showToken ? "text" : "password"}
              readOnly
              value={token}
              className="input pr-[76px] font-mono text-[12px]"
              spellCheck={false}
            />
            <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex gap-1">
              <button
                type="button"
                className="action-btn"
                title={showToken ? "Hide token" : "Show token"}
                onClick={() => setShowToken((v) => !v)}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="15"
                  height="15"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  {showToken ? (
                    <>
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                      <path d="m1 1 22 22" />
                      <circle cx="12" cy="12" r="3" />
                    </>
                  ) : (
                    <>
                      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                      <circle cx="12" cy="12" r="3" />
                    </>
                  )}
                </svg>
              </button>
              <button
                type="button"
                className="action-btn"
                title="Copy token"
                onClick={() => void copyToken()}
              >
                {copied ? (
                  <span className="text-accent text-[12px] font-semibold">
                    Copied
                  </span>
                ) : (
                  <svg
                    viewBox="0 0 24 24"
                    width="15"
                    height="15"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                )}
              </button>
            </div>
          </div>
        </Field>
        <Field
          label="History size"
          hint={
            <span>
              Older entries are pruned automatically. Lowering this trims the
              list immediately.
            </span>
          }
        >
          <select
            className="input select"
            value={settings.historyLimit}
            onChange={(e) => update({ historyLimit: Number(e.target.value) })}
          >
            {[...new Set([...HISTORY_LIMITS, settings.historyLimit])]
              .sort((a, b) => a - b)
              .map((limit) => (
                <option key={limit} value={limit}>
                  {limit} entries
                </option>
              ))}
          </select>
        </Field>
        <Field
          label="Data"
          hint={
            <span>
              The server database, auth token and saved queue live in this
              folder.
            </span>
          }
        >
          <button
            type="button"
            className="btn-ghost"
            onClick={() => void handleOpenData()}
          >
            Open data folder
          </button>
        </Field>
        <Field
          label="Logs"
          hint={
            <span>
              Server output is written to <code>server.log</code>; the previous
              file is kept as <code>server.log.1</code> after rotation.
            </span>
          }
        >
          <button
            type="button"
            className="btn-ghost"
            onClick={() => void handleOpenLogs()}
          >
            Open logs folder
          </button>
        </Field>
      </Section>

      <Toast
        toast={toast}
        onDismiss={hideToast}
        onPause={pauseToast}
        onResume={resumeToast}
      />
    </div>
  );
}

function SectionGlyph({ children }: { children: ReactNode }): JSX.Element {
  return (
    <svg
      className="h-3.5 w-3.5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function PlaySectionIcon(): JSX.Element {
  return (
    <SectionGlyph>
      <polygon points="6 3 20 12 6 21 6 3" />
    </SectionGlyph>
  );
}

function PaletteSectionIcon(): JSX.Element {
  return (
    <SectionGlyph>
      <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
      <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
      <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
      <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
      <path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.4-.3-.4-.5-.9-.5-1.4 0-1.1.9-2 2-2h2.3c2.6 0 4.7-2.1 4.7-4.7C22 6.6 17.5 2 12 2Z" />
    </SectionGlyph>
  );
}

function PhoneSectionIcon(): JSX.Element {
  return (
    <SectionGlyph>
      <rect x="7" y="2" width="10" height="20" rx="2" />
      <path d="M12 18h.01" />
    </SectionGlyph>
  );
}

function PowerSectionIcon(): JSX.Element {
  return (
    <SectionGlyph>
      <path d="M18.36 6.64a9 9 0 1 1-12.73 0" />
      <line x1="12" y1="2" x2="12" y2="12" />
    </SectionGlyph>
  );
}

function DownloadSectionIcon(): JSX.Element {
  return (
    <SectionGlyph>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </SectionGlyph>
  );
}

function InfoSectionIcon(): JSX.Element {
  return (
    <SectionGlyph>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4M12 8h.01" />
    </SectionGlyph>
  );
}

function WrenchSectionIcon(): JSX.Element {
  return (
    <SectionGlyph>
      <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.3 2.3-2.1-2.1 2.4-2.2Z" />
    </SectionGlyph>
  );
}
