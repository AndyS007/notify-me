/// <reference types="node" />

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import type { Db } from "../src/db";
import {
  acknowledgeNotificationPush,
  upsertPulledNotification,
  deleteAppNotifications,
  queryNotificationIds,
} from "../src/db/notifications";
import { queryAppSummaries } from "../src/db/app-summaries";

function setup(t: TestContext) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  for (const f of readdirSync("drizzle").sort()) {
    if (f.endsWith(".sql"))
      sqlite.exec(readFileSync(join("drizzle", f), "utf8"));
  }
  const db = drizzle(async (sql, params, method) => {
    const stmt = sqlite.prepare(sql);
    if (method === "run") {
      stmt.run(...(params as SQLInputValue[]));
      return { rows: [] };
    }
    assert.equal(method, "all");
    return {
      rows: stmt
        .all(...(params as SQLInputValue[]))
        .map((r) => Object.values(r)),
    };
  }) as unknown as Db;
  let count = 0;
  const insert = (pkg: string, timestamp = 100, updatedAt = timestamp) =>
    Number(
      sqlite
        .prepare(
          "INSERT INTO notifications (client_id, package_name, timestamp, updated_at, synced, title, text, device_id) VALUES (?, ?, ?, ?, 1, 'title', 'body', 'device-a')",
        )
        .run(`id-${++count}`, pkg, timestamp, updatedAt).lastInsertRowid,
    );
  const row = (id: number) =>
    sqlite.prepare("SELECT * FROM notifications WHERE id=?").get(id)!;
  return { db, sqlite, insert, row };
}

test("selected deletion is scoped to the app and stamps a pending tombstone", async (t) => {
  const { db, insert, row } = setup(t);
  const one = insert("chat");
  const two = insert("chat");
  const other = insert("other");
  await deleteAppNotifications(db, "chat", [one, other], 200);
  assert.equal(row(one).deleted_at, 200);
  assert.equal(row(one).updated_at, 200);
  assert.equal(row(one).synced, 0);
  assert.equal(row(one).title, "title");
  assert.equal(row(two).deleted_at, null);
  assert.equal(row(other).deleted_at, null);
  const list = await queryNotificationIds(db, "chat");
  assert.deepEqual(list, [two]);
  const summaries = await queryAppSummaries(db);
  assert.equal(summaries.find((s) => s.packageName === "chat")?.totalCount, 1);
});

test("clear all includes messages beyond the first page, but not other apps or future captures", async (t) => {
  const { db, insert, row } = setup(t);
  for (let i = 0; i < 123; i++) insert("chat", i);
  const other = insert("other");
  await deleteAppNotifications(db, "chat", undefined, 200);
  assert.deepEqual(await queryNotificationIds(db, "chat"), []);
  assert.equal(row(other).deleted_at, null);
  assert.equal(
    (await queryAppSummaries(db)).some((s) => s.packageName === "chat"),
    false,
  );
  const next = insert("chat", 201);
  assert.deepEqual(await queryNotificationIds(db, "chat"), [next]);
});

test("select all returns every live ID; chunked deletion handles large selections and skips prior tombstones", async (t) => {
  const { db, insert, row, sqlite } = setup(t);
  sqlite.exec("BEGIN");
  for (let i = 0; i < 1200; i++) insert("chat", i);
  sqlite.exec("COMMIT");
  const alreadyDeleted = insert("chat");
  await deleteAppNotifications(db, "chat", [alreadyDeleted], 2000);
  const ids = await queryNotificationIds(db, "chat");
  assert.equal(ids.length, 1200);
  assert.ok(!ids.includes(alreadyDeleted));
  await deleteAppNotifications(db, "chat", ids, 3000);
  assert.deepEqual(await queryNotificationIds(db, "chat"), []);
  assert.equal(row(alreadyDeleted).deleted_at, 2000);
  assert.equal(row(alreadyDeleted).updated_at, 2000);
});

test("empty selection and missing package are no-ops", async (t) => {
  const { db, insert, row } = setup(t);
  const id = insert("chat");
  await deleteAppNotifications(db, "chat", []);
  await deleteAppNotifications(db, "", undefined);
  assert.equal(row(id).deleted_at, null);
});

test("deleting advances LWW even when the existing row has an equal or future timestamp", async (t) => {
  const { db, insert, row } = setup(t);
  const same = insert("chat", 100, 200);
  const future = insert("chat", 100, 300);
  await deleteAppNotifications(db, "chat", [same, future], 200);
  assert.equal(row(same).updated_at, 201);
  assert.equal(row(future).updated_at, 301);
});

test("an older in-flight push acknowledgement cannot mark the newer delete as synced", async (t) => {
  const { db, insert, row } = setup(t);
  const id = insert("chat");
  await deleteAppNotifications(db, "chat", [id], 200);
  await acknowledgeNotificationPush(db, id, 100, 1, true);
  assert.equal(row(id).synced, 0);
  await acknowledgeNotificationPush(db, id, 200, 2, true);
  assert.equal(row(id).synced, 1);
  assert.equal(row(id).server_revision, 2);
  assert.equal(row(id).deleted_at, 200);
});

test("an older pull cannot overwrite a newer local delete; a fresh remote tombstone is applied", async (t) => {
  const { db, insert, row } = setup(t);
  const id = insert("chat");
  const remote = {
    deviceId: "device-a",
    packageName: "chat",
    appName: "",
    title: "title",
    text: "body",
    timestamp: 100,
    updatedAt: 150,
    deletedAt: null,
    serverRevision: 1,
  };
  await deleteAppNotifications(db, "chat", [id], 200);
  assert.equal(
    await upsertPulledNotification(db, {
      ...remote,
      clientId: String(row(id).client_id),
    }),
    0,
  );
  assert.equal(row(id).deleted_at, 200);
  assert.equal(row(id).synced, 0);
  const other = insert("chat");
  assert.equal(
    await upsertPulledNotification(db, {
      clientId: String(row(other).client_id),
      ...remote,
      updatedAt: 250,
      deletedAt: 250,
      serverRevision: 2,
    }),
    1,
  );
  assert.equal(row(other).deleted_at, 250);
  assert.equal(row(other).synced, 1);
});

test("targeted and feed pulls of one UUID converge to one local row", async (t) => {
  const { db, sqlite } = setup(t);
  const record = {
    clientId: "same-notification",
    deviceId: "origin",
    packageName: "chat",
    appName: "Chat",
    title: "Title",
    text: "Body",
    timestamp: 100,
    updatedAt: 100,
    deletedAt: null,
    serverRevision: 42,
  };
  const results = await Promise.all([
    upsertPulledNotification(db, record),
    upsertPulledNotification(db, record),
  ]);
  assert.equal(
    results.reduce((a, b) => a + b, 0),
    1,
  );
  const rows = sqlite
    .prepare("SELECT * FROM notifications WHERE client_id=?")
    .all(record.clientId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].synced, 1);
  assert.equal(rows[0].server_revision, 42);
  assert.equal(
    sqlite.prepare("SELECT count(*) AS count FROM sync_state").get()?.count,
    0,
  );
});
