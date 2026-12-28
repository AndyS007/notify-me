/// <reference types="node" />
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import journal from "../drizzle/meta/_journal.json";
import {
  hasCaptureOptInMigration,
  OWN_PACKAGE_NAME,
  SMS_PACKAGE_NAME,
  writeAppEnabled,
  type AppSettingRow,
} from "../src/db/app-settings";
import { insertCapturedNotification } from "../src/db/captured-notifications";
import { processNotification } from "../src/services/notification-capture-task";
import { buildAppSettingsSections } from "../src/screens/app-settings-sections";
import type { Db } from "../src/db";

function setup(t: TestContext) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  sqlite.exec(
    "CREATE TABLE __drizzle_migrations (created_at INTEGER NOT NULL)",
  );
  // Use the actual migration journal semantics: only apply pending files once.
  const migrateThrough = (idx: number) => {
    const last = Number(
      sqlite
        .prepare("SELECT MAX(created_at) AS last FROM __drizzle_migrations")
        .get()?.last ?? 0,
    );
    for (const entry of journal.entries) {
      if (entry.idx > idx || entry.when <= last) continue;
      sqlite.exec(
        readFileSync(
          join(process.cwd(), "drizzle", entry.tag + ".sql"),
          "utf8",
        ),
      );
      sqlite
        .prepare("INSERT INTO __drizzle_migrations (created_at) VALUES (?)")
        .run(entry.when);
    }
  };
  const db = drizzle(async (sql, params, method) => {
    const statement = sqlite.prepare(sql);
    if (method === "run") {
      statement.run(...(params as SQLInputValue[]));
      return { rows: [] };
    }
    assert.equal(method, "all");
    return {
      rows: statement
        .all(...(params as SQLInputValue[]))
        .map((row) => Object.values(row)),
    };
  }) as unknown as Db;
  return { sqlite, migrateThrough, db };
}

test("upgrade resets only old switches once, preserves history and post-upgrade choices", async (t) => {
  const { sqlite, migrateThrough, db } = setup(t);
  migrateThrough(7);
  sqlite
    .prepare(
      "INSERT INTO app_settings (package_name, app_name, enabled, is_system_app, updated_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run("com.chat", "Chat", 1, 0, 900);
  sqlite
    .prepare(
      "INSERT INTO notifications (client_id, package_name, app_name, title, text, timestamp) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run("old-id", "com.chat", "Chat", "Old", "Old body", 123);
  assert.equal(await hasCaptureOptInMigration(db), false);
  migrateThrough(8);
  assert.equal(await hasCaptureOptInMigration(db), true);
  const row = sqlite
    .prepare("SELECT * FROM app_settings WHERE package_name = 'com.chat'")
    .get();
  assert.equal(row?.enabled, 0);
  assert.equal(row?.app_name, "Chat");
  assert.equal(row?.is_system_app, 0);
  assert.ok(Number(row?.updated_at) > 900);
  assert.equal(
    sqlite
      .prepare("SELECT text FROM notifications WHERE client_id = 'old-id'")
      .get()?.text,
    "Old body",
  );
  sqlite
    .prepare("INSERT INTO app_settings (package_name) VALUES (?)")
    .run("com.new");
  assert.equal(
    sqlite
      .prepare(
        "SELECT enabled FROM app_settings WHERE package_name = 'com.new'",
      )
      .get()?.enabled,
    0,
  );
  await writeAppEnabled(db, "com.chat", "Chat", true);
  migrateThrough(8);
  assert.equal(
    sqlite
      .prepare(
        "SELECT enabled FROM app_settings WHERE package_name = 'com.chat'",
      )
      .get()?.enabled,
    1,
  );
});

test("actual capture INSERT blocks unmatched, disabled, own-package and SMS until explicitly enabled", async (t) => {
  const { sqlite, migrateThrough, db } = setup(t);
  migrateThrough(8);
  let id = 0;
  const capture = (packageName: string) =>
    insertCapturedNotification(db, {
      clientId: String(++id),
      deviceId: "device",
      packageName,
      appName: "Test",
      title: "Hello",
      text: "Payload",
      timestamp: id,
      updatedAt: id,
    });
  for (const pkg of ["com.random", OWN_PACKAGE_NAME, SMS_PACKAGE_NAME, ""]) {
    assert.equal(await capture(pkg), false);
  }
  await writeAppEnabled(db, "com.chat", "Chat", true);
  await writeAppEnabled(db, SMS_PACKAGE_NAME, "SMS", true);
  assert.equal(await capture("com.chat"), true);
  assert.equal(await capture(SMS_PACKAGE_NAME), true);
  await writeAppEnabled(db, "com.chat", "Chat", false);
  assert.equal(await capture("com.chat"), false);
  assert.equal(
    sqlite.prepare("SELECT COUNT(*) AS count FROM notifications").get()?.count,
    2,
  );
});

test("headless task does not log or sync ignored notifications", async (t) => {
  const { sqlite, migrateThrough, db } = setup(t);
  migrateThrough(8);
  await writeAppEnabled(db, "com.chat", "Chat", true);
  const logs: unknown[] = [];
  let syncs = 0;
  let id = 0;
  const deps: Parameters<typeof processNotification>[1] = {
    save: async (payload) =>
      insertCapturedNotification(db, {
        clientId: String(++id),
        deviceId: "device",
        packageName: payload.app,
        appName: "Test",
        title: payload.title ?? "",
        text: payload.text ?? "",
        timestamp: id,
        updatedAt: id,
      }),
    log: async (entry) => {
      logs.push(entry);
    },
    sync: async () => {
      syncs++;
    },
    reportError: () => {},
  };
  await processNotification(
    JSON.stringify({ app: "com.random", text: "private ignored" }),
    deps,
  );
  await processNotification(JSON.stringify({ text: "missing app" }), deps);
  await processNotification(
    JSON.stringify({ app: "com.chat", title: "A", text: "saved" }),
    deps,
  );
  await writeAppEnabled(db, "com.chat", "Chat", false);
  await processNotification(
    JSON.stringify({ app: "com.chat", title: "B", text: "ignored" }),
    deps,
  );
  await writeAppEnabled(db, "com.chat", "Chat", true);
  await processNotification(
    JSON.stringify({ app: "com.chat", title: "C", text: "saved" }),
    deps,
  );
  assert.equal(logs.length, 2);
  assert.equal(syncs, 2);
  assert.deepEqual(
    sqlite
      .prepare("SELECT title FROM notifications ORDER BY id")
      .all()
      .map((r) => r.title),
    ["A", "C"],
  );

  await assert.rejects(
    processNotification("private malformed raw data", deps),
    /Invalid notification JSON/,
  );
  assert.equal(logs.length, 3);
  assert.ok(!JSON.stringify(logs).includes("private"));
  assert.equal(syncs, 2);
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
