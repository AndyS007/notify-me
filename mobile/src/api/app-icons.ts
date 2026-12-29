import { ApiError, client } from "./client";

const pending = new Map<string, Promise<string | null>>();
const cache = new Map<string, string>();
const retryAfter = new Map<string, number>();

async function resolveIcon(pkg: string, local?: string) {
  const params = { path: { pkg } };
  const { data: access } = await client.GET("/app-icons/{pkg}", { params });
  if (!access) return null;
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
  try {
    await client.POST("/app-icons/{pkg}", {
      params,
      headers: { "Content-Type": "image/png" },
      body: local,
      // The native icon is base64. Send raw bytes, never JSON.
      bodySerializer: () => bytes.buffer,
    });
  } catch (error) {
    // A concurrent upload already populated the shared catalog.
    if (!(error instanceof ApiError && error.status === 409)) throw error;
  }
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
