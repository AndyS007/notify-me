import assert from "node:assert/strict";
import { test } from "node:test";
import Module from "node:module";

// Exercise the native adapter without loading Expo's native runtime in Node.
test("a first download cannot expose the URI or clean up before move completes", async (t) => {
  const moving = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const deleted: string[] = [];
  class File {
    size = 12;
    get exists() {
      return this.name.endsWith(".tmp");
    }
    uri: string;
    constructor(
      directory: string,
      public name: string,
    ) {
      this.uri = directory + name;
    }
    static async downloadFileAsync() {}
    async move(target: File) {
      moving.resolve();
      await finish.promise;
      this.uri = target.uri;
    }
    delete() {
      deleted.push(this.uri);
    }
  }
  const key = require.resolve("expo-file-system");
  const mock = new Module(key);
  mock.exports = { File, Paths: { cache: "file:///cache/" } };
  require.cache[key] = mock;
  t.after(() => {
    delete require.cache[key];
  });
  const { download } = await import("../src/api/icon-files");
  const result = download("https://example.test/icon", "com.chat");
  await moving.promise;
  assert.deepEqual(deleted, []);
  finish.resolve();
  assert.equal(await result, "file:///cache/shared-com.chat.png");
  assert.deepEqual(deleted, []);

  t.mock.method(File.prototype, "move", async () => {
    throw new Error("move failed");
  });
  await assert.rejects(
    download("https://example.test/icon", "com.chat"),
    /move failed/,
  );
  assert.deepEqual(deleted, ["file:///cache/shared-com.chat.png.tmp"]);
});
