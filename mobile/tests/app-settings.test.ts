/// <reference types="node" />

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import {
  createAppInventory,
  type AppInfo,
} from "../src/services/app-inventory";
import {
  OWN_PACKAGE_NAME,
  queryAppSettings,
  queryIsAppEnabled,
  queryCapturePaused,
  queryCanCaptureNotification,
  writeCapturePaused,
  writeAppEnabled,
  writeDiscoveredApps,
  queryPendingAppSettings,
  acknowledgeAppSetting,
  mergeRemoteAppSetting,
  SMS_PACKAGE_NAME,
  SMS_APP_NAME,
  type AppSettingRow,
} from "../src/db/app-settings";
import type { Db } from "../src/db";
import { buildAppSettingsSections } from "../src/screens/app-settings-sections";

function setup(t: TestContext) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  const migrations = join(process.cwd(), "drizzle");
  for (const file of readdirSync(migrations).sort()) {
    if (file.endsWith(".sql")) {
      sqlite.exec(readFileSync(join(migrations, file), "utf8"));
    }
  }
  const proxy = drizzle(async (sql, params, method) => {
    if (method === "run") {
      sqlite.prepare(sql).run(...(params as SQLInputValue[]));
      return { rows: [] };
    }
    assert.equal(method, "all");
    const rows = sqlite.prepare(sql).all(...(params as SQLInputValue[]));
    return { rows: rows.map((row) => Object.values(row)) };
  }) as unknown as Pick<Db, "select" | "insert" | "update">;
  const save = (
    packageName: string,
    appName: string,
    enabled: number,
    isSystemApp: number,
  ) => {
    sqlite
      .prepare(
        `INSERT INTO app_settings (package_name, app_name, enabled, is_system_app)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(package_name) DO UPDATE SET app_name = excluded.app_name,
           enabled = excluded.enabled, is_system_app = excluded.is_system_app`,
      )
      .run(packageName, appName, enabled, isSystemApp);
  };
  return {
    sqlite,
    save,
    read: () => queryAppSettings(proxy),
    pending: () => queryPendingAppSettings(proxy),
    acknowledge: (setting: Parameters<typeof acknowledgeAppSetting>[1]) =>
      acknowledgeAppSetting(proxy, setting),
    merge: (setting: Parameters<typeof mergeRemoteAppSetting>[1]) =>
      mergeRemoteAppSetting(proxy, setting),
    captures: (pkg: string) => queryIsAppEnabled(proxy, pkg),
    canCapture: (pkg: string) => queryCanCaptureNotification(proxy, pkg),
    isPaused: () => queryCapturePaused(proxy),
    pause: (paused: boolean) => writeCapturePaused(proxy, paused),
    toggle: (pkg: string, name: string, enabled: boolean) =>
      writeAppEnabled(proxy, pkg, name, enabled),
    discover: (apps: Parameters<typeof writeDiscoveredApps>[1]) =>
      writeDiscoveredApps(proxy, apps),
  };
}

test("switch state agrees with capture for saved choices and system apps", async (t) => {
  const { save, read, captures } = setup(t);
  save("com.user.off", "Disabled user app", 0, 0);
  save("com.user.on", "Enabled user app", 1, 0);
  save("com.system.on", "Enabled system app", 1, 1);
  save("com.system.off", "Disabled system app", 0, 1);
  for (const row of await read()) {
    assert.equal(row.enabled, await captures(row.packageName));
    assert.equal(row.canToggle, true);
  }
  assert.deepEqual(
    Object.fromEntries(
      (await read()).map(({ packageName, enabled }) => [packageName, enabled]),
    ),
    {
      "com.user.off": false,
      "com.user.on": true,
      "com.system.on": true,
      "com.system.off": false,
    },
  );
});

test("reads newly discovered rows and changes from another screen", async (t) => {
  const { save, read, captures } = setup(t);
  assert.deepEqual(await read(), []);
  assert.equal(await captures("com.new"), false);

  save("com.new", "New system app", 0, 1);
  assert.deepEqual(await read(), [
    {
      packageName: "com.new",
      appName: "New system app",
      enabled: false,
      isSystemApp: true,
      canToggle: true,
    },
  ]);
  assert.equal(await captures("com.new"), false);

  save("com.new", "Renamed app", 1, 1);
  assert.equal((await read())[0].enabled, true);
  assert.equal((await read())[0].appName, "Renamed app");
  assert.equal(await captures("com.new"), true);

  save("com.new", "Renamed app", 0, 1);
  assert.equal((await read())[0].enabled, false);
  assert.equal(await captures("com.new"), false);
});

