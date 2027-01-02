import { Mutex } from "async-mutex";

export type AppInfo = {
  packageName: string;
  appName: string;
  isSystemApp: boolean;
};

type InventoryDependencies = {
  getSessionId: () => string | undefined;
  enumerate: () => Promise<AppInfo[]>;
  writeApps: (apps: AppInfo[]) => Promise<void>;
};

/** Cache discovery for the current authenticated session, not the JS process. */
export function createAppInventory({
  getSessionId,
  enumerate,
  writeApps,
}: InventoryDependencies) {
  const lock = new Mutex();
  let generation = 0;
  let syncedSessionId: string | undefined;
  let installed: ReadonlySet<string> = new Set();
  let inFlight:
    | { sessionId: string; generation: number; promise: Promise<AppInfo[]> }
    | undefined;

  function hasSynced() {
    const sessionId = getSessionId();
    return !!sessionId && syncedSessionId === sessionId;
  }

  function refresh(): Promise<AppInfo[]> {
    const sessionId = getSessionId();
    if (!sessionId) return Promise.resolve([]);
    const version = generation;
    if (inFlight?.sessionId === sessionId && inFlight.generation === version) {
      return inFlight.promise;
    }

    const isCurrent = () =>
      generation === version && getSessionId() === sessionId;
    const promise = Promise.resolve()
      .then(enumerate)
      .then((apps) =>
        lock.runExclusive(async () => {
          // Native enumeration may finish after sign-out or Clear local DB.
          // Serialize the write with the clear and discard stale results.
          if (!isCurrent()) return [];
          await writeApps(apps);
          if (!isCurrent()) return [];
          installed = new Set(apps.map((app) => app.packageName));
          syncedSessionId = sessionId;
          return apps;
        }),
      )
      .finally(() => {
        if (inFlight?.promise === promise) inFlight = undefined;
      });
    inFlight = { sessionId, generation: version, promise };
    return promise;
  }

  return {
    hasSynced,
    installedPackages: () => (hasSynced() ? installed : new Set<string>()),
    refresh,
    // Keep local discovery independent of network sync, but serialize its
    // writes with SQLite cleanup so a previous scan cannot restore rows.
    clear<T>(work: () => Promise<T>) {
      return lock.runExclusive(async () => {
        ++generation;
        syncedSessionId = undefined;
        installed = new Set();
        inFlight = undefined;
        return work();
      });
    },
  };
}
