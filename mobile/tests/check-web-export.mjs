// Run after expo export --platform web. Metro can resolve a native stub even
// when TypeScript and the service worker tests pass.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const output = new URL("../dist/", import.meta.url);
assert.equal(
  readFileSync(new URL("notify-sw.js", output), "utf8"),
  readFileSync(new URL("../public/notify-sw.js", import.meta.url), "utf8"),
);
const scripts = new URL("_expo/static/js/web/", output);
const bundle = readdirSync(scripts)
  .filter((name) => name.endsWith(".js"))
  .map((name) => readFileSync(new URL(name, scripts), "utf8"))
  .join("\n");
for (const marker of [
  "notify-sw.js",
  "X-Browser-Id",
  "Enable browser notifications",
  "showNotification",
  "visible-system",
  "/socket",
]) {
  assert.ok(
    bundle.includes(marker),
    `Missing browser implementation: ${marker}`,
  );
}
