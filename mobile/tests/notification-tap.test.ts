/// <reference types="node" />

import assert from "node:assert/strict";
import { test } from "node:test";
import type { NotificationResponse } from "expo-notifications";
import {
  createNotificationTapHandler,
  parseNotificationTarget,
  type NotificationTarget,
} from "../src/services/notification-tap";

const id = "e99dddad-7ec8-4b93-afb0-7492c639e134";
const data = {
  type: "notification",
  packageName: "com.example.chat",
  notificationId: id,
  revision: 42,
};
const response = (
  identifier: string,
  payload: Record<string, unknown> = data,
  actionIdentifier = "default",
) =>
  ({
    actionIdentifier,
    notification: { request: { identifier, content: { data: payload } } },
  }) as NotificationResponse;

test("push data identifies the app route and the exact notification", () => {
  assert.deepEqual(parseNotificationTarget(data), {
    packageName: "com.example.chat",
    notificationId: id,
    revision: 42,
  });
  assert.equal(
    parseNotificationTarget({ ...data, packageName: "sms" })?.packageName,
    "sms",
  );
});

test("reject missing, unrelated, malformed or unsafe push targets", () => {
  for (const invalid of [
    {},
    { ...data, type: "other" },
    { ...data, packageName: "../other" },
    { ...data, packageName: ".." },
    { ...data, packageName: "" },
    { ...data, notificationId: "not-a-uuid" },
    { ...data, revision: -1 },
    { ...data, revision: NaN },
    { ...data, revision: "42" },
  ]) {
    assert.equal(parseNotificationTarget(invalid), null);
  }
});

test("cold-start response and live listener route one tap only once", () => {
  const navigations: NotificationTarget[] = [];
  let fallbacks = 0;
  const tap = createNotificationTapHandler(
    "default",
    (target) => navigations.push(target),
    () => fallbacks++,
  );
  assert.equal(tap(response("first")), true);
  assert.equal(tap(response("first")), false);
  assert.equal(tap(response("second", { ...data, packageName: "sms" })), true);
  assert.deepEqual(
    navigations.map((target) => target.packageName),
    ["com.example.chat", "sms"],
  );
  assert.equal(fallbacks, 0);
});

test("unrecognized notification still syncs; non-default action doesn't navigate", () => {
  let syncs = 0;
  const tap = createNotificationTapHandler(
    "default",
    () => assert.fail("unexpected navigation"),
    () => syncs++,
  );
  assert.equal(tap(response("first", {})), true);
  assert.equal(tap(response("first", {})), false);
  assert.equal(tap(response("second", data, "dismiss")), false);
  assert.equal(syncs, 1);
});
