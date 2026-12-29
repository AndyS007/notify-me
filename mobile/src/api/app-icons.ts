import { getClerkInstance } from "@clerk/expo";
import { config } from "@/src/config";

type Access = { downloadUrl?: string; canPublish: boolean };
type Upload = { id: string; uploadUrl: string };

// Only the application API receives Clerk tokens. Never forward one to storage.
async function request(pkg: string, action = "") {
  const token = await getClerkInstance().session?.getToken();
  if (!token) throw new Error("No active session");
  const response = await fetch(
    `${config.apiBaseUrl}/app-icons/${encodeURIComponent(pkg)}${action}`,
    {
      method: action ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  if (!response.ok) throw new Error(`Icon API returned ${response.status}`);
  return response;
}

const pending = new Map<string, Promise<string | null>>();
const cache = new Map<string, string>();
const retryAfter = new Map<string, number>();

async function resolveIcon(pkg: string, local?: string) {
  const access: Access = await (await request(pkg)).json();
  if (access.downloadUrl) {
    if (local) return local;
    const download = await fetch(access.downloadUrl);
    if (!download.ok) return null;
    const bytes = new Uint8Array(await download.arrayBuffer());
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }
  if (!local || !access.canPublish) return null;

  const bytes = Uint8Array.from(atob(local), (c) => c.charCodeAt(0));
  if (!bytes.length || bytes.length > 262144) return null;
  const upload: Upload = await (
    await request(pkg, `/upload?size=${bytes.length}`)
  ).json();
  const response = await fetch(upload.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "image/png" },
    body: bytes.buffer,
  });
  if (!response.ok) return null;
  await request(pkg, `/upload/${upload.id}`);
  return local;
}

export function sharedIcon(pkg: string, local?: string) {
  if (cache.has(pkg)) return Promise.resolve(cache.get(pkg)!);
  if ((retryAfter.get(pkg) ?? 0) > Date.now()) return Promise.resolve(null);
  const active = pending.get(pkg);
  if (active) return active;
  const task = resolveIcon(pkg, local)
    .catch(() => null) // Offline, missing storage or an older backend.
    .then((result) => {
      if (result) cache.set(pkg, result);
      else retryAfter.set(pkg, Date.now() + 60000);
      return result;
    })
    .finally(() => pending.delete(pkg));
  pending.set(pkg, task);
  return task;
}
