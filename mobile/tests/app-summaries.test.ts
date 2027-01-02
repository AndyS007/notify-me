/// <reference types="node" />

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import {
  queryAppSummaries,
  reuseUnchangedAppSummaries,
} from "../src/db/app-summaries";
import type { Db } from "../src/db";
import { formatRelativeTime } from "../src/utils/format-time";

function setup(t: TestContext) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  const migrations = join(process.cwd(), "drizzle");
  for (const file of readdirSync(migrations).sort()) {
    if (file.endsWith(".sql")) {
      sqlite.exec(readFileSync(join(migrations, file), "utf8"));
    }
  }

  // Same SQLite-proxy row mapping as the web adapter. Execute the actual
  // production Drizzle query against a database created by app migrations.
  let lastQuery:
    | { sql: string; params: SQLInputValue[]; rowCount: number }
    | undefined;
  const proxy = drizzle(async (sql, params, method) => {
    assert.equal(method, "all");
    const rows = sqlite.prepare(sql).all(...(params as SQLInputValue[]));
    lastQuery = {
      sql,
      params: params as SQLInputValue[],
      rowCount: rows.length,
    };
    return { rows: rows.map((row) => Object.values(row)) };
  });
  const read = () => queryAppSummaries(proxy as unknown as Pick<Db, "select">);
  const insert = (
    packageName: string,
    timestamp: number,
    title: string,
    deletedAt: number | null = null,
  ) => {
    sqlite
      .prepare(
        `INSERT INTO notifications
          (client_id, package_name, timestamp, title, deleted_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        `${packageName}-${timestamp}`,
        packageName,
        timestamp,
        title,
        deletedAt,
      );
  };
  const setting = (packageName: string, enabled: number) => {
    sqlite
      .prepare(
        `INSERT INTO app_settings (package_name, enabled) VALUES (?, ?)
         ON CONFLICT(package_name) DO UPDATE SET enabled = excluded.enabled`,
      )
      .run(packageName, enabled);
  };
  return {
    read,
    insert,
    setting,
    sqlite,
    lastQuery: () => {
      assert.ok(lastQuery);
      return lastQuery;
    },
  };
}

test("shows captured and synced notifications before app settings exist", async (t) => {
  const { read, insert } = setup(t);
  insert("com.remote.app", 100, "remote");
  insert("sms", 200, "SMS");
  insert("com.remote.app", 300, "latest");

  const items = await read();
  assert.deepEqual(
    items.map(({ packageName, totalCount, latestTitle }) => ({
      packageName,
      totalCount,
      latestTitle,
    })),
    [
      { packageName: "sms", totalCount: 1, latestTitle: "SMS" },
      { packageName: "com.remote.app", totalCount: 2, latestTitle: "latest" },
    ],
  );
  assert.equal(items[1].appName, "com.remote.app");
});

test("pins older SMS before the first page without changing app ordering", async (t) => {
  const { read, insert, setting, sqlite } = setup(t);
  insert("sms", 10, "old SMS");
  insert("sms", 20, "latest SMS");
  setting("sms", 1);
  for (let i = 0; i < 35; i++) {
    insert(`app-${i}`, 100 + i, "new app notification");
  }

  const items = await read();
  assert.equal(items[0].packageName, "sms");
  assert.equal(items[0].totalCount, 2);
  assert.equal(items[0].latestTitle, "latest SMS");
  assert.deepEqual(
    items.slice(1).map((item) => item.packageName),
    Array.from({ length: 35 }, (_, i) => `app-${34 - i}`),
  );
  assert.equal(items.slice(0, 30).length, 30);

  setting("sms", 0);
  assert.deepEqual(await read(), items.slice(1));
  setting("sms", 1);
  assert.deepEqual(await read(), items);

  sqlite
    .prepare("UPDATE notifications SET deleted_at = 500 WHERE package_name = ?")
    .run("sms");
  assert.deepEqual(await read(), items.slice(1));
});

test("still excludes explicitly disabled apps and soft-deleted notifications", async (t) => {
  const { read, insert, setting } = setup(t);
  setting("com.enabled", 1);
  setting("com.disabled", 0);
  insert("com.enabled", 100, "visible");
  insert("com.enabled", 500, "deleted", 600);
  insert("com.disabled", 400, "disabled");
  insert("com.deleted", 300, "deleted", 600);

  const items = await read();
  assert.deepEqual(
    items.map((item) => item.packageName),
    ["com.enabled"],
  );
  assert.equal(items[0].totalCount, 1);
  assert.equal(items[0].latestTitle, "visible");
});

test("reads updated app settings without changing existing notification rows", async (t) => {
  const { read, insert, setting } = setup(t);
  insert("com.toggle", 100, "visible");
  assert.equal((await read()).length, 1);
  setting("com.toggle", 0);
  assert.equal((await read()).length, 0);
  setting("com.toggle", 1);
  assert.equal((await read()).length, 1);
});

test("a silent database refresh retains the same list when nothing changes", async (t) => {
  const { read, insert } = setup(t);
  insert("com.chat", 100, "message");
  const previous = await read();
  const next = await read();
  assert.notEqual(previous, next);
  assert.equal(reuseUnchangedAppSummaries(previous, next), previous);
});

test("relative time changes independently of unchanged summaries and sync metadata", async (t) => {
  const { read, insert, sqlite } = setup(t);
  const timestamp = 1_800_000_000_000;
  insert("com.chat", timestamp, "message");
  const previous = await read();
  assert.equal(
    formatRelativeTime(previous[0].latestTimestamp, timestamp),
    "just now",
  );

  // A sync acknowledgement/update must not make an old message look new.
  const threeHoursLater = timestamp + 3 * 60 * 60_000;
  sqlite
    .prepare("UPDATE notifications SET updated_at = ? WHERE package_name = ?")
    .run(threeHoursLater, "com.chat");
  const unchanged = reuseUnchangedAppSummaries(previous, await read());
  assert.equal(unchanged, previous);
  assert.equal(unchanged[0].latestTimestamp, timestamp);
  assert.equal(
    formatRelativeTime(unchanged[0].latestTimestamp, threeHoursLater),
    "3h ago",
  );
});

test("a silent refresh exposes new notifications and app setting changes", async (t) => {
  const { read, insert, setting } = setup(t);
  insert("com.chat", 100, "message");
  const previous = await read();
  insert("com.chat", 200, "new message");
  const updated = await read();
  assert.equal(reuseUnchangedAppSummaries(previous, updated), updated);
  assert.equal(updated[0].totalCount, 2);
  assert.equal(updated[0].latestTitle, "new message");
  setting("com.chat", 0);
  const hidden = await read();
  assert.equal(reuseUnchangedAppSummaries(updated, hidden), hidden);
  assert.deepEqual(hidden, []);
});

test("changes to each displayed summary field or ordering produce a new list", async (t) => {
  const { read, insert } = setup(t);
  insert("com.chat", 100, "message");
  insert("com.other", 200, "other");
  const previous = await read();
  const changes = [
    { packageName: "com.new" },
    { appName: "New name" },
    { totalCount: 2 },
    { latestTimestamp: 300 },
    { latestTitle: "new title" },
    { latestText: "new text" },
  ];
  for (const change of changes) {
    const next = [{ ...previous[0], ...change }, previous[1]];
    assert.equal(reuseUnchangedAppSummaries(previous, next), next);
  }
  const reordered = [...previous].reverse();
  assert.equal(reuseUnchangedAppSummaries(previous, reordered), reordered);
});

test("latest live record provides all summary fields and resolves timestamp ties by id", async (t) => {
  const { read, sqlite, insert } = setup(t);
  const add = sqlite.prepare(
    `INSERT INTO notifications
       (client_id, package_name, app_name, timestamp, title, text)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  add.run("older", "com.chat", "Old name", 100, "old", "text");
  add.run("tie-1", "com.chat", "First", 200, "first", "first text");
  add.run("tie-2", "com.chat", "Newest", 200, "latest", "latest text");
  insert("com.chat", 300, "deleted", 400);

  assert.deepEqual(await read(), [
    {
      packageName: "com.chat",
      appName: "Newest",
      totalCount: 3,
      latestTimestamp: 200,
      latestTitle: "latest",
      latestText: "latest text",
    },
  ]);
});

