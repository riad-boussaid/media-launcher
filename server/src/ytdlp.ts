import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

// Packaged apps launched from Finder inherit a minimal PATH, so Homebrew
// locations need to be checked explicitly.
const YT_DLP_COMMON =
  process.platform === "darwin"
    ? ["/opt/homebrew/bin/yt-dlp", "/usr/local/bin/yt-dlp"]
    : process.platform === "linux"
      ? ["/usr/bin/yt-dlp", "/usr/local/bin/yt-dlp"]
      : [];

export function findYtDlp(binDir: string): string {
  const name = process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
  if (binDir) {
    const local = join(binDir, name);
    if (existsSync(local)) return local;
  }
  for (const candidate of YT_DLP_COMMON) {
    if (existsSync(candidate)) return candidate;
  }
  return name;
}

export interface YtDlpResult {
  code: number | null;
  stdout: string;
  stderr: string;
  /** Set when the process could not be spawned at all. */
  error?: Error;
}

export interface YtDlpOptions {
  timeoutMs?: number;
  /** Keep only the last N characters of stderr (0 keeps everything). */
  maxStderr?: number;
  signal?: AbortSignal;
}

/** Runs yt-dlp and collects stdout/stderr; shared by metadata and playlists. */
export function runYtDlp(
  executable: string,
  args: string[],
  { timeoutMs = 15_000, maxStderr = 4000, signal }: YtDlpOptions = {},
): Promise<YtDlpResult> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    const proc = spawn(executable, args, {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: timeoutMs,
    });

    proc.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    proc.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      if (maxStderr > 0) stderr = stderr.slice(-maxStderr);
    });

    let settled = false;
    const finish = (result: YtDlpResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    proc.once("error", (error) => {
      finish({ code: null, stdout, stderr, error });
    });
    proc.once("close", (code) => {
      finish({ code, stdout, stderr });
    });

    if (signal) {
      const abort = () => proc.kill();
      if (signal.aborted) abort();
      else {
        signal.addEventListener("abort", abort, { once: true });
        proc.once("close", () => signal.removeEventListener("abort", abort));
      }
    }
  });
}
