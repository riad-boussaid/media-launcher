import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { chmod, copyFile, rename } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { app, dialog, net, shell } from "electron";
import { getSavedToolChannels } from "./store";

const BIN_DIR = join(app.getPath("userData"), "bin");

export interface DownloadItem {
  id: string;
  name: string;
  description: string;
  size: string;
  platform: "win32" | "darwin" | "linux" | null;
  url?: string;
  canDownload: boolean;
  installed: boolean;
  systemAvailable: boolean;
  status: "idle" | "downloading" | "done" | "error";
  /** 0..1 when the content length is known, -1 for indeterminate, null otherwise. */
  progress: number | null;
  error?: string;
}

export interface ToolInfo {
  id: string;
  /** Effective executable path the app would use. */
  path: string | null;
  source: "portable" | "system" | null;
  version: string | null;
  sizeBytes: number | null;
  /** Set when the portable copy came from a checksum-verified download. */
  verifiedAt: number | null;
  /** True when the user supplied the portable copy manually. */
  imported: boolean;
}

interface ChecksumSpec {
  /** Checksum list with "<sha256>  <fileName>" lines. */
  url: string;
  /** Asset name to look up inside the list (defaults to the download's basename). */
  fileName?: string;
}

interface ResolvedSource {
  url: string;
  extract?: string;
  checksum?: ChecksumSpec;
  /** Inline expected SHA-256 of the download (GitHub asset digest). */
  sha256?: string;
  /** Release identifier recorded with the install so updates can be checked. */
  version?: string;
  /** Channel the download came from. */
  channel?: string;
}

interface PlatformSource {
  /** Static URL for "link" entries (or a fallback for downloadable ones). */
  url?: string;
  /** Channel-dependent URL for "link" entries. */
  urlForChannel?: (channel: string) => string;
  type: "single" | "zip" | "link";
  extract?: string;
  checksum?: ChecksumSpec;
  /** Resolve URL/checksum/extract at download time for moving releases. */
  resolver?: (channel: string) => Promise<ResolvedSource>;
}

interface ToolChannelSpec {
  default: string;
  values: string[];
}

/** Release channels/build lines each tool can download and check against. */
export const TOOL_CHANNELS: Record<string, ToolChannelSpec> = {
  "yt-dlp": { default: "stable", values: ["stable", "nightly", "master"] },
  mpv: { default: "nightly", values: ["stable", "nightly"] },
  ffmpeg: { default: "nightly", values: ["stable", "nightly"] },
  potplayer: { default: "stable", values: ["stable", "beta"] },
};

export function isToolChannel(id: string, channel: string): boolean {
  return TOOL_CHANNELS[id]?.values.includes(channel) === true;
}

/** Effective channel for a tool (saved choice when valid, else default). */
export function getToolChannel(id: string): string {
  const spec = TOOL_CHANNELS[id];
  if (!spec) return "stable";
  const saved = getSavedToolChannels()[id];
  return saved && spec.values.includes(saved) ? saved : spec.default;
}

/** Effective channel map for every channel-aware tool. */
export function getToolChannels(): Record<string, string> {
  const channels: Record<string, string> = {};
  for (const id of Object.keys(TOOL_CHANNELS)) {
    channels[id] = getToolChannel(id);
  }
  return channels;
}

interface DownloadableDef {
  id: string;
  name: string;
  description: string;
  size: string;
  platformWin32: PlatformSource | null;
  platformDarwin: PlatformSource | null;
  platformLinux: PlatformSource | null;
}

const FFMPEG_CHECKSUM =
  "https://github.com/BtbN/FFmpeg-Builds/releases/latest/download/checksums.sha256";
const FFMPEG_WIN64_ASSET = "ffmpeg-master-latest-win64-gpl.zip";
const POTPLAYER_STABLE_URL =
  "https://t1.daumcdn.net/potplayer/PotPlayer/Version/Latest/PotPlayerSetup64.exe";
const POTPLAYER_BETA_URL =
  "https://t1.daumcdn.net/potplayer/beta/PotPlayerSetup64.exe";

const YT_DLP_REPOS: Record<string, string> = {
  stable: "yt-dlp/yt-dlp",
  nightly: "yt-dlp/yt-dlp-nightly-builds",
  master: "yt-dlp/yt-dlp-master-builds",
};

function ytDlpRepo(channel: string): string {
  return YT_DLP_REPOS[channel] ?? YT_DLP_REPOS.stable;
}

function resolveYtDlp(channel: string, exeName: string): ResolvedSource {
  const base = `https://github.com/${ytDlpRepo(channel)}/releases/latest/download`;
  return {
    url: `${base}/${exeName}`,
    checksum: { url: `${base}/SHA2-256SUMS`, fileName: exeName },
    channel,
  };
}

function potplayerSetupUrl(channel: string): string {
  return channel === "beta" ? POTPLAYER_BETA_URL : POTPLAYER_STABLE_URL;
}

interface GithubReleaseAsset {
  name: string;
  browser_download_url: string;
  updated_at?: string;
  digest?: string | null;
}

interface GithubRelease {
  tag_name?: string;
  published_at?: string;
  assets?: GithubReleaseAsset[];
}

async function fetchLatestRelease(
  repo: string,
  timeoutMs = 10000,
): Promise<GithubRelease> {
  const res = await net.fetch(
    `https://api.github.com/repos/${repo}/releases/latest`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "media-launcher",
      },
      signal: AbortSignal.timeout(timeoutMs),
    },
  );
  if (!res.ok) {
    throw new Error(
      `GitHub release lookup failed for ${repo}: HTTP ${res.status}`,
    );
  }
  return (await res.json()) as GithubRelease;
}

// zhongfly rotates mpv-winbuild releases daily and deletes old tags, so the
// asset URL, its archive layout and its checksum all resolve at download time
// from the release API instead of a pinned URL that rots (the old pinned
// release already 404s).
async function resolveMpvWinbuild(): Promise<ResolvedSource> {
  const release = await fetchLatestRelease("zhongfly/mpv-winbuild", 15000);
  const asset = release.assets?.find((a) =>
    /^mpv-x86_64-\d{8}-(?:git-)?[0-9a-f]+\.7z$/.test(a.name),
  );
  if (!asset) {
    throw new Error("No mpv-x86_64 asset in latest mpv-winbuild release");
  }
  const sha = release.assets?.find((a) => a.name === "sha256.txt");
  return {
    url: asset.browser_download_url,
    // The archive unpacks mpv.exe at its root.
    extract: "mpv.exe",
    checksum: sha
      ? { url: sha.browser_download_url, fileName: asset.name }
      : undefined,
    version: release.tag_name,
    channel: "nightly",
  };
}