test("aggregation returns only one SQL row per visible app and uses the partial index", async (t) => {
  const { read, sqlite, setting, lastQuery } = setup(t);
  const add = sqlite.prepare(
    "INSERT INTO notifications (client_id, package_name, timestamp) VALUES (?, ?, ?)",
  );
  sqlite.exec("BEGIN");
  for (let i = 0; i < 2000; i++) {
    add.run(`record-${i}`, `app-${i % 20}`, i);
  }
  sqlite.exec("COMMIT");
  setting("app-0", 0);
  setting("app-1", 1);
  const items = await read();
  const query = lastQuery();
  assert.equal(items.length, 19);
  assert.ok(items.every((item) => item.totalCount === 100));
  assert.equal(query.rowCount, 19);

  const plan = sqlite
    .prepare(`EXPLAIN QUERY PLAN ${query.sql}`)
    .all(...query.params);
  const details = plan.map((row) => String(row.detail));
  assert.ok(
    details.some(
      (line) =>
        line.includes("SCAN") &&
        line.includes("idx_notifications_active_pkg_ts_id"),
    ),
    details.join("\n"),
  );
  assert.ok(
    details.some(
      (line) =>
        line.includes("SEARCH candidate") &&
        (line.includes("idx_notifications_active_pkg_ts_id") ||
          line.includes("idx_notifications_pkg_ts")),
    ),
    details.join("\n"),
  );
});
