import { eq } from "drizzle-orm";
import type { Db } from "./index";
import { appSettings } from "./schema";

export type AppSettingRecord = typeof appSettings.$inferSelect;
export const OWN_PACKAGE_NAME = "com.andys007.notifyme";

/** Use the same policy for capture and for every settings switch. */
export function resolveCaptureEnabled(
  packageName: string,
  setting?: Pick<AppSettingRecord, "enabled">,
): boolean {
  return packageName !== OWN_PACKAGE_NAME && (setting?.enabled ?? 1) === 1;
}

export type AppSettingRow = {
  packageName: string;
  appName: string;
  isSystemApp: boolean;
  enabled: boolean;
  canToggle: boolean;
};

/** Metadata and enabled state come from the same SQLite row. */
export async function queryAppSettings(
  database: Pick<Db, "select">,
): Promise<AppSettingRow[]> {
  const rows = await database.select().from(appSettings);
  return rows.map((row) => ({
    packageName: row.packageName,
    appName: row.appName,
    isSystemApp: row.isSystemApp === 1,
    enabled: resolveCaptureEnabled(row.packageName, row),
    canToggle: row.packageName !== OWN_PACKAGE_NAME,
  }));
}

export async function queryIsAppEnabled(
  database: Pick<Db, "select">,
  packageName: string,
): Promise<boolean> {
  if (packageName === OWN_PACKAGE_NAME) return false;
  const rows = await database
    .select({ enabled: appSettings.enabled })
    .from(appSettings)
    .where(eq(appSettings.packageName, packageName))
    .limit(1);
  return resolveCaptureEnabled(packageName, rows[0]);
}

/** Preserve discovery metadata and all other settings when the user toggles. */
export async function writeAppEnabled(
  database: Pick<Db, "insert">,
  packageName: string,
  appName: string,
  enabled: boolean,
): Promise<void> {
  if (packageName === OWN_PACKAGE_NAME && enabled) return;
  const value = enabled ? 1 : 0;
  const now = Date.now();
  await database
    .insert(appSettings)
    .values({ packageName, appName, enabled: value, updatedAt: now })
    .onConflictDoUpdate({
      target: appSettings.packageName,
      set: { enabled: value, appName, updatedAt: now },
    });
}
