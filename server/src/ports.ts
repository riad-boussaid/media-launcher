/**
 * Where the local API listens. The extension probes this range during
 * discovery, and both the desktop app and this server fall forward across it
 * when 5000 is taken (macOS AirPlay commonly owns 5000). The three copies of
 * the range — here, desktop/src/main/ports.ts and
 * extensions/shared/src/ports.ts — are kept equal by scripts/ports.test.ts.
 */
export const DEFAULT_PORT = 5000;
export const MAX_PORT = 5010;

/** Every port the server may try when PORT is not set explicitly. */
export function fallbackPorts(): number[] {
  return Array.from(
    { length: MAX_PORT - DEFAULT_PORT + 1 },
    (_, index) => DEFAULT_PORT + index,
  );
}

export interface RequestedPort {
  port: number;
  /**
   * An explicit PORT is authoritative: the desktop app spawns the server on a
   * port it already checked, so silently moving would leave it probing the
   * wrong port.
   */
  explicit: boolean;
}

/**
 * Read PORT. Unset or invalid values use the default range; a valid value is
 * used as-is.
 */
export function parseRequestedPort(raw: string | undefined): RequestedPort {
  const value = raw?.trim();
  if (!value) return { port: DEFAULT_PORT, explicit: false };
  const port = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { port: DEFAULT_PORT, explicit: false };
  }
  return { port, explicit: true };
}
