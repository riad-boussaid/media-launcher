import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_PORT as DESKTOP_DEFAULT_PORT,
  MAX_PORT as DESKTOP_MAX_PORT,
} from "../desktop/src/main/ports.ts";
import {
  DEFAULT_PORT as EXTENSION_DEFAULT_PORT,
  MAX_PORT as EXTENSION_MAX_PORT,
} from "../extensions/shared/src/ports.ts";
import {
  DEFAULT_PORT as SERVER_DEFAULT_PORT,
  MAX_PORT as SERVER_MAX_PORT,
  fallbackPorts,
  parseRequestedPort,
} from "../server/src/ports.ts";

test("the server, desktop and extension share one discovery range", () => {
  assert.equal(SERVER_DEFAULT_PORT, EXTENSION_DEFAULT_PORT);
  assert.equal(SERVER_MAX_PORT, EXTENSION_MAX_PORT);
  assert.equal(DESKTOP_DEFAULT_PORT, EXTENSION_DEFAULT_PORT);
  assert.equal(DESKTOP_MAX_PORT, EXTENSION_MAX_PORT);
});

test("the fallback range is exactly the discovery ports", () => {
  assert.deepEqual(fallbackPorts(), [
    5000, 5001, 5002, 5003, 5004, 5005, 5006, 5007, 5008, 5009, 5010,
  ]);
});

test("PORT is authoritative only when it is valid", () => {
  assert.deepEqual(parseRequestedPort(undefined), {
    port: 5000,
    explicit: false,
  });
  assert.deepEqual(parseRequestedPort("  "), { port: 5000, explicit: false });
  assert.deepEqual(parseRequestedPort("abc"), { port: 5000, explicit: false });
  // Number() would read this as 5000; PORT is decimal, not JavaScript syntax.
  assert.deepEqual(parseRequestedPort("0x1388"), {
    port: 5000,
    explicit: false,
  });
  assert.deepEqual(parseRequestedPort("5001"), { port: 5001, explicit: true });
  assert.deepEqual(parseRequestedPort(" 8080 "), { port: 8080, explicit: true });
});
