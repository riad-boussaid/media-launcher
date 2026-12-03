import assert from "node:assert/strict";
import { test } from "node:test";
import { runYtDlp } from "../server/src/ytdlp.ts";

const node = process.execPath;

test("collects stdout and stderr", async () => {
  const result = await runYtDlp(node, [
    "-e",
    "process.stdout.write('out'); process.stderr.write('err')",
  ]);
  assert.equal(result.code, 0);
  assert.equal(result.stdout, "out");
  assert.equal(result.stderr, "err");
  assert.equal(result.error, undefined);
});

test("reports a non-zero exit code", async () => {
  const result = await runYtDlp(node, [
    "-e",
    "process.stderr.write('boom'); process.exit(3)",
  ]);
  assert.equal(result.code, 3);
  assert.match(result.stderr, /boom/);
});

test("keeps only the tail of stderr when capped", async () => {
  const result = await runYtDlp(
    node,
    ["-e", "process.stderr.write('a'.repeat(100) + 'TAIL')"],
    { maxStderr: 8 },
  );
  assert.equal(result.stderr, "aaaaTAIL");
});

test("surfaces spawn failures", async () => {
  const result = await runYtDlp("definitely-not-a-real-binary-xyz", [
    "--version",
  ]);
  assert.equal(result.code, null);
  assert.ok(result.error instanceof Error);
});
