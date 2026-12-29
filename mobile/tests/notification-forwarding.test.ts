/// <reference types="node" />
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import type { Db } from "../src/db";
import {
  queryForwardingPaused,
  shouldSuppressPush,
  writeForwardingPaused,
} from "../src/db/notification-forwarding";
import { notifications } from "../src/db/schema";

function setup(t: TestContext) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  const folder = join(process.cwd(), "drizzle");
  for (const file of readdirSync(folder).sort()) {
    if (file.endsWith(".sql")) {
      sqlite.exec(readFileSync(join(folder, file), "utf8"));
    }
  }
  // Independent proxy instances see the same persisted state, like UI and
  // headless capture accessing the same SQLite database.
  function database() {
    return drizzle(async (sql, params, method) => {
      if (method === "run") {
        sqlite.prepare(sql).run(...(params as SQLInputValue[]));
        return { rows: [] };
      }
      assert.equal(method, "all");
      const rows = sqlite.prepare(sql).all(...(params as SQLInputValue[]));
      return { rows: rows.map((row) => Object.values(row)) };
    }) as unknown as Pick<Db, "select" | "insert">;
  }
  return { sqlite, database };
}

test("pause survives a new database accessor and can be resumed", async (t) => {
  const { database } = setup(t);
  assert.equal(await queryForwardingPaused(database()), false);
  await writeForwardingPaused(database(), true);
  assert.equal(await queryForwardingPaused(database()), true);
  await writeForwardingPaused(database(), false);
  assert.equal(await queryForwardingPaused(database()), false);
});

test("paused captures remain syncable and never turn into push alerts after resume", async (t) => {
  const { database } = setup(t);
  const ui = database();
  const capture = database();
  await writeForwardingPaused(ui, true);
  await capture.insert(notifications).values({
    clientId: "captured-paused",
    packageName: "com.example.chat",
    timestamp: 1,
    suppressPush: (await queryForwardingPaused(capture)) ? 1 : 0,
  });
  await writeForwardingPaused(ui, false);
  await capture.insert(notifications).values({
    clientId: "captured-resumed",
    packageName: "com.example.chat",
    timestamp: 2,
    suppressPush: (await queryForwardingPaused(capture)) ? 1 : 0,
  });
  const uploader = database();
  const paused = await queryForwardingPaused(uploader);
  const rows = await uploader.select().from(notifications);
  assert.deepEqual(
    rows.map((r) => r.synced),
    [0, 0],
  );
  assert.deepEqual(
    rows.map((r) => shouldSuppressPush(paused, r.suppressPush)),
    [true, false],
  );
  assert.equal(shouldSuppressPush(true, 0), true);
});
