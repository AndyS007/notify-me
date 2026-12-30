import assert from "node:assert/strict";
import { test } from "node:test";
import * as webIcons from "../src/api/icon-files.web";
import {
  createSharedIconResolver,
  type CachedIcon,
} from "../src/api/app-icon-resolver";

function storage() {
  const rows = new Map<string, CachedIcon>();
  return {
    read: async (pkg: string) => rows.get(pkg),
    write: async (pkg: string, row: CachedIcon) => {
      rows.set(pkg, row);
    },
    restore: async (uri: string) => uri,
  };
}

test("an existing remote icon uses the local copy without download or upload", async () => {
  let checks = 0;
  const icon = createSharedIconResolver({
    ...storage(),
    getAccess: async () => {
      checks++;
      return { downloadUrl: "https://example.test/icon", canPublish: false };
    },
    download: async () => assert.fail("local icon is available"),
    publish: async () => assert.fail("icon already exists"),
  });
  assert.equal(await icon("com.chat", "LOCAL"), "LOCAL");
  assert.equal(await icon("com.chat", "LOCAL"), "LOCAL");
  assert.equal(checks, 1);
});

test("missing remote icon is published once across concurrent callers", async () => {
  let published = 0;
  const icon = createSharedIconResolver({
    ...storage(),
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
    ...storage(),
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
      ...storage(),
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
    ...storage(),
    getAccess: async (pkg) => ({ canPublish: pkg !== "com.denied" }),
    download: async () => assert.fail("no remote icon"),
    publish: async () => assert.fail("publishing not possible"),
  });
  assert.equal(await icon("com.denied", "LOCAL"), null);
  assert.equal(await icon("com.no_local"), null);
});

test("a new session reuses the PNG until the OS evicts it", async () => {
  let checks = 0;
  let exists = true;
  const source = {
    ...storage(),
    restore: async (uri: string) => (exists ? uri : null),
    getAccess: async () => {
      checks++;
      return { downloadUrl: "https://example.test/signed", canPublish: false };
    },
    download: async () => "file:///cache/icon.png",
    publish: async () => assert.fail("no local icon"),
  };
  const load = () => createSharedIconResolver(source)("com.chat");
  assert.equal(await load(), "file:///cache/icon.png");
  assert.equal(await load(), "file:///cache/icon.png");
  assert.equal(checks, 1);
  exists = false;
  await load();
  assert.equal(checks, 2);
});

test("web fallback refreshes a signed URL before its five-minute expiry", async () => {
  let now = 0;
  let checks = 0;
  const source = {
    ...storage(),
    getAccess: async () => ({
      downloadUrl: "https://example.test/" + ++checks,
      canPublish: false,
    }),
    download: async (url: string) => url,
    publish: async () => false,
  };
  const load = () => createSharedIconResolver(source, () => now)("com.chat");
  assert.equal(await load(), "https://example.test/1");
  now += 60_000;
  assert.equal(await load(), "https://example.test/1");
  now += 180_000;
  assert.equal(await load(), "https://example.test/2");
});

test("a published package reuses the current installed version across restarts", async () => {
  const cache = storage();
  let checks = 0;
  const source = {
    ...cache,
    getAccess: async () => {
      checks++;
      return { canPublish: true };
    },
    download: async () => assert.fail("local icon is available"),
    publish: async () => true,
  };
  await createSharedIconResolver(source)("com.chat", "file:///old.png");
  assert.deepEqual(await cache.read("com.chat"), {
    uri: null,
    expiresAt: null,
  });
  assert.equal(
    await createSharedIconResolver(source)("com.chat", "file:///new.png"),
    "file:///new.png",
  );
  assert.equal(checks, 1);
});

test("web persists only a cache key and restores PNGs beyond URL expiry", async (t) => {
  const images = new Map<string, Response>();
  const before = Object.getOwnPropertyDescriptor(globalThis, "caches");
  Object.defineProperty(globalThis, "caches", {
    configurable: true,
    value: {
      open: async () => ({
        put: async (key: string, response: Response) =>
          images.set(key, response),
        match: async (key: string) => images.get(key)?.clone(),
      }),
      delete: async () => images.clear(),
    },
  });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, "caches", before);
    else Reflect.deleteProperty(globalThis, "caches");
  });
  let now = 0;
  let checks = 0;
  const url = "https://example.test/icon?signature=secret";
  const fetchImage = t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("bytes", { headers: { "Content-Type": "image/png" } }),
  );
  const source = {
    ...storage(),
    ...webIcons,
    getAccess: async () => {
      checks++;
      return { downloadUrl: url, canPublish: false };
    },
    publish: async () => false,
  };
  const load = () => createSharedIconResolver(source, () => now)("com.chat");
  const first = await load();
  assert.ok(first instanceof Blob);
  const row = await source.read("com.chat");
  assert.equal(row?.expiresAt, null);
  assert.ok(row?.uri && images.has(row.uri) && !row.uri.includes("signature"));
  now += 24 * 3600_000;
  const restored = await load();
  assert.ok(restored instanceof Blob);
  assert.equal(await restored.text(), "bytes");
  assert.equal(checks, 1);
  assert.equal(fetchImage.mock.callCount(), 1);
  images.clear();
  await load();
  assert.equal(checks, 2);
  assert.equal(fetchImage.mock.callCount(), 2);
  await webIcons.clearWebIcons();
  assert.equal(images.size, 0);
  fetchImage.mock.mockImplementation(async () => {
    throw new TypeError("CORS");
  });
  assert.equal(await load(), url);
  assert.equal((await source.read("com.chat"))?.expiresAt, now + 240_000);
});

test("web falls back to a signed URL when Cache Storage is missing", async () => {
  const url = "https://example.test/icon";
  assert.equal(await webIcons.download(url, "com.chat"), url);
  assert.equal(await webIcons.restore(url), url);
  assert.equal(
    await webIcons.restore("/.notify-me/app-icons/com.chat.png"),
    null,
  );
});
