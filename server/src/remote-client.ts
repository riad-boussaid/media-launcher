import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

let cached: string | null = null;

/** The phone remote's client script, kept as a real JS file for tooling. */
export function remoteClientScript(): string {
  if (cached === null) {
    cached = readFileSync(join(here, "remote", "client.js"), "utf-8");
  }
  return cached;
}
