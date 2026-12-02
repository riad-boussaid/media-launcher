/**
 * Discovery range shared with the extension (extensions/shared/src/ports.ts)
 * and the standalone server (server/src/ports.ts). The embedded server stays
 * inside it so auto-discovery works, and falls forward when a port is taken
 * (macOS AirPlay Receiver commonly holds 5000). scripts/ports.test.ts fails if
 * the three copies drift.
 */
export const DEFAULT_PORT = 5000;
export const MAX_PORT = 5010;