// Official mpv releases ship a self-contained Windows zip whose digest is in
// the release API; mpv.exe sits at the archive root.
async function resolveMpvStable(): Promise<ResolvedSource> {
  const release = await fetchLatestRelease("mpv-player/mpv", 15000);
  const tag = release.tag_name;
  if (!tag) throw new Error("No tag on latest mpv release");
  const asset =
    release.assets?.find(
      (a) => a.name === `mpv-${tag}-x86_64-pc-windows-msvc.zip`,
    ) ??
    release.assets?.find((a) =>
      /^mpv-v.+?-x86_64-pc-windows-msvc\.zip$/.test(a.name),
    );
  if (!asset) throw new Error("No Windows x64 asset in latest mpv release");
  const digest = asset.digest
    ?.match(/^sha256:([0-9a-f]{64})$/i)?.[1]
    ?.toLowerCase();
  return {
    url: asset.browser_download_url,
    extract: "mpv.exe",
    ...(digest ? { sha256: digest } : {}),
    version: tag,
    channel: "stable",
  };
}

async function resolveMpv(channel: string): Promise<ResolvedSource> {
  return channel === "stable" ? resolveMpvStable() : resolveMpvWinbuild();
}

// BtbN republishes the "latest" tag as new builds land. Channel "nightly"
// tracks the master build; "stable" picks the newest stable branch listed
// (for example ffmpeg-n9.1-latest-win64-gpl-9.1.zip).
async function resolveFfmpegWin64(channel: string): Promise<ResolvedSource> {
  const release = await fetchLatestRelease("BtbN/FFmpeg-Builds", 15000);
  const stable = findFfmpegStableAsset(release.assets);
  const asset =
    channel === "stable"
      ? stable?.asset
      : release.assets?.find((a) => a.name === FFMPEG_WIN64_ASSET);
  if (!asset) {
    throw new Error(
      channel === "stable"
        ? "No stable FFmpeg build in latest FFmpeg-Builds release"
        : `No ${FFMPEG_WIN64_ASSET} asset in latest FFmpeg-Builds release`,
    );
  }
  const sums = release.assets?.find((a) => a.name === "checksums.sha256");
  const stem = asset.name.replace(/\.zip$/, "");
  return {
    url: asset.browser_download_url,
    extract: `${stem}/bin/ffmpeg.exe`,
    checksum: {
      url: sums?.browser_download_url ?? FFMPEG_CHECKSUM,
      fileName: asset.name,
    },
    version: asset.updated_at ?? release.published_at,
    channel,
  };
}

const DEFINITIONS: DownloadableDef[] = [
  {
    id: "yt-dlp",
    name: "yt-dlp",
    description:
      "Resolves video streams from YouTube and hundreds of other sites. Used for playback, titles, and thumbnails.",
    size: "~20 MB",
    platformWin32: {
      type: "single",
      resolver: (channel) =>
        Promise.resolve(resolveYtDlp(channel, "yt-dlp.exe")),
    },
    platformDarwin: {
      type: "single",
      resolver: (channel) => Promise.resolve(resolveYtDlp(channel, "yt-dlp")),
    },
    platformLinux: {
      type: "single",
      resolver: (channel) => Promise.resolve(resolveYtDlp(channel, "yt-dlp")),
    },
  },
  {
    id: "ffmpeg",
    name: "FFmpeg",
    description:
      "Merges video and audio streams and handles transcoding for yt-dlp.",
    size: "~200 MB",
    platformWin32: {
      url: "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip",
      type: "zip",
      extract: "ffmpeg-master-latest-win64-gpl/bin/ffmpeg.exe",
      checksum: {
        url: FFMPEG_CHECKSUM,
        fileName: FFMPEG_WIN64_ASSET,
      },
      resolver: resolveFfmpegWin64,
    },
    platformDarwin: null,
    platformLinux: null,
  },
  {
    id: "mpv",
    name: "mpv",
    description: "Lightweight media player used for playback.",
    size: "~35 MB",
    platformWin32: {
      url: "https://github.com/zhongfly/mpv-winbuild/releases/latest",
      type: "zip",
      resolver: resolveMpv,
    },
    platformDarwin: null,
    platformLinux: null,
  },
  {
    id: "iina",
    name: "IINA",
    description: "Modern media player for macOS.",
    size: "",
    platformWin32: null,
    platformDarwin: { url: "https://iina.io/", type: "link" },
    platformLinux: null,
  },
  {
    id: "potplayer",
    name: "PotPlayer",
    description: "Feature-rich media player for Windows.",
    size: "",
    platformWin32: {
      url: POTPLAYER_STABLE_URL,
      urlForChannel: potplayerSetupUrl,
      type: "link",
    },
    platformDarwin: null,
    platformLinux: null,
  },
  {
    id: "sponsorblock",
    name: "SponsorBlock",
    description:
      "Skips sponsor segments in YouTube videos via a lightweight mpv Lua script.",
    size: "~5 KB",
    platformWin32: {
      url: "https://codeberg.org/jouni/mpv_sponsorblock_minimal/raw/branch/master/sponsorblock_minimal.lua",
      type: "single",
    },
    platformDarwin: {
      url: "https://codeberg.org/jouni/mpv_sponsorblock_minimal/raw/branch/master/sponsorblock_minimal.lua",
      type: "single",
    },
    platformLinux: {
      url: "https://codeberg.org/jouni/mpv_sponsorblock_minimal/raw/branch/master/sponsorblock_minimal.lua",
      type: "single",
    },
  },
];

function ensureBinDir() {
  if (!existsSync(BIN_DIR)) mkdirSync(BIN_DIR, { recursive: true });
}

export function getBinDir(): string {
  ensureBinDir();
  return BIN_DIR;
}

export async function openToolsFolder(): Promise<void> {
  ensureBinDir();
  const error = await shell.openPath(BIN_DIR);
  if (error) throw new Error(error);
}

