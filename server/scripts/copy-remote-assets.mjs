import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "src", "remote");
const target = join(root, "dist", "remote");

if (!existsSync(source)) {
  console.error(`Missing remote assets: ${source}`);
  process.exit(1);
}

// tsc only emits TypeScript, so the remote client's .js/.css files are copied
// next to the compiled modules for both dev (src) and built (dist) runs.
rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(source, target, { recursive: true });
console.log("Copied remote client assets to dist/remote.");
