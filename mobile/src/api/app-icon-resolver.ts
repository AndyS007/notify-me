import type { components } from "./schema";

type IconAccess = components["schemas"]["IconAccess"];

type IconSource = {
  getAccess: (packageName: string) => Promise<IconAccess | undefined>;
  download: (url: string) => Promise<string | null>;
  publish: (packageName: string, icon: string) => Promise<boolean>;
};

const RETRY_DELAY_MS = 60_000;

/** Resolve shared icons once per package per session, coalescing callers. */
export function createSharedIconResolver(source: IconSource, now = Date.now) {
  const cache = new Map<string, string>();
  const pending = new Map<string, Promise<string | null>>();
  const retryAfter = new Map<string, number>();

  async function resolve(packageName: string, localIcon?: string) {
    const access = await source.getAccess(packageName);
    if (!access) return null;

    if (access.downloadUrl) {
      // Android already has the icon: no need to download a second copy.
      return localIcon || source.download(access.downloadUrl);
    }

    if (!localIcon || !access.canPublish) return null;
    return (await source.publish(packageName, localIcon)) ? localIcon : null;
  }

  return async function sharedIcon(packageName: string, localIcon?: string) {
    const cached = cache.get(packageName);
    if (cached !== undefined) return cached;

    if ((retryAfter.get(packageName) ?? 0) > now()) return null;
    const active = pending.get(packageName);
    if (active) return active;

    const task = resolve(packageName, localIcon)
      .catch(() => null) // Offline, missing storage or an older backend.
      .then((icon) => {
        if (icon) cache.set(packageName, icon);
        else retryAfter.set(packageName, now() + RETRY_DELAY_MS);
        return icon;
      })
      .finally(() => pending.delete(packageName));

    pending.set(packageName, task);
    return task;
  };
}
