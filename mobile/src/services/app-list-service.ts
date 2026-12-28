import { Platform } from "react-native";
import { ExpoAndroidAppList } from "expo-android-app-list";
import { eq } from "drizzle-orm";
import { reportError } from "@utils/error-reporter";
import { db } from "@db";
import { appSettings } from "@db/schema";
import {
  SMS_APP_NAME,
  SMS_PACKAGE_NAME,
  writeDiscoveredApps,
} from "@db/app-settings";

export type AppInfo = {
  packageName: string;
  appName: string;
  isSystemApp: boolean;
};

let deviceSyncedThisSession = false;
let installedPackageNames: ReadonlySet<string> = new Set<string>();
let syncInFlight: Promise<AppInfo[]> | null = null;

/**
 * All discovered packages default off. Metadata updates preserve existing
 * explicit choices. SMS is a virtual source so it has its own manual switch.
 */
export function syncAppsFromDevice(): Promise<AppInfo[]> {
  if (Platform.OS !== "android") return Promise.resolve([]);
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    const sms: AppInfo = {
      packageName: SMS_PACKAGE_NAME,
      appName: SMS_APP_NAME,
      isSystemApp: false,
    };
    // Expose the independent SMS receiver even if Android app enumeration fails.
    await writeDiscoveredApps(db, [sms]);
    installedPackageNames = new Set([
      ...installedPackageNames,
      SMS_PACKAGE_NAME,
    ]);
    const devices = await ExpoAndroidAppList.getAll();
    const apps: AppInfo[] = devices.map((a) => ({
      packageName: a.packageName,
      appName: a.appName,
      isSystemApp: a.isSystemApp,
    }));
    await writeDiscoveredApps(db, apps);
    installedPackageNames = new Set([
      SMS_PACKAGE_NAME,
      ...apps.map((a) => a.packageName),
    ]);
    deviceSyncedThisSession = true;
    return [sms, ...apps];
  })().finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

export function getInstalledPackageNames(): ReadonlySet<string> {
  return installedPackageNames;
}

/**
 * Read the cached app list from SQLite. Pass `includeSystem=true` to include
 * system apps (by default they're hidden from the list view).
 */
export async function getAllApps(
  includeSystem = false,
): Promise<Map<string, AppInfo>> {
  const rows = includeSystem
    ? await db.select().from(appSettings)
    : await db.select().from(appSettings).where(eq(appSettings.isSystemApp, 0));
  return new Map(
    rows.map((r) => [
      r.packageName,
      {
        packageName: r.packageName,
        appName: r.appName,
        isSystemApp: r.isSystemApp === 1,
      },
    ]),
  );
}

export async function getAppInfo(packageName: string): Promise<AppInfo | null> {
  const rows = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.packageName, packageName))
    .limit(1);
  if (rows.length === 0) return null;
  const r = rows[0];
  return {
    packageName: r.packageName,
    appName: r.appName,
    isSystemApp: r.isSystemApp === 1,
  };
}

/**
 * Whether we've already synced the installed-app list from the device
 * during this app session. Resets on cold start so we always pick up
 * newly installed / uninstalled apps.
 */
export function hasDeviceSyncedThisSession(): boolean {
  return deviceSyncedThisSession;
}

const iconCache = new Map<string, string>();

export async function loadAppIcon(
  packageName: string,
  _size = 256,
): Promise<string | null> {
  if (Platform.OS !== "android" || packageName === SMS_PACKAGE_NAME)
    return null;
  if (iconCache.has(packageName)) return iconCache.get(packageName)!;
  try {
    const base64 = await ExpoAndroidAppList.getAppIcon(packageName);
    if (base64) {
      iconCache.set(packageName, base64);
      return base64;
    }
  } catch (err) {
    reportError(err);
  }
  return null;
}
