import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { parseNotification } from "../src/services/parse-notification";

const payload = {
  app: "com.chat",
  title: "Hello",
  icon: "data:image/png;base64,A",
  iconLarge: "B",
  image: "C",
};

test("listener images are discarded before logging", () => {
  assert.deepEqual(parseNotification(JSON.stringify(payload)), {
    app: "com.chat",
    title: "Hello",
  });
});

test("upgrade strips existing images and bounds logs even for timestamp ties", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  for (const file of readdirSync("drizzle").sort()) {
    if (!file.endsWith(".sql")) continue;
    if (file.startsWith("0010_")) {
      db.exec(`INSERT INTO notifications(client_id, package_name, timestamp, icon)
        VALUES ('abc', 'com.chat', 1, 'old-png')`);
      const insert = db.prepare(
        "INSERT INTO debug_logs(created_at, data) VALUES (1, ?)",
      );
      for (let i = 0; i < 1005; i++) insert.run(JSON.stringify(payload));
      insert.run("non-JSON");
    }
    for (const sql of readFileSync("drizzle/" + file, "utf8").split(
      "--> statement-breakpoint",
    )) {
      db.exec(sql);
    }
  }
  const row = db.prepare("SELECT * FROM notifications").get()!;
  assert.equal(row.client_id, "abc");
  assert.equal("icon" in row, false);
  const logs = () => db.prepare("SELECT * FROM debug_logs ORDER BY id").all();
  const old = logs();
  assert.equal(old.length, 1000);
  assert.equal(old[0].id, 7);
  assert.deepEqual(JSON.parse(String(old[0].data)), {
    app: "com.chat",
    title: "Hello",
  });
  assert.equal(old.at(-1)?.data, "non-JSON");
  db.exec("INSERT INTO debug_logs(created_at) VALUES (2), (2), (0)");
  assert.equal(logs().length, 1000);
  assert.equal(logs()[0].id, 9);
  assert.equal(logs().at(-1)?.id, 1008);
});
