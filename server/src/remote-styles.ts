import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

let cached: string | null = null;

/** The phone remote's stylesheet, kept as a real CSS file for tooling. */
export function remoteStyles(): string {
  if (cached === null) {
    cached = readFileSync(join(here, "remote", "styles.css"), "utf-8");
  }
  return cached;
}
