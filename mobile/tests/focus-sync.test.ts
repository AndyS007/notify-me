/// <reference types="node" />

import assert from "node:assert/strict";
import { test } from "node:test";
import { createFocusSync } from "../src/utils/focus-sync";

test("list and detail focus share a five-second successful sync cooldown", async () => {
  let time = 0;
  let calls = 0;
  const sync = createFocusSync(
    async () => ++calls,
    5000,
    () => time,
  );

  assert.equal(await sync.onFocus(), 1);
  time = 1000;
  assert.equal(await sync.onFocus(), undefined);
  time = 4999;
  assert.equal(await sync.onFocus(), undefined);
  time = 5000;
  assert.equal(await sync.onFocus(), 2);
});

test("explicit sync bypasses the focus cooldown and resets it on success", async () => {
  let time = 0;
  let calls = 0;
  const sync = createFocusSync(
    async () => ++calls,
    5000,
    () => time,
  );

  assert.equal(await sync.onFocus(), 1);
  time = 3000;
  assert.equal(await sync.run(), 2);
  time = 5000;
  assert.equal(await sync.onFocus(), undefined);
  time = 8000;
  assert.equal(await sync.onFocus(), 3);
});

test("focus skips a pending sync, but explicit requests are not dropped", async () => {
  let finish!: (result: number) => void;
  let calls = 0;
  const sync = createFocusSync(async () => {
    if (++calls > 1) return calls;
    return new Promise<number>((resolve) => {
      finish = resolve;
    });
  }, 5000);

  const pending = sync.onFocus();
  assert.equal(await sync.onFocus(), undefined);
  assert.equal(await sync.run(), 2);
  assert.equal(await sync.onFocus(), undefined);
  finish(1);
  assert.equal(await pending, 1);
  assert.equal(calls, 2);
});

test("failed sync is not treated as fresh", async () => {
  let calls = 0;
  const sync = createFocusSync(async () => {
    if (++calls === 1) throw new Error("offline");
    return calls;
  }, 5000);

  await assert.rejects(sync.onFocus(), /offline/);
  assert.equal(await sync.onFocus(), 2);
});
