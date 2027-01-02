import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { watchNotificationPermission } from "../src/services/notification-permission-monitor";
import type { ListenerStatus } from "../src/services/notification-listener";

test("notification access and connection are rechecked on foreground and while active", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let change: ((state: string) => void) | undefined;
  let removed = false;
  const appState = {
    currentState: "active",
    addEventListener(kind: "change", callback: (state: string) => void) {
      assert.equal(kind, "change");
      change = callback;
      return {
        remove: () => {
          removed = true;
        },
      };
    },
  };
  let status: ListenerStatus = "denied";
  const checked: ListenerStatus[] = [];
  const recovery: ListenerStatus[] = [];
  const stop = watchNotificationPermission(appState, (recover) => {
    checked.push(status);
    if (recover && status === "disconnected") recovery.push(status);
  });
  assert.deepEqual(checked, ["denied"]);

  // User visits Android settings, grants permission, then reopens the app.
  change!("background");
  status = "disconnected";
  t.mock.timers.tick(9000);
  assert.deepEqual(checked, ["denied"]);
  change!("active");
  assert.deepEqual(checked, ["denied", "disconnected"]);
  assert.deepEqual(recovery, ["disconnected"]);

  // Poll observes the native connected callback; it does not keep rebinding.
  status = "connected";
  t.mock.timers.tick(3000);
  assert.equal(checked.at(-1), "connected");
  assert.equal(recovery.length, 1);

  // Android settings revokes an already-granted permission.
  change!("background");
  status = "denied";
  change!("active");
  assert.equal(checked.at(-1), "denied");
  assert.equal(recovery.length, 1);

  // No timers or notifications after the hook unmounts.
  const count = checked.length;
  stop();
  t.mock.timers.tick(9000);
  assert.equal(checked.length, count);
  assert.equal(removed, true);
});

test("permission can be revoked while active and read after previous success", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const appState = {
    currentState: "active",
    addEventListener() {
      return { remove() {} };
    },
  };
  let status: ListenerStatus = "connected";
  const observed: ListenerStatus[] = [];
  const stop = watchNotificationPermission(appState, () => {
    observed.push(status);
  });
  status = "denied";
  t.mock.timers.tick(3000);
  assert.deepEqual(observed, ["connected", "denied"]);
  stop();
});

test("Android exports only the system listener and requests recovery on boot and update", () => {
  const base = "modules/notification-listener/android/src/main";
  const manifest = readFileSync(base + "/AndroidManifest.xml", "utf8");
  assert.match(
    manifest,
    /android:name="expo\.modules\.notificationlistener\.NotificationListener"\s+android:exported="true"\s+android:permission="android\.permission\.BIND_NOTIFICATION_LISTENER_SERVICE"/,
  );
  assert.match(
    manifest,
    /android:name="expo\.modules\.notificationlistener\.NotificationHeadlessService"\s+android:exported="false"/,
  );
  assert.deepEqual(
    [...manifest.matchAll(/<uses-permission android:name="([^"]+)"/g)].map(
      (match) => match[1],
    ),
    ["android.permission.WAKE_LOCK", "android.permission.RECEIVE_BOOT_COMPLETED"],
  );
  const receiver = manifest.match(/<receiver\b[^>]*>[\s\S]*?<\/receiver>/)?.[0];
  assert.ok(receiver);
  assert.match(
    receiver,
    /android:name="expo\.modules\.notificationlistener\.BootReceiver"\s+android:exported="false"/,
  );
  for (const action of ["BOOT_COMPLETED", "MY_PACKAGE_REPLACED"]) {
    assert.ok(receiver.includes(`android:name="android.intent.action.${action}"`));
  }
  const source = readFileSync(
    base +
      "/java/expo/modules/notificationlistener/NotificationHeadlessService.kt",
    "utf8",
  );
  const entry = readFileSync("index.js", "utf8");
  assert.match(source, /"NotifyMeNotificationListener"/);
  assert.match(
    entry,
    /registerHeadlessTask\(\s*"NotifyMeNotificationListener"/,
  );
  assert.doesNotMatch(
    readFileSync("package.json", "utf8"),
    /react-native-android-notification-listener/,
  );
});
