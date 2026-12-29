import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Files } from "files-sdk";
import { neon } from "files-sdk/neon";

for (const name of ["AWS_ENDPOINT_URL_S3", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_REGION"]) {
  if (!process.env[name]) throw new Error(`Missing ${name}`);
}
const files = new Files({ adapter: neon({ bucket: "uploads" }) });
const key = `smoke/${randomUUID()}.txt`;
const message = "Notify Me shared icon storage works.";
try {
  await files.upload(key, message, { contentType: "text/plain" });
  const { items } = await files.list({ prefix: key });
  assert.ok(items.some((item) => item.key === key));
  const text = await (await files.download(key)).text();
  assert.equal(text, message);
  console.log("Listed:", key);
  console.log("Read back:", text);
} catch {
  console.error("Neon upload/list/read verification failed.");
  process.exitCode = 1;
}
