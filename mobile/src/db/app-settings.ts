import { eq, sql } from "drizzle-orm";
import journal from "../../drizzle/meta/_journal.json";
import type { Db } from "./index";
import { appSettings } from "./schema";

export type AppSettingRecord = typeof appSettings.$inferSelect;
export const OWN_PACKAGE_NAME = "com.andys007.notifyme";
export const SMS_PACKAGE_NAME = "sms";
export const SMS_APP_NAME = "SMS";

/** Use the same policy for capture and for every settings switch. */
export function resolveCaptureEnabled(
  packageName: string,
  setting?: Pick<AppSettingRecord, "enabled">,
): boolean {
  return (
    !!packageName && packageName !== OWN_PACKAGE_NAME && setting?.enabled === 1
  );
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
    canToggle: !!row.packageName && row.packageName !== OWN_PACKAGE_NAME,
  }));
}

export async function queryIsAppEnabled(
  database: Pick<Db, "select">,
  packageName: string,
): Promise<boolean> {
  if (!packageName || packageName === OWN_PACKAGE_NAME) return false;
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
  if (!packageName || (packageName === OWN_PACKAGE_NAME && enabled)) return;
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

/** Discovery records metadata, never grants capture or changes a saved choice. */
export async function writeDiscoveredApps(
  database: Pick<Db, "insert">,
  apps: ReadonlyArray<{
    packageName: string;
    appName: string;
    isSystemApp: boolean;
  }>,
): Promise<void> {
  for (const app of apps) {
    if (!app.packageName) continue;
    const isSystem = app.isSystemApp ? 1 : 0;
    await database
      .insert(appSettings)
      .values({
        packageName: app.packageName,
        appName: app.appName,
        enabled: 0,
        isSystemApp: isSystem,
        updatedAt: Date.now(),
      })
      .onConflictDoUpdate({
        target: appSettings.packageName,
        // Metadata refresh is not a new user preference.
        set: { appName: app.appName, isSystemApp: isSystem },
      });
  }
}

/** Background notification tasks can start before the UI applies migrations.
 * Fail closed until the one-time reset has actually committed. */
export async function hasCaptureOptInMigration(
  database: Pick<Db, "all">,
): Promise<boolean> {
  const migration = journal.entries.find(
    (entry) => entry.tag === "0008_strict_app_opt_in",
  );
  if (!migration) return false;
  try {
    const rows = await database.all(sql`
      SELECT 1 FROM __drizzle_migrations
      WHERE created_at >= ${migration.when} LIMIT 1
    `);
    return rows.length > 0;
  } catch {
    // The initial launch may not have created the migration history yet.
    return false;
  }
}
