import type { components } from "./schema";

type IconAccess = components["schemas"]["IconAccess"];
export type CachedIcon = { uri: string | null; expiresAt: number | null };

type IconSource = {
  read: (pkg: string) => Promise<CachedIcon | undefined>;
  write: (pkg: string, entry: CachedIcon) => Promise<void>;
  available: (uri: string) => boolean;
  getAccess: (packageName: string) => Promise<IconAccess | undefined>;
  download: (url: string, pkg: string) => Promise<string | null>;
  publish: (packageName: string, icon: string) => Promise<boolean>;
};

const RETRY_DELAY_MS = 60_000;
// The server signs download URLs for five minutes. Allow for network delay.
const URL_TTL_MS = 4 * 60_000;

export function createSharedIconResolver(source: IconSource, now = Date.now) {
  const pending = new Map<string, Promise<string | null>>();
  const retryAfter = new Map<string, number>();

  async function resolve(packageName: string, localIcon?: string) {
    const cached = await source.read(packageName);
    if (cached) {
      if (localIcon) return localIcon;
      if (
        cached.uri &&
        (cached.expiresAt === null || cached.expiresAt > now()) &&
        source.available(cached.uri)
      )
        return cached.uri;
    }

    const started = now();
    const access = await source.getAccess(packageName);
    if (!access) return null;

    if (!localIcon) {
      if (!access.downloadUrl) return null;
      const uri = await source.download(access.downloadUrl, packageName);
      if (!uri) return null;
      await source.write(packageName, {
        uri,
        expiresAt: uri === access.downloadUrl ? started + URL_TTL_MS : null,
      });
      return uri;
    }

    if (
      !access.downloadUrl &&
      (!access.canPublish || !(await source.publish(packageName, localIcon)))
    )
      return null;
    // Keep the publication marker separate from the installed app's versioned file.
    await source.write(packageName, { uri: null, expiresAt: null });
    return localIcon;
  }

  return async function sharedIcon(packageName: string, localIcon?: string) {
    if ((retryAfter.get(packageName) ?? 0) > now()) return null;
    const active = pending.get(packageName);
    if (active) return active;

    const task = resolve(packageName, localIcon)
      .catch(() => null)
      .then((icon) => {
        if (icon) retryAfter.delete(packageName);
        else retryAfter.set(packageName, now() + RETRY_DELAY_MS);
        return icon;
      })
      .finally(() => pending.delete(packageName));

    pending.set(packageName, task);
    return task;
  };
}