test("Notify Me cannot show an enabled switch when capture always excludes itself", async (t) => {
  const { save, read, captures } = setup(t);
  save(OWN_PACKAGE_NAME, "Notify Me", 1, 0);
  assert.equal(await captures(OWN_PACKAGE_NAME), false);
  assert.equal((await read())[0].enabled, false);
  assert.equal((await read())[0].canToggle, false);
});

test("a saved toggle is reflected by both reads and preserves other values", async (t) => {
  const { save, read, captures, toggle } = setup(t);
  save("com.system", "System", 0, 1);
  save("com.other", "Other", 0, 0);

  await toggle("com.system", "System", true);
  const enabled = (await read()).find(
    (row) => row.packageName === "com.system",
  );
  assert.equal(enabled?.enabled, true);
  assert.equal(enabled?.isSystemApp, true);
  assert.equal(await captures("com.system"), true);
  assert.equal(await captures("com.other"), false);

  await toggle("com.system", "System", false);
  assert.equal(await captures("com.system"), false);
  assert.equal(
    (await read()).find((row) => row.packageName === "com.system")?.enabled,
    false,
  );
  await toggle(OWN_PACKAGE_NAME, "Notify Me", true);
  assert.equal(await captures(OWN_PACKAGE_NAME), false);
  assert.equal(
    (await read()).some((row) => row.packageName === OWN_PACKAGE_NAME),
    false,
  );
});

test("new packages and SMS are disabled until manually enabled; discovery never reverts a toggle", async (t) => {
  const { read, captures, toggle, discover } = setup(t);
  const apps = [
    { packageName: "com.whatsapp", appName: "WhatsApp", isSystemApp: false },
    { packageName: "com.system", appName: "System", isSystemApp: true },
    {
      packageName: SMS_PACKAGE_NAME,
      appName: SMS_APP_NAME,
      isSystemApp: false,
    },
  ];
  await discover(apps);
  assert.equal(
    (await read()).every((row) => row.enabled === false),
    true,
  );
  for (const app of apps) assert.equal(await captures(app.packageName), false);

  await toggle("com.whatsapp", "WhatsApp", true);
  await toggle(SMS_PACKAGE_NAME, SMS_APP_NAME, true);
  await discover(apps);
  assert.equal(await captures("com.whatsapp"), true);
  assert.equal(await captures(SMS_PACKAGE_NAME), true);
  assert.equal(await captures("com.system"), false);

  await toggle("com.whatsapp", "WhatsApp", false);
  await discover(apps);
  assert.equal(await captures("com.whatsapp"), false);
});

test("fresh SQLite app settings default to disabled", async (t) => {
  const { sqlite, captures } = setup(t);
  sqlite
    .prepare("INSERT INTO app_settings (package_name) VALUES (?)")
    .run("com.new");
  assert.equal(await captures("com.new"), false);
});

test("recommendations match installed package IDs, retain toggles, and respect search and system visibility", () => {
  const row = (
    packageName: string,
    appName: string,
    enabled = false,
    isSystemApp = false,
  ): AppSettingRow => ({
    packageName,
    appName,
    enabled,
    isSystemApp,
    canToggle: true,
  });
  const rows = [
    row("com.whatsapp", "WhatsApp", true),
    row("com.tencent.mm", "微信"),
    row("org.telegram.messenger", "Telegram"),
    row("com.fake", "WhatsApp impostor"),
    row("org.thoughtcrime.securesms", "Signal (not installed)"),
    row("com.google.android.apps.messaging", "Messages", false, true),
    row(SMS_PACKAGE_NAME, "SMS"),
  ];
  const installed = new Set(
    rows
      .filter((r) => !r.appName.includes("not installed"))
      .map((r) => r.packageName),
  );
  const sections = buildAppSettingsSections(rows, installed, false, "");
  assert.deepEqual(
    new Set(sections[0].data.map((r) => r.packageName)),
    new Set([
      "com.whatsapp",
      "com.tencent.mm",
      "org.telegram.messenger",
      SMS_PACKAGE_NAME,
    ]),
  );
  assert.equal(
    sections[0].data.find((r) => r.packageName === "com.whatsapp")?.enabled,
    true,
  );
  assert.deepEqual(
    new Set(sections[1].data.map((r) => r.packageName)),
    new Set(["com.fake", "org.thoughtcrime.securesms"]),
  );
  assert.equal(sections.flatMap((s) => s.data).length, 6);
  assert.equal(
    buildAppSettingsSections(rows, installed, false, " Messages ").length,
    0,
  );
  assert.equal(
    buildAppSettingsSections(rows, installed, true, " Messages ")[0].data[0]
      .packageName,
    "com.google.android.apps.messaging",
  );
});

