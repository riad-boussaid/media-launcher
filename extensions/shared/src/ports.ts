/**
 * Ports the extension probes during discovery. The desktop app and the
 * standalone server fall forward across this range, so every server they can
 * start stays findable. scripts/ports.test.ts fails if the copies drift.
 */
export const DEFAULT_PORT = 5000;
export const MAX_PORT = 5010;
