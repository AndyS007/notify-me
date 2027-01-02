import { requireOptionalNativeModule } from "expo";
import { getClerkInstance } from "@clerk/expo";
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
import { createAppInventory, type AppInfo } from "./app-inventory";

export type { AppInfo };

const inventory = createAppInventory({
  getSessionId: () => getClerkInstance().session?.id,
  async enumerate() {
    const sms: AppInfo = {
      packageName: SMS_PACKAGE_NAME,
      appName: SMS_APP_NAME,
      isSystemApp: false,
    };
    return [sms, ...(await ExpoAndroidAppList.getAll())];
  },
  writeApps: (apps) => writeDiscoveredApps(db, apps),
});

/**
 * All discovered packages default off. Metadata updates preserve existing
 * explicit choices. SMS is a virtual source so it has its own manual switch.
 */
export function syncAppsFromDevice(): Promise<AppInfo[]> {
  return Platform.OS === "android" ? inventory.refresh() : Promise.resolve([]);
}

export function getInstalledPackageNames(): ReadonlySet<string> {
  return Platform.OS === "android" ? inventory.installedPackages() : new Set();
}

/** Clear SQLite and invalidate discovery without waiting for a stale scan. */
export const withDeviceAppInventoryClear = inventory.clear;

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
 * during this authenticated session. Also resets on cold start or DB clear.
 */
export function hasDeviceSyncedThisSession(): boolean {
  return Platform.OS !== "android" || inventory.hasSynced();
}

const localIcons = requireOptionalNativeModule<{
  getUri(packageName: string): Promise<string | null>;
}>("LocalAppIcon");

export async function loadAppIcon(packageName: string): Promise<string | null> {
  if (!localIcons || packageName === SMS_PACKAGE_NAME) return null;
  try {
    return await localIcons.getUri(packageName);
  } catch (err) {
    reportError(err);
    return null;
  }
}