test("global pause blocks notification and SMS capture without changing per-app settings", async (t) => {
  const { save, read, canCapture, isPaused, pause } = setup(t);
  save("com.example.chat", "Chat", 1, 0);
  save(SMS_PACKAGE_NAME, SMS_APP_NAME, 1, 0);
  save("com.example.off", "Disabled", 0, 0);
  assert.equal(await isPaused(), false);
  assert.equal(await canCapture("com.example.chat"), true);
  assert.equal(await canCapture(SMS_PACKAGE_NAME), true);

  await pause(true);
  assert.equal(await isPaused(), true);
  assert.equal(await canCapture("com.example.chat"), false);
  assert.equal(await canCapture(SMS_PACKAGE_NAME), false);
  assert.equal((await read()).filter((r) => r.enabled).length, 2);

  await pause(false);
  assert.equal(await isPaused(), false);
  assert.equal(await canCapture("com.example.chat"), true);
  assert.equal(await canCapture(SMS_PACKAGE_NAME), true);
  assert.equal(await canCapture("com.example.off"), false);
  assert.equal(await canCapture("com.unknown"), false);
});

test("only explicit changes are pending, including disabled preferences", async (t) => {
  const { discover, toggle, pending, acknowledge } = setup(t);
  const apps = [
    { packageName: "com.chat", appName: "Chat", isSystemApp: false },
    { packageName: "com.system", appName: "System", isSystemApp: true },
    { packageName: "com.other", appName: "Other", isSystemApp: false },
  ];
  await discover(apps);
  assert.deepEqual(await pending(), []);

  await toggle("com.chat", "Chat", true);
  await toggle("com.system", "System", true);
  await toggle("com.system", "System", false);
  await discover(apps);
  const changes = await pending();
  assert.deepEqual(
    changes.map(({ packageName, enabled }) => [packageName, enabled]),
    [
      ["com.chat", true],
      ["com.system", false],
    ],
  );
  assert.equal(changes[1].isSystemApp, true);
  for (const change of changes) await acknowledge(change);
  assert.deepEqual(await pending(), []);
  await discover(apps);
  assert.deepEqual(await pending(), []);
});

test("remote preferences beat discovery timestamps but never newer local edits", async (t) => {
  const { discover, toggle, pending, merge, captures } = setup(t);
  await discover([
    { packageName: "com.chat", appName: "Chat", isSystemApp: false },
  ]);
  const remote = {
    packageName: "com.chat",
    appName: "Chat",
    enabled: true,
    isSystemApp: false,
    updatedAt: 10,
  };
  await merge(remote);
  assert.equal(await captures("com.chat"), true);
  assert.deepEqual(await pending(), []);

  await toggle("com.chat", "Chat", false);
  const [local] = await pending();
  await merge(remote);
  assert.equal(await captures("com.chat"), false);
  assert.deepEqual(await pending(), [local]);

  await merge({ ...remote, updatedAt: local.updatedAt + 1 });
  assert.equal(await captures("com.chat"), true);
  assert.deepEqual(await pending(), []);
});

test("an old upload acknowledgement preserves a toggle made during the request", async (t) => {
  const { toggle, pending, acknowledge, captures } = setup(t);
  await toggle("com.chat", "Chat", true);
  const [upload] = await pending();
  await toggle("com.chat", "Chat", false);
  await acknowledge(upload);
  const [newer] = await pending();
  assert.ok(newer.updatedAt > upload.updatedAt);
  assert.equal(newer.enabled, false);
  assert.equal(await captures("com.chat"), false);
  await acknowledge(newer);
  assert.deepEqual(await pending(), []);
});

