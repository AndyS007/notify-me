/// <reference types="node" />

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createSmsListenerLifecycle,
  type SmsMessage,
} from "../src/services/sms-listener-lifecycle";

const message = { address: "TEST", body: "Same text" };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function fixture() {
  const listeners = new Set<(message: SmsMessage) => void>();
  const saved: SmsMessage[] = [];
  const errors: unknown[] = [];
  let granted = true;
  let check = async () => granted;
  let registrations = 0;
  let removes = 0;
  let failRegistration = false;
  let save = async (sms: SmsMessage) => {
    saved.push(sms);
  };
  const listener = createSmsListenerLifecycle({
    hasPermission: () => check(),
    subscribe(handler) {
      if (failRegistration) throw new Error("registration failed");
      registrations++;
      listeners.add(handler);
      return {
        remove() {
          listeners.delete(handler);
          removes++;
        },
      };
    },
    onMessage: (sms) => save(sms),
    onError: (error) => errors.push(error),
  });
  return {
    listener,
    listeners,
    saved,
    errors,
    get registrations() {
      return registrations;
    },
    get removes() {
      return removes;
    },
    setPermission(value: boolean) {
      granted = value;
    },
    setCheck(fn: () => Promise<boolean>) {
      check = fn;
    },
    setFailRegistration(value: boolean) {
      failRegistration = value;
    },
    setSave(fn: (sms: SmsMessage) => Promise<void>) {
      save = fn;
    },
    emit(sms = message) {
      for (const handler of listeners) handler(sms);
    },
  };
}

test("concurrent layout and permission retries share one start and save one SMS", async () => {
  const f = fixture();
  const permission = deferred<boolean>();
  f.setCheck(() => permission.promise);
  const first = f.listener.open();
  const second = f.listener.start();
  const third = f.listener.start();
  assert.equal(first, second);
  assert.equal(second, third);
  permission.resolve(true);
  assert.deepEqual(await Promise.all([first, second, third]), [
    true,
    true,
    true,
  ]);
  assert.equal(f.registrations, 1);
  assert.equal(await f.listener.start(), true);
  f.emit();
  assert.deepEqual(f.saved, [message]);
  await f.listener.close();
  assert.equal(f.removes, 1);
});

test("permission denied does not subscribe; a later grant permits one retry", async () => {
  const f = fixture();
  assert.equal(await f.listener.start(), false); // signed out
  f.setPermission(false);
  assert.equal(await f.listener.open(), false);
  assert.equal(f.registrations, 0);
  f.setPermission(true);
  assert.equal(await f.listener.start(), true);
  assert.equal(f.registrations, 1);
  await f.listener.close();
});

test("closing during permission check prevents stale receiver registration", async () => {
  const f = fixture();
  const permission = deferred<boolean>();
  f.setCheck(() => permission.promise);
  const previous = f.listener.open();
  await f.listener.close();
  assert.equal(await f.listener.start(), false);
  f.setCheck(async () => true);
  assert.equal(await f.listener.open(), true);
  permission.resolve(true);
  assert.equal(await previous, false);
  assert.equal(f.registrations, 1);
  await f.listener.close();
});

test("closing removes the old subscription and a new session receives exactly once", async () => {
  const f = fixture();
  await f.listener.open();
  const oldHandler = [...f.listeners][0];
  await f.listener.close();
  await f.listener.open();
  oldHandler(message); // broadcast already queued before unregister
  f.emit();
  assert.deepEqual(f.saved, [message]);
  assert.equal(f.listeners.size, 1);
  await f.listener.close();
  assert.equal(f.removes, 2);
});

test("closing waits for pending writes before sign-out can clear the database", async () => {
  const f = fixture();
  const write = deferred<void>();
  f.setSave(() => write.promise);
  await f.listener.open();
  f.emit();
  let closed = false;
  const closing = f.listener.close().then(() => (closed = true));
  await Promise.resolve();
  assert.equal(closed, false);
  assert.equal(f.listeners.size, 0);
  assert.equal(await f.listener.start(), false);
  write.resolve();
  await closing;
  assert.equal(closed, true);
});

test("registration failure can be retried without keeping a false active flag", async () => {
  const f = fixture();
  f.setFailRegistration(true);
  await assert.rejects(f.listener.open(), /registration failed/);
  f.setFailRegistration(false);
  assert.equal(await f.listener.start(), true);
  assert.equal(f.registrations, 1);
  await f.listener.close();
});

test("distinct broadcasts with identical text are not incorrectly deduplicated", async () => {
  const f = fixture();
  await f.listener.open();
  f.emit();
  f.emit();
  await f.listener.close();
  assert.deepEqual(f.saved, [message, message]);
  assert.deepEqual(f.errors, []);
});