export function revealToolPath(path: string): boolean {
  if (!path || !existsSync(path)) return false;
  shell.showItemInFolder(path);
  return true;
}

function toolIdForFile(filePath: string): string | null {
  const name = basename(filePath).toLowerCase();
  if (/^mpv(\.exe)?$/.test(name)) return "mpv";
  if (/^yt-dlp(\.exe)?$/.test(name)) return "yt-dlp";
  if (/^ffmpeg(\.exe)?$/.test(name)) return "ffmpeg";
  if (/sponsorblock.*\.lua$/.test(name)) return "sponsorblock";
  return null;
}

/**
 * Copies a user-supplied mpv/yt-dlp/ffmpeg/SponsorBlock binary into the app's
 * tools folder. The file name determines the tool; arbitrary executables are
 * rejected.
 */
export async function importTool(): Promise<string | null> {
  const windows = process.platform === "win32";
  const picked = await dialog.showOpenDialog({
    title: "Import a playback tool",
    properties: ["openFile"],
    filters: [
      windows
        ? { name: "Playback tools", extensions: ["exe", "lua"] }
        : { name: "Playback tools", extensions: ["lua"] },
      { name: "All files", extensions: ["*"] },
    ],
  });
  if (picked.canceled || picked.filePaths.length === 0) return null;
  const sourcePath = picked.filePaths[0];
  const id = toolIdForFile(sourcePath);
  if (!id) {
    throw new Error(
      "Unsupported file name. Choose mpv, yt-dlp, ffmpeg, or a SponsorBlock .lua file.",
    );
  }
  const def = DEFINITIONS.find((item) => item.id === id);
  if (!def) throw new Error(`Unknown tool: ${id}`);

  ensureBinDir();
  const target = join(BIN_DIR, getSystemExeName(def));
  const normalize = (value: string) =>
    process.platform === "win32"
      ? resolve(value).toLowerCase()
      : resolve(value);
  const sameFile = normalize(sourcePath) === normalize(target);
  if (!sameFile && existsSync(target)) {
    const answer = await dialog.showMessageBox({
      type: "question",
      buttons: ["Replace", "Cancel"],
      defaultId: 0,
      cancelId: 1,
      message: `Replace the existing ${def.name} copy?`,
      detail: `The current file at ${target} will be overwritten.`,
    });
    if (answer.response !== 0) return null;
  }

  if (!sameFile) {
    await copyFile(sourcePath, target);
    if (process.platform !== "win32" && id !== "sponsorblock") {
      try {
        await chmod(target, 0o755);
      } catch {
        /* best-effort */
      }
    }
  }
  downloadState.set(id, "done");
  downloadErrors.delete(id);
  setToolMeta(id, { importedAt: Date.now() });
  return id;
}

const downloadState = new Map<string, DownloadItem["status"]>();
const downloadErrors = new Map<string, string>();
const downloadProgress = new Map<string, { received: number; total: number }>();
const activeDownloads = new Map<string, AbortController>();
const cancelledDownloads = new Set<string>();

async function fetchWithRedirect(
  url: string,
  signal: AbortSignal,
): Promise<Response> {
  const res = await net.fetch(url, { redirect: "follow", signal });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
  return res;
}

async function downloadFile(
  id: string,
  url: string,
  destPath: string,
  onProgress?: (received: number, total: number) => void,
): Promise<void> {
  const controller = new AbortController();
  activeDownloads.set(id, controller);
  const timer = setTimeout(() => controller.abort(), 10 * 60 * 1000);
  try {
    const res = await fetchWithRedirect(url, controller.signal);
    const total = parseInt(res.headers.get("content-length") || "0", 10);
    const reader = res.body?.getReader();
    if (!reader) {
      throw new Error("Response has no body");
    }
    const writer = createWriteStream(destPath);
    let received = 0;

    await new Promise<void>((resolve, reject) => {
      writer.on("error", reject);
      writer.on("finish", resolve);

      const pump = async () => {
        try {
          const { done, value } = await reader.read();
          if (done) {
            writer.end();
            return;
          }
          received += value.length;
          const ok = writer.write(value);
          if (!ok) {
            await new Promise<void>((r) => writer.once("drain", r));
          }
          if (onProgress) onProgress(received, total);
          void pump();
        } catch (err) {
          writer.destroy(err as Error);
          reject(err);
        }
      };
      void pump();
    });
  } finally {
    clearTimeout(timer);
    activeDownloads.delete(id);
  }
}

async function extractArchive(
  archivePath: string,
  destDir: string,
  binaryInside: string,
): Promise<void> {
  const targetName = binaryInside.split("/").pop();
  if (!targetName) throw new Error("Missing target name in extract path");
  const targetDest = join(destDir, targetName);
  const tmpDir = join(destDir, "__extract");

  if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });

  const is7z = /\.7z$/i.test(archivePath);

  if (process.platform === "win32") {
    // Windows 10+ ships bsdtar (tar.exe) which handles both zip and 7z.
    await new Promise<void>((resolve, reject) => {
      execFile(
        "tar",
        ["-xf", archivePath, "-C", tmpDir],
        { windowsHide: true },
        (err) => {
          if (err && !is7z) {
            // Fall back to PowerShell Expand-Archive for zips if tar fails.
            execFile(
              "powershell",
              [
                "-NoProfile",
                "-Command",
                `Expand-Archive -LiteralPath "${archivePath.replace(/"/g, '""')}" -DestinationPath "${tmpDir.replace(/"/g, '""')}" -Force`,
              ],
              { windowsHide: true },
              (psErr) => {
                if (psErr) return reject(psErr);
                resolve();
              },
            );
            return;
          }
          if (err) return reject(err);
          resolve();
        },
      );
    });
  } else {
    await new Promise<void>((resolve, reject) => {
      execFile("unzip", ["-o", archivePath, "-d", tmpDir], (err) => {
        if (err) return reject(err);
        resolve();
      });
    });
  }

  const extractedBinary = join(tmpDir, binaryInside);
  if (!existsSync(extractedBinary)) {
    rmSync(tmpDir, { recursive: true, force: true });
    throw new Error(`Extracted binary not found: ${binaryInside}`);
  }

  await rename(extractedBinary, targetDest);
  rmSync(tmpDir, { recursive: true, force: true });
}

