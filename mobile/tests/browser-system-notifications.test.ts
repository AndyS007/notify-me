import assert from "node:assert/strict";
import { test } from "node:test";
import {
  requestSystemNotificationPermission,
  showSocketNotifications,
  showSystemNotification,
} from "../src/services/browser-system-notifications";

test("request calls browser dialog synchronously only for undecided permission", async () => {
  let calls = 0;
  const requestPermission = async () => {
    calls++;
    return "granted" as const;
  };
  const prompt = requestSystemNotificationPermission({
    permission: "default",
    requestPermission,
  });
  assert.equal(calls, 1);
  assert.equal(await prompt, "granted");
  for (const permission of ["granted", "denied"] as const) {
    assert.equal(
      await requestSystemNotificationPermission({
        permission,
        requestPermission,
      }),
      permission,
    );
  }
  assert.equal(calls, 1);
});

test("socket acknowledgements are per system notification and only after display succeeds", async () => {
  const sent: string[] = [];
  let displayed!: () => void;
  const success = new Promise<void>((resolve) => (displayed = resolve));
  const tagged: string[] = [];
  const pending = showSocketNotifications(
    {
      deliveryId: "delivery",
      notifications: [
        { title: "Mail", body: "Hello", data: { notificationId: "one" } },
        { title: "Mail", body: "Hello", data: { notificationId: "two" } },
        { title: "Mail", body: "Hello", data: { notificationId: "one" } },
      ],
    },
    async ({ tag }) => {
      tagged.push(tag);
      if (tag === "two") throw new Error("Permission revoked");
      await success;
    },
    (message) => sent.push(message),
  );
  assert.deepEqual(tagged, ["one", "two"]);
  assert.deepEqual(sent, []);
  displayed();
  await pending;
  assert.deepEqual(sent, ["shown:delivery:one", "done:delivery"]);
});

test("no usable system permission results in a completed batch with no successful ids", async () => {
  const sent: string[] = [];
  await showSocketNotifications(
    {
      deliveryId: "delivery",
      notifications: [{ data: { notificationId: "one" } }],
    },
    async () => {
      throw new Error("No active service worker");
    },
    (message) => sent.push(message),
  );
  assert.deepEqual(sent, ["done:delivery"]);
});

test("socket delivery uses same stable id tag and no renotify as web push", async () => {
  const calls: unknown[] = [];
  await showSystemNotification(
    {
      async showNotification(title, options) {
        calls.push({ title, ...options });
      },
    },
    { title: "Mail", body: "Hello", tag: "one" },
  );
  assert.deepEqual(calls, [
    { title: "Mail", body: "Hello", tag: "one", renotify: false },
  ]);
});
