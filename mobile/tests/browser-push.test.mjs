import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

function worker(clients) {
  const handlers = {};
  const notifications = [];
  const self = {
    addEventListener(name, fn) {
      handlers[name] = fn;
    },
    clients,
    registration: {
      async showNotification(title, options) {
        notifications.push({ title, ...options });
      },
    },
  };
  const script = readFileSync(
    new URL("../public/notify-sw.js", import.meta.url),
    "utf8",
  );
  runInNewContext(script, { self, URL });
  return {
    notifications,
    fire(name, event) {
      return new Promise((waitUntil) =>
        handlers[name]({ ...event, waitUntil }),
      );
    },
  };
}

test("push displays each notification with its own id", async () => {
  const sw = worker();
  for (const id of ["one", "two"]) {
    await sw.fire("push", {
      data: {
        json: () => ({
          notificationId: id,
          title: "Mail",
          body: "Alice — Hello",
        }),
      },
    });
  }
  assert.deepEqual(
    sw.notifications.map((n) => n.tag),
    ["one", "two"],
  );
  assert.equal(sw.notifications[0].title, "Mail");
  assert.equal(sw.notifications[0].body, "Alice — Hello");
  assert.equal(sw.notifications[0].renotify, false);
});

test("invalid legacy payload falls back to a generic reminder", async () => {
  const sw = worker();
  await sw.fire("push", { data: "secret SMS" });
  assert.equal(sw.notifications.length, 1);
  assert.equal(sw.notifications[0].title, "Notify Me");
  assert.doesNotMatch(JSON.stringify(sw.notifications), /secret SMS/);
});

test("click focuses an existing home tab or opens the local inbox", async () => {
  const tabs = [];
  const sw = worker({
    matchAll: async () => tabs,
    openWindow: (path) => path,
  });
  const event = { notification: { close() {} } };
  assert.equal(await sw.fire("notificationclick", event), "/");
  tabs.push({ url: "https://example.com/", focus: () => "focused" });
  assert.equal(await sw.fire("notificationclick", event), "focused");
});