function findChecksumInSums(sums: string, fileName: string): string | null {
  for (const line of sums.split("\n")) {
    const m = line.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
    if (!m) continue;
    if (m[2].trim() === fileName) return m[1].toLowerCase();
  }
  return null;
}

async function hashFileSha256(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest("hex");
}

async function verifyFileSha256(
  filePath: string,
  expected: string,
): Promise<void> {
  const actual = await hashFileSha256(filePath);
  const want = expected.toLowerCase();
  if (actual !== want) {
    throw new Error(`Checksum mismatch: expected ${want}, got ${actual}`);
  }
}

// Fail-closed: a download without a verifiable checksum is an error, not a
// warning — these binaries get executed.
async function verifyChecksum(
  filePath: string,
  spec: ChecksumSpec,
): Promise<void> {
  const res = await net.fetch(spec.url, {
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) {
    throw new Error(`Checksum list unavailable: HTTP ${res.status}`);
  }
  const fileName =
    spec.fileName ?? spec.url.split("?")[0].split("/").pop() ?? "";
  const expected = findChecksumInSums(await res.text(), fileName);
  if (!expected) {
    throw new Error(`No checksum entry for ${fileName}`);
  }
  const actual = await hashFileSha256(filePath);
  if (actual !== expected) {
    throw new Error(
      `Checksum mismatch for ${fileName}: expected ${expected}, got ${actual}`,
    );
  }
}

function getDefForPlatform(def: DownloadableDef): PlatformSource | null {
  const p = process.platform as keyof Pick<
    DownloadableDef,
    "platformWin32" | "platformDarwin" | "platformLinux"
  >;
  const key =
    `platform${p.charAt(0).toUpperCase() + p.slice(1)}` as keyof DownloadableDef;
  return (def[key] as PlatformSource | null) ?? null;
}

const COMMON_PATHS: Record<string, string[]> = {
  PotPlayerMini64: [
    "C:\\Program Files\\DAUM\\PotPlayer\\PotPlayerMini64.exe",
    "C:\\Program Files (x86)\\DAUM\\PotPlayer\\PotPlayerMini64.exe",
  ],
  "PotPlayerMini64.exe": [
    "C:\\Program Files\\DAUM\\PotPlayer\\PotPlayerMini64.exe",
    "C:\\Program Files (x86)\\DAUM\\PotPlayer\\PotPlayerMini64.exe",
  ],
  ffmpeg: [
    "C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe",
    "C:\\Program Files (x86)\\ffmpeg\\bin\\ffmpeg.exe",
    "/opt/homebrew/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
    "/usr/bin/ffmpeg",
  ],
  "ffmpeg.exe": [
    "C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe",
    "C:\\Program Files (x86)\\ffmpeg\\bin\\ffmpeg.exe",
  ],
  "yt-dlp": [
    "/opt/homebrew/bin/yt-dlp",
    "/usr/local/bin/yt-dlp",
    "/usr/bin/yt-dlp",
  ],
  iina: ["/Applications/IINA.app/Contents/MacOS/iina"],
  mpv: ["/opt/homebrew/bin/mpv", "/usr/local/bin/mpv", "/usr/bin/mpv"],
};

const SYSTEM_CACHE = new Map<string, string | null>();

function probeSystemPath(binName: string): Promise<string | null> {
  return new Promise((resolve) => {
    const cmd = process.platform === "win32" ? "where" : "which";
    execFile(cmd, [binName], (err, stdout) => {
      if (!err) {
        const first = stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .find(Boolean);
        if (first) return resolve(first);
      }
      const paths = COMMON_PATHS[binName];
      if (paths) {
        for (const p of paths) {
          if (existsSync(p)) return resolve(p);
        }
      }
      resolve(null);
    });
  });
}

async function getSystemPath(binName: string): Promise<string | null> {
  if (!SYSTEM_CACHE.has(binName)) {
    SYSTEM_CACHE.set(binName, await probeSystemPath(binName));
  }
  return SYSTEM_CACHE.get(binName) ?? null;
}

export async function checkSystemPath(binName: string): Promise<boolean> {
  return (await getSystemPath(binName)) !== null;
}

/** Lets the UI re-probe PATH after the user installs a tool externally. */
export function invalidateSystemCache(): void {
  SYSTEM_CACHE.clear();
  TOOL_INFO_CACHE.clear();
}

function getSystemExeName(def: DownloadableDef): string {
  const win = process.platform === "win32";
  if (def.id === "yt-dlp") return win ? "yt-dlp.exe" : "yt-dlp";
  if (def.id === "mpv") return win ? "mpv.exe" : "mpv";
  if (def.id === "ffmpeg") return win ? "ffmpeg.exe" : "ffmpeg";
  if (def.id === "iina") return "iina";
  if (def.id === "potplayer") return "PotPlayerMini64";
  if (def.id === "sponsorblock") return "sponsorblock.lua";
  return def.id;
}

const TOOL_INFO_CACHE = new Map<string, { at: number; info: ToolInfo }>();
const TOOL_INFO_TTL = 30_000;
const VERSIONED_TOOLS = new Set(["mpv", "yt-dlp", "ffmpeg", "potplayer"]);
const TOOL_META_PATH = join(BIN_DIR, ".tool-meta.json");

interface ToolMetaEntry {
  verifiedAt?: number;
  importedAt?: number;
  sourceUrl?: string;
  /** Release tag or build timestamp the installed copy came from. */
  sourceVersion?: string;
  /** Channel the installed copy was downloaded from. */
  sourceChannel?: string;
}
type ToolMeta = Record<string, ToolMetaEntry>;

function readToolMeta(): ToolMeta {
  if (!existsSync(TOOL_META_PATH)) return {};
  try {
    const parsed = JSON.parse(
      readFileSync(TOOL_META_PATH, "utf-8"),
    ) as ToolMeta;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeToolMeta(meta: ToolMeta): void {
  ensureBinDir();
  const temp = `${TOOL_META_PATH}.tmp`;
  try {
    writeFileSync(temp, JSON.stringify(meta), "utf-8");
    renameSync(temp, TOOL_META_PATH);
  } catch (err) {
    console.warn(
      `[download] could not save tool metadata: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    try {
      unlinkSync(temp);
    } catch {
      /* ignore */
    }
  }
  invalidateToolInfo();
}

function setToolMeta(id: string, entry: ToolMetaEntry | null): void {
  const meta = readToolMeta();
  if (entry) meta[id] = entry;
  else delete meta[id];
  writeToolMeta(meta);
}

function invalidateToolInfo(): void {
  TOOL_INFO_CACHE.clear();
}

function normalizePotPlayerVersion(raw: string): string {
  const value = raw.trim();
  // Uninstall entries use "26.10.21.0"; PotPlayer's own key uses "v261021".
  const dotted = value.match(/^(\d{2})\.(\d{1,2})\.(\d{1,2})(?:\.\d+)?$/);
  if (dotted) {
    return `v${dotted[1]}${dotted[2].padStart(2, "0")}${dotted[3].padStart(2, "0")}`;
  }
  return /^v/i.test(value) ? `v${value.slice(1)}` : `v${value}`;
}

function queryRegistryValue(key: string, name: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      "reg",
      ["query", key, "/v", name],
      { windowsHide: true, timeout: 5000 },
      (err, stdout) => {
        if (err) return resolve(null);
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const match = stdout.match(
          new RegExp(`^\\s*${escaped}\\s+REG_SZ\\s+(.+?)\\s*$`, "m"),
        );
        resolve(match ? match[1].trim() : null);
      },
    );
  });
}

/** Reads PotPlayer's installed version from its per-user or machine keys. */
async function readPotPlayerVersion(): Promise<string | null> {
  if (process.platform !== "win32") return null;
  const lookups: [string, string][] = [
    ["HKCU\\Software\\DAUM\\PotPlayer64", "ProgramVersion"],
    ["HKCU\\Software\\DAUM\\PotPlayer", "ProgramVersion"],
    ["HKLM\\SOFTWARE\\DAUM\\PotPlayer64", "ProgramVersion"],
    ["HKLM\\SOFTWARE\\WOW6432Node\\DAUM\\PotPlayer", "ProgramVersion"],
    [
      "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\PotPlayer64",
      "DisplayVersion",
    ],
    [
      "HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\PotPlayer",
      "DisplayVersion",
    ],
  ];
  for (const [key, name] of lookups) {
    const value = await queryRegistryValue(key, name);
    if (value) return normalizePotPlayerVersion(value);
  }
  return null;
}

function readToolVersion(id: string, path: string): Promise<string | null> {
  if (id === "potplayer") return readPotPlayerVersion();
  return new Promise((resolve) => {
    const args = id === "ffmpeg" ? ["-version"] : ["--version"];
    execFile(
      path,
      args,
      { windowsHide: true, timeout: 8000 },
      (err, stdout) => {
        if (err) return resolve(null);
        const line = stdout.split(/\r?\n/)[0]?.trim() ?? "";
        if (!line) return resolve(null);
        if (id === "mpv") {
          return resolve(line.match(/^mpv\s+(\S+)/)?.[1] ?? line);
        }
        if (id === "ffmpeg") {
          return resolve(line.match(/version\s+(\S+)/)?.[1] ?? line);
        }
        resolve(line);
      },
    );
  });
}

async function collectToolInfo(
  def: DownloadableDef,
  meta: ToolMeta,
): Promise<ToolInfo> {
  const exeName = getSystemExeName(def);
  const portable = join(BIN_DIR, exeName);
  let path: string | null = null;
  let source: ToolInfo["source"] = null;
  if (existsSync(portable)) {
    path = portable;
    source = "portable";
  } else {
    path = await getSystemPath(exeName);
    if (path) source = "system";
  }
  let sizeBytes: number | null = null;
  let modifiedAt: number | null = null;
  if (path) {
    try {
      const stat = statSync(path);
      sizeBytes = stat.size;
      modifiedAt = stat.mtimeMs;
    } catch {
      /* ignore */
    }
  }
  const version =
    path && VERSIONED_TOOLS.has(def.id)
      ? await readToolVersion(def.id, path)
      : null;
  const entry = source === "portable" ? meta[def.id] : undefined;
  // A file replaced outside the app invalidates the old checksum record.
  const verifiedAt =
    entry?.verifiedAt &&
    modifiedAt !== null &&
    modifiedAt <= entry.verifiedAt + 5000
      ? entry.verifiedAt
      : null;
  return {
    id: def.id,
    path,
    source,
    version,
    sizeBytes,
    verifiedAt,
    imported: Boolean(entry?.importedAt),
  };
}

/** Resolves the effective path, version, and size for each downloadable tool. */
export async function getToolInfo(force = false): Promise<ToolInfo[]> {
  ensureBinDir();
  const result: ToolInfo[] = [];
  const meta = readToolMeta();
  for (const def of DEFINITIONS) {
    const cached = TOOL_INFO_CACHE.get(def.id);
    if (!force && cached && Date.now() - cached.at < TOOL_INFO_TTL) {
      result.push(cached.info);
      continue;
    }
    const info = await collectToolInfo(def, meta);
    TOOL_INFO_CACHE.set(def.id, { at: Date.now(), info });
    result.push(info);
  }
  return result;
}

export async function listDownloads(): Promise<DownloadItem[]> {
  ensureBinDir();
  await Promise.all(
    DEFINITIONS.map(async (def) => {
      const name = getSystemExeName(def);
      await getSystemPath(name);
    }),
  );
  return DEFINITIONS.map((def) => {
    const platform = getDefForPlatform(def);
    const channel = getToolChannel(def.id);
    const exeName = getSystemExeName(def);
    const installed = existsSync(join(BIN_DIR, exeName));
    const systemAvailable = (SYSTEM_CACHE.get(exeName) ?? null) !== null;
    const status = downloadState.get(def.id) ?? (installed ? "done" : "idle");
    const prog = downloadProgress.get(def.id);
    const progress =
      status === "downloading"
        ? prog && prog.total > 0
          ? prog.received / prog.total
          : -1
        : null;
    return {
      id: def.id,
      name: def.name,
      description: def.description,
      size: def.size,
      platform: platform
        ? (process.platform as "win32" | "darwin" | "linux")
        : null,
      url: platform
        ? platform.urlForChannel
          ? platform.urlForChannel(channel)
          : platform.url
        : undefined,
      canDownload: platform?.type !== "link",
      installed,
      systemAvailable,
      status,
      progress,
      error: downloadErrors.get(def.id),
    };
  });
}

export async function startDownload(id: string): Promise<void> {
  const def = DEFINITIONS.find((d) => d.id === id);
  if (!def) throw new Error(`Unknown download: ${id}`);

  if (downloadState.get(id) === "downloading") {
    throw new Error(`Download ${id} already in progress`);
  }

  const platform = getDefForPlatform(def);
  if (!platform) throw new Error(`Not available on ${process.platform}`);

  ensureBinDir();
  const channel = getToolChannel(id);
  downloadState.set(id, "downloading");
  downloadErrors.delete(id);
  downloadProgress.delete(id);

  let tempPath = "";
  try {
    // Moving releases resolve their URL/checksum/extract at download time.
    const source: ResolvedSource = platform.resolver
      ? await platform.resolver(channel)
      : (platform as ResolvedSource);
    if (!source.url) throw new Error(`No download URL for ${id}`);

    // Derive the archive extension from the actual URL (the mpv artifact is a
    // .7z even though it's handled by the same zip extraction path).
    const urlName = source.url.split("?")[0].split("/").pop() ?? "";
    const urlExt = urlName.match(/\.[a-z0-9]+$/i)?.[0] ?? "";
    const ext =
      platform.type === "zip"
        ? urlExt || ".zip"
        : process.platform === "win32"
          ? ".exe"
          : "";
    tempPath = join(BIN_DIR, `.${id}${ext}`);

    console.log(`[download] ${id} → ${tempPath} (${source.url})`);
    await downloadFile(id, source.url, tempPath, (received, total) =>
      downloadProgress.set(id, { received, total }),
    );
    downloadProgress.delete(id);
    if (source.sha256) {
      await verifyFileSha256(tempPath, source.sha256);
      console.log(`[download] ${id} checksum verified`);
    } else if (source.checksum) {
      await verifyChecksum(tempPath, source.checksum);
      console.log(`[download] ${id} checksum verified`);
    }

    if (platform.type === "zip") {
      const extractPath = source.extract ?? platform.extract;
      if (!extractPath) throw new Error(`No extract path for ${id}`);
      const targetName = extractPath.split("/").pop();
      if (!targetName) throw new Error(`No target name for ${id}`);
      const targetDest = join(BIN_DIR, targetName);
      await extractArchive(tempPath, BIN_DIR, extractPath);
      if (existsSync(tempPath)) unlinkSync(tempPath);
      if (process.platform !== "win32") {
        try {
          await chmod(targetDest, 0o755);
        } catch {
          /* best-effort */
        }
      }
    } else {
      const targetName = getSystemExeName(def);
      const targetDest = join(BIN_DIR, targetName);
      if (tempPath !== targetDest) {
        await rename(tempPath, targetDest);
      }
      if (process.platform !== "win32") {
        try {
          await chmod(targetDest, 0o755);
        } catch {
          /* best-effort */
        }
      }
    }

    if (source.checksum || source.sha256) {
      setToolMeta(id, {
        verifiedAt: Date.now(),
        sourceUrl: source.url,
        ...(source.version ? { sourceVersion: source.version } : {}),
        ...((source.channel ?? channel)
          ? { sourceChannel: source.channel ?? channel }
          : {}),
      });
    } else {
      setToolMeta(id, null);
    }
    if (source.version) {
      // A release may have rolled over since the version cache was filled.
      const key = `${id}:${source.channel ?? channel}`;
      const cached = latestVersionCache.get(key)?.value;
      latestVersionCache.set(key, {
        value: { ...cached, version: source.version },
        at: Date.now(),
      });
    }
    downloadState.set(id, "done");
    invalidateToolInfo();
  } catch (err: unknown) {
    downloadProgress.delete(id);
    if (tempPath && existsSync(tempPath)) {
      try {
        unlinkSync(tempPath);
      } catch {
        /* best-effort cleanup */
      }
    }
    const cancelled = cancelledDownloads.has(id);
    cancelledDownloads.delete(id);
    if (cancelled) {
      downloadErrors.delete(id);
      downloadState.set(id, "idle");
      console.log(`[download] ${id} cancelled`);
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    downloadState.set(id, "error");
    downloadErrors.set(id, message);
    console.error(`[download] ${id} failed:`, message);
    throw err;
  }
}

/** Aborts an in-progress download; the partial file is removed by startDownload. */
export function cancelDownload(id: string): boolean {
  const controller = activeDownloads.get(id);
  if (!controller) return false;
  cancelledDownloads.add(id);
  controller.abort();
  return true;
}

export async function deleteDownload(id: string): Promise<void> {
  if (downloadState.get(id) === "downloading") {
    throw new Error(`Cannot delete ${id} while downloading`);
  }
  const candidates: string[] = [];

  if (id === "yt-dlp") {
    candidates.push(join(BIN_DIR, "yt-dlp"));
    candidates.push(join(BIN_DIR, "yt-dlp.exe"));
  } else if (id === "ffmpeg") {
    candidates.push(join(BIN_DIR, "ffmpeg"));
    candidates.push(join(BIN_DIR, "ffmpeg.exe"));
  } else if (id === "mpv") {
    candidates.push(join(BIN_DIR, "mpv"));
    candidates.push(join(BIN_DIR, "mpv.exe"));
  } else if (id === "sponsorblock") {
    candidates.push(join(BIN_DIR, "sponsorblock.lua"));
  }

  for (const p of candidates) {
    if (existsSync(p)) {
      try {
        unlinkSync(p);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(`Failed to remove ${p}: ${message}`);
      }
    }
  }
  // Clean up any leftover temp/extract artifacts (including names used by
  // older versions)
  for (const f of [
    "__extract",
    ".yt-dlp.zip",
    ".yt-dlp.exe",
    ".yt-dlp",
    ".ffmpeg.zip",
    ".mpv.zip",
    ".mpv.7z",
  ]) {
    const p = join(BIN_DIR, f);
    if (existsSync(p)) {
      try {
        rmSync(p, { recursive: true, force: true });
      } catch {
        /* best-effort */
      }
    }
  }
  downloadState.set(id, "idle");
  downloadErrors.delete(id);
  setToolMeta(id, null);
}

export interface UpdateCheck {
  id: string;
  /** Which copy was inspected: the app's portable copy or the system one. */
  source: "portable" | "system" | null;
  installedVersion: string | null;
  latestVersion: string | null;
  updateAvailable: boolean;
}

interface LatestToolVersion {
  version: string;
  /** Newest stable branch listed in BtbN's release, e.g. "9.1". */
  ffmpegStable?: string;
}

const latestVersionCache = new Map<
  string,
  { value: LatestToolVersion; at: number }
>();

function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function findFfmpegStableAsset(
  assets: GithubReleaseAsset[] | undefined,
): { asset: GithubReleaseAsset; version: string } | null {
  let best: { asset: GithubReleaseAsset; version: string } | null = null;
  for (const asset of assets ?? []) {
    const match = asset.name.match(
      /^ffmpeg-n(\d+(?:\.\d+)*)-latest-win64-gpl-\d+(?:\.\d+)*\.zip$/,
    );
    const version = match?.[1];
    if (!version) continue;
    if (!best || compareVersions(version, best.version) > 0) {
      best = { asset, version };
    }
  }
  return best;
}

function parseLeadingVersion(version: string | null): string | null {
  if (!version) return null;
  const match = version.match(/^v?n?(\d+(?:\.\d+)*)/i);
  return match ? match[1] : null;
}

/** PotPlayer date-codes releases in KST as YYMMDD (for example 261218). */
function potPlayerDateCode(ms: number): string {
  const kst = new Date(ms + 9 * 3600_000);
  return [
    String(kst.getUTCFullYear() % 100).padStart(2, "0"),
    String(kst.getUTCMonth() + 1).padStart(2, "0"),
    String(kst.getUTCDate()).padStart(2, "0"),
  ].join("");
}

/** Latest release identifier for a tool/channel, cached for an hour. */
async function getLatestToolVersion(
  id: string,
  channel: string,
): Promise<LatestToolVersion | null> {
  const key = `${id}:${channel}`;
  const cached = latestVersionCache.get(key);
  if (cached && Date.now() - cached.at < 3600_000) return cached.value;
  let value: LatestToolVersion | null = null;
  try {
    if (id === "yt-dlp") {
      const release = await fetchLatestRelease(ytDlpRepo(channel));
      if (release.tag_name) value = { version: release.tag_name };
    } else if (id === "mpv") {
      const release = await fetchLatestRelease(
        channel === "stable" ? "mpv-player/mpv" : "zhongfly/mpv-winbuild",
      );
      if (release.tag_name) value = { version: release.tag_name };
    } else if (id === "ffmpeg") {
      const release = await fetchLatestRelease("BtbN/FFmpeg-Builds");
      const stable = findFfmpegStableAsset(release.assets);
      const asset =
        channel === "stable"
          ? stable?.asset
          : release.assets?.find((a) => a.name === FFMPEG_WIN64_ASSET);
      const version = asset?.updated_at ?? release.published_at;
      if (version) {
        value = { version, ffmpegStable: stable?.version };
      }
    } else if (id === "potplayer") {
      if (channel === "beta") {
        const res = await net.fetch(POTPLAYER_BETA_URL, {
          method: "HEAD",
          headers: { "User-Agent": "media-launcher" },
          signal: AbortSignal.timeout(10000),
        });
        const lastModified = res.ok ? res.headers.get("last-modified") : null;
        const ms = lastModified ? Date.parse(lastModified) : Number.NaN;
        if (Number.isFinite(ms)) value = { version: potPlayerDateCode(ms) };
      } else {
        const res = await net.fetch(
          "https://t1.daumcdn.net/potplayer/PotPlayer/v4/Update2/UpdateEng.html",
          {
            headers: { "User-Agent": "media-launcher" },
            signal: AbortSignal.timeout(10000),
          },
        );
        if (res.ok) {
          const html = await res.text();
          const code = html.match(/\[(\d{6})\]/)?.[1];
          if (code) value = { version: code };
        }
      }
    }
  } catch {
    return null;
  }
  if (value) latestVersionCache.set(key, { value, at: Date.now() });
  return value;
}

/** Extracts the release tag from a GitHub release download URL. */
function tagFromReleaseUrl(url: string | undefined): string | null {
  if (!url) return null;
  const match = url.match(/\/releases\/download\/([^/]+)\//);
  return match ? decodeURIComponent(match[1]) : null;
}

/** "2026-12-21-af4a2cd749" → "2026-12-21 (af4a2cd)". */
function formatMpvVersion(tag: string): string {
  const match = tag.match(/^(\d{4}-\d{2}-\d{2})-([0-9a-f]{7})[0-9a-f]*$/);
  return match ? `${match[1]} (${match[2]})` : tag;
}

/** UTC "2026-12-21 13:57" for rolling builds identified by a timestamp. */
function formatBuildTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
}

function fileMtimeMs(path: string): number | null {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return null;
  }
}

export async function checkUpdate(id: string): Promise<UpdateCheck> {
  const empty: UpdateCheck = {
    id,
    source: null,
    installedVersion: null,
    latestVersion: null,
    updateAvailable: false,
  };
  const def = DEFINITIONS.find((d) => d.id === id);
  if (!def || !VERSIONED_TOOLS.has(id)) return empty;
  // mpv and FFmpeg only ship portable Windows builds; elsewhere they are
  // system-managed and left to the package manager.
  if (!getDefForPlatform(def)) return empty;
  const channel = getToolChannel(id);

  const exeName = getSystemExeName(def);
  const portablePath = join(BIN_DIR, exeName);
  let path: string;
  let source: "portable" | "system";
  if (existsSync(portablePath)) {
    path = portablePath;
    source = "portable";
  } else {
    const systemPath = await getSystemPath(exeName);
    if (!systemPath) return empty;
    path = systemPath;
    source = "system";
  }

  const latest = await getLatestToolVersion(id, channel);
  if (!latest) return { ...empty, source };
  const latestRaw = latest.version;
  const meta = source === "portable" ? readToolMeta()[id] : undefined;

  if (id === "yt-dlp") {
    const installed = await readToolVersion("yt-dlp", path);
    return {
      id,
      source,
      installedVersion: installed,
      latestVersion: latestRaw,
      updateAvailable: !!installed && installed !== latestRaw,
    };
  }

  if (id === "mpv") {
    if (channel === "stable") {
      const rawVersion = await readToolVersion("mpv", path);
      if (!rawVersion) {
        return { ...empty, source, latestVersion: latestRaw };
      }
      return {
        id,
        source,
        installedVersion: rawVersion,
        latestVersion: latestRaw,
        updateAvailable:
          rawVersion.replace(/^v/i, "") !== latestRaw.replace(/^v/i, ""),
      };
    }
    const stored = meta?.sourceVersion ?? tagFromReleaseUrl(meta?.sourceUrl);
    if (stored) {
      return {
        id,
        source,
        installedVersion: formatMpvVersion(stored),
        latestVersion: formatMpvVersion(latestRaw),
        updateAvailable: stored !== latestRaw,
      };
    }
    // System or manually supplied mpv has no recorded release tag; compare
    // the commit hash mpv prints in --version against the latest winbuild tag.
    const rawVersion = await readToolVersion("mpv", path);
    const installedHash = rawVersion?.match(/-g([0-9a-f]+)\b/)?.[1];
    const latestHash = latestRaw.match(/-([0-9a-f]+)$/)?.[1];
    if (!rawVersion || !installedHash || !latestHash) {
      return { ...empty, source, installedVersion: rawVersion };
    }
    return {
      id,
      source,
      installedVersion: rawVersion,
      latestVersion: formatMpvVersion(latestRaw),
      updateAvailable: installedHash.slice(0, 7) !== latestHash.slice(0, 7),
    };
  }

  if (id === "potplayer") {
    if (source !== "system") {
      return { ...empty, source, latestVersion: `v${latestRaw}` };
    }
    const installed = await readToolVersion("potplayer", path);
    const latestVersion = `v${latestRaw}`;
    if (!installed) {
      return { ...empty, source, latestVersion };
    }
    const installedCode = installed.match(/(\d{6})$/)?.[1] ?? null;
    return {
      id,
      source,
      installedVersion: installed,
      latestVersion,
      // PotPlayer's date-coded releases sort numerically (261021 < 261101).
      // Older semantic versions cannot be compared directly and are outdated.
      updateAvailable: installedCode
        ? Number(installedCode) < Number(latestRaw)
        : true,
    };
  }

  if (source === "system") {
    const installed = await readToolVersion("ffmpeg", path);
    if (!installed) return { ...empty, source };
    const installedSemver = parseLeadingVersion(installed);
    const latestMs = Date.parse(latestRaw);
    if (channel === "stable") {
      if (installedSemver && latest.ffmpegStable) {
        return {
          id,
          source,
          installedVersion: installed,
          latestVersion: latest.ffmpegStable,
          updateAvailable:
            compareVersions(installedSemver, latest.ffmpegStable) < 0,
        };
      }
      if (!installedSemver) {
        // A nightly-only build does not satisfy the Stable channel.
        const latestLabel =
          latest.ffmpegStable ??
          (Number.isFinite(latestMs) ? formatBuildTime(latestMs) : null);
        return {
          id,
          source,
          installedVersion: installed,
          latestVersion: latestLabel,
          updateAvailable: true,
        };
      }
    } else if (installedSemver) {
      // A numbered release build does not satisfy the Nightly channel.
      if (!Number.isFinite(latestMs)) {
        return { ...empty, source, installedVersion: installed };
      }
      return {
        id,
        source,
        installedVersion: installed,
        latestVersion: formatBuildTime(latestMs),
        updateAvailable: true,
      };
    }
    // Same-channel nightly builds have no comparable number; fall back to the
    // binary's timestamp against the newest published build.
    const installedMs = fileMtimeMs(path);
    if (!Number.isFinite(latestMs) || installedMs === null) {
      return { ...empty, source, installedVersion: installed };
    }
    return {
      id,
      source,
      installedVersion: installed,
      latestVersion: formatBuildTime(latestMs),
      updateAvailable: latestMs > installedMs + 5 * 60_000,
    };
  }

  // Portable FFmpeg copies are rolling builds; compare build timestamps and
  // the channel they came from.
  const recorded = meta?.sourceVersion;
  const recordedMs = recorded ? Date.parse(recorded) : Number.NaN;
  const recordedValid = Number.isFinite(recordedMs);
  const installedMs = recordedValid
    ? recordedMs
    : (meta?.verifiedAt ?? fileMtimeMs(path));
  const latestMs = Date.parse(latestRaw);
  if (!Number.isFinite(latestMs)) return empty;
  const channelChanged =
    meta?.sourceChannel !== undefined && meta.sourceChannel !== channel;
  const installedLabel = await readToolVersion("ffmpeg", path);
  const latestLabel =
    channel === "stable" && latest.ffmpegStable
      ? latest.ffmpegStable
      : formatBuildTime(latestMs);
  return {
    id,
    source,
    installedVersion:
      installedLabel ??
      (installedMs !== null && installedMs > 0
        ? formatBuildTime(installedMs)
        : null),
    latestVersion: latestLabel,
    updateAvailable:
      installedMs !== null &&
      installedMs > 0 &&
      (channelChanged ||
        (recordedValid
          ? installedMs !== latestMs
          : latestMs > installedMs + 5 * 60_000)),
  };
}

let autoUpdateRunning = false;

/**
 * Updates the portable yt-dlp copy when a newer release exists. Run at startup
 * and periodically; system-installed copies are left to the OS/package
 * manager.
 */
export async function autoUpdateYtDlp(): Promise<boolean> {
  if (autoUpdateRunning) return false;
  const exeName = process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
  if (!existsSync(join(BIN_DIR, exeName))) return false;
  // Never overwrite a binary the user supplied manually; manual updates still
  // work from the Downloads section.
  if (readToolMeta()["yt-dlp"]?.importedAt) return false;
  autoUpdateRunning = true;
  try {
    const update = await checkUpdate("yt-dlp");
    if (!update.updateAvailable) return false;
    console.log(
      `[download] auto-updating yt-dlp ${update.installedVersion} → ${update.latestVersion}`,
    );
    await startDownload("yt-dlp");
    return true;
  } finally {
    autoUpdateRunning = false;
  }
}