test("same-process sign-out and re-login rediscover installed apps without syncing untouched defaults", async (t) => {
  const { sqlite, discover, merge, pending, read } = setup(t);
  let sessionId = "first-session";
  const localApps = [
    { packageName: "com.chat", appName: "Chat", isSystemApp: false },
    { packageName: "com.local", appName: "Local only", isSystemApp: false },
    {
      packageName: SMS_PACKAGE_NAME,
      appName: SMS_APP_NAME,
      isSystemApp: false,
    },
  ];
  let scans = 0;
  const inventory = createAppInventory({
    getSessionId: () => sessionId,
    enumerate: async () => {
      ++scans;
      return localApps;
    },
    writeApps: discover,
  });
  await inventory.refresh();
  assert.equal(inventory.hasSynced(), true);
  assert.equal(scans, 1);

  await inventory.clear(async () => {
    sqlite.exec("DELETE FROM app_settings");
    sessionId = "";
  });
  assert.equal(inventory.hasSynced(), false);
  assert.equal(inventory.installedPackages().size, 0);

  sessionId = "second-session";
  await merge({
    packageName: "com.chat",
    appName: "Chat",
    enabled: true,
    isSystemApp: false,
    updatedAt: 1,
  });
  assert.equal((await read()).length, 1);
  assert.equal(inventory.hasSynced(), false);
  // Two mounted views can ask for the same scan simultaneously.
  await Promise.all([inventory.refresh(), inventory.refresh()]);
  assert.equal(scans, 2);
  assert.equal(inventory.hasSynced(), true);
  assert.deepEqual(
    inventory.installedPackages(),
    new Set(localApps.map((app) => app.packageName)),
  );
  assert.deepEqual(
    Object.fromEntries(
      (await read()).map((row) => [row.packageName, row.enabled]),
    ),
    { "com.chat": true, "com.local": false, [SMS_PACKAGE_NAME]: false },
  );
  assert.deepEqual(await pending(), []);
});

test("a native scan finishing after database clear cannot restore stale app inventory", async (t) => {
  const { sqlite, discover, read } = setup(t);
  const oldApp = { packageName: "com.old", appName: "Old", isSystemApp: false };
  const newApp = { packageName: "com.new", appName: "New", isSystemApp: false };
  let resolveScan!: (apps: AppInfo[]) => void;
  const slowScan = new Promise<AppInfo[]>((resolve) => {
    resolveScan = resolve;
  });
  let scans = 0;
  const inventory = createAppInventory({
    getSessionId: () => "same-session",
    enumerate: () => (++scans === 1 ? slowScan : Promise.resolve([newApp])),
    writeApps: discover,
  });
  const stale = inventory.refresh();
  await inventory.clear(async () => {
    sqlite.exec("DELETE FROM app_settings");
  });
  assert.equal(inventory.hasSynced(), false);
  assert.equal(inventory.installedPackages().size, 0);
  await inventory.refresh();
  resolveScan([oldApp]);
  assert.deepEqual(await stale, []);
  assert.deepEqual(
    (await read()).map((row) => row.packageName),
    ["com.new"],
  );
  assert.deepEqual(inventory.installedPackages(), new Set(["com.new"]));
  assert.equal(inventory.hasSynced(), true);
});

test("an unsuccessful app scan does not mark discovery ready and can be retried", async (t) => {
  const { discover } = setup(t);
  let sessionId = "first-session";
  let scans = 0;
  const inventory = createAppInventory({
    getSessionId: () => sessionId,
    enumerate: async () => {
      if (++scans === 1) throw new Error("native enumeration failed");
      return [{ packageName: "com.test", appName: "Test", isSystemApp: false }];
    },
    writeApps: discover,
  });
  await assert.rejects(inventory.refresh(), /native enumeration failed/);
  assert.equal(inventory.hasSynced(), false);
  await inventory.refresh();
  assert.equal(inventory.hasSynced(), true);
  sessionId = "another-session";
  assert.equal(inventory.hasSynced(), false);
  assert.equal(inventory.installedPackages().size, 0);
});

test("database clear waits for an active discovery write and invalidates its completed cache", async (t) => {
  const { sqlite, discover, read } = setup(t);
  const app = { packageName: "com.test", appName: "Test", isSystemApp: false };
  let beginWrite!: () => void;
  let finishWrite!: () => void;
  const writing = new Promise<void>((resolve) => {
    beginWrite = resolve;
  });
  const canFinish = new Promise<void>((resolve) => {
    finishWrite = resolve;
  });
  const inventory = createAppInventory({
    getSessionId: () => "session",
    enumerate: async () => [app],
    writeApps: async (apps) => {
      beginWrite();
      await canFinish;
      await discover(apps);
    },
  });
  const scan = inventory.refresh();
  await writing;
  const clear = inventory.clear(async () => {
    sqlite.exec("DELETE FROM app_settings");
  });
  finishWrite();
  await Promise.all([scan, clear]);
  assert.deepEqual(await read(), []);
  assert.equal(inventory.hasSynced(), false);
  assert.equal(inventory.installedPackages().size, 0);
  await inventory.refresh();
  assert.equal((await read())[0].packageName, app.packageName);
});
