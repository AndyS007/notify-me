import assert from "node:assert/strict";
import { test } from "node:test";
import { createSharedIconResolver } from "../src/api/app-icon-resolver";

test("an existing remote icon uses the local copy without download or upload", async () => {
  let checks = 0;
  const icon = createSharedIconResolver({
    getAccess: async () => {
      checks++;
      return { downloadUrl: "https://example.test/icon", canPublish: false };
    },
    download: async () => assert.fail("local icon is available"),
    publish: async () => assert.fail("icon already exists"),
  });
  assert.equal(await icon("com.chat", "LOCAL"), "LOCAL");
  assert.equal(await icon("com.chat"), "LOCAL");
  assert.equal(checks, 1);
});

test("missing remote icon is published once across concurrent callers", async () => {
  let published = 0;
  const icon = createSharedIconResolver({
    getAccess: async () => ({ canPublish: true }),
    download: async () => assert.fail("no remote icon"),
    publish: async (pkg, local) => {
      assert.equal(pkg, "com.chat");
      assert.equal(local, "LOCAL");
      published++;
      return true;
    },
  });
  assert.deepEqual(
    await Promise.all([icon("com.chat", "LOCAL"), icon("com.chat", "LOCAL")]),
    ["LOCAL", "LOCAL"],
  );
  assert.equal(await icon("com.chat", "LOCAL"), "LOCAL");
  assert.equal(published, 1);
});

test("without a local copy, fetches the signed download URL", async () => {
  const icon = createSharedIconResolver({
    getAccess: async () => ({
      downloadUrl: "https://example.test/icon",
      canPublish: false,
    }),
    download: async (url) => {
      assert.equal(url, "https://example.test/icon");
      return "REMOTE";
    },
    publish: async () => assert.fail("no local icon"),
  });
  assert.equal(await icon("com.chat"), "REMOTE");
});

test("failed icon lookup is throttled, then retried", async () => {
  let now = 100;
  let attempts = 0;
  const icon = createSharedIconResolver(
    {
      getAccess: async () => {
        if (++attempts === 1) throw new Error("offline");
        return { canPublish: true };
      },
      download: async () => assert.fail("no remote icon"),
      publish: async () => true,
    },
    () => now,
  );
  assert.equal(await icon("com.chat", "LOCAL"), null);
  assert.equal(await icon("com.chat", "LOCAL"), null);
  assert.equal(attempts, 1);
  now += 60_000;
  assert.equal(await icon("com.chat", "LOCAL"), "LOCAL");
  assert.equal(attempts, 2);
});

test("does not publish without a local icon or permission", async () => {
  const icon = createSharedIconResolver({
    getAccess: async (pkg) => ({ canPublish: pkg !== "com.denied" }),
    download: async () => assert.fail("no remote icon"),
    publish: async () => assert.fail("publishing not possible"),
  });
  assert.equal(await icon("com.denied", "LOCAL"), null);
  assert.equal(await icon("com.no_local"), null);
});
