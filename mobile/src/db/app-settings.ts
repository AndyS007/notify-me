import { and, eq, lt, or, sql } from "drizzle-orm";
import type { Db } from "./index";
import type { components } from "../api/schema";
import { appSettings, syncState } from "./schema";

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

const CAPTURE_PAUSED_KEY = "notification_capture_paused";

export async function queryCapturePaused(
  database: Pick<Db, "select">,
): Promise<boolean> {
  const rows = await database
    .select({ value: syncState.value })
    .from(syncState)
    .where(eq(syncState.key, CAPTURE_PAUSED_KEY))
    .limit(1);
  return rows[0]?.value === "1";
}

export async function writeCapturePaused(
  database: Pick<Db, "insert">,
  paused: boolean,
): Promise<void> {
  const value = paused ? "1" : "0";
  await database
    .insert(syncState)
    .values({ key: CAPTURE_PAUSED_KEY, value })
    .onConflictDoUpdate({ target: syncState.key, set: { value } });
}

/** Global pause takes precedence over the per-app opt-in. */
export async function queryCanCaptureNotification(
  database: Pick<Db, "select">,
  packageName: string,
): Promise<boolean> {
  return (
    !(await queryCapturePaused(database)) &&
    (await queryIsAppEnabled(database, packageName))
  );
}

/** Preserve discovery metadata and all other settings when the user toggles. */
export async function writeAppEnabled(
  database: Pick<Db, "insert">,
  packageName: string,
  appName: string,
  enabled: boolean,
): Promise<void> {
  if (!packageName || packageName === OWN_PACKAGE_NAME) return;
  const value = enabled ? 1 : 0;
  const now = Date.now();
  await database
    .insert(appSettings)
    .values({
      packageName,
      appName,
      enabled: value,
      updatedAt: now,
      syncStatus: "pending",
    })
    .onConflictDoUpdate({
      target: appSettings.packageName,
      set: {
        enabled: value,
        appName,
        updatedAt: sql<number>`max(${appSettings.updatedAt} + 1, ${now})`,
        syncStatus: "pending",
      },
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

type AppSettingItem = components["schemas"]["AppSettingItem"];

/** Only locally changed preferences are uploaded, including explicit opt-outs. */
export async function queryPendingAppSettings(
  database: Pick<Db, "select">,
): Promise<AppSettingItem[]> {
  const rows = await database
    .select()
    .from(appSettings)
    .where(eq(appSettings.syncStatus, "pending"));
  return rows.map((row) => ({
    packageName: row.packageName,
    appName: row.appName,
    enabled: row.enabled === 1,
    isSystemApp: row.isSystemApp === 1,
    updatedAt: row.updatedAt,
  }));
}

/** A successful request must not clear a choice made while it was in flight. */
export async function acknowledgeAppSetting(
  database: Pick<Db, "update">,
  setting: AppSettingItem,
): Promise<void> {
  await database
    .update(appSettings)
    .set({ syncStatus: "synced" })
    .where(
      and(
        eq(appSettings.packageName, setting.packageName),
        eq(appSettings.updatedAt, setting.updatedAt),
        eq(appSettings.syncStatus, "pending"),
      ),
    );
}

/** Discovery timestamps are not preferences; only explicit choices use LWW. */
export async function mergeRemoteAppSetting(
  database: Pick<Db, "insert">,
  setting: AppSettingItem,
): Promise<void> {
  if (!setting.packageName || setting.packageName === OWN_PACKAGE_NAME) return;
  const values = {
    appName: setting.appName,
    enabled: setting.enabled ? 1 : 0,
    isSystemApp: setting.isSystemApp ? 1 : 0,
    updatedAt: setting.updatedAt,
    syncStatus: "synced" as const,
  };
  await database
    .insert(appSettings)
    .values({ packageName: setting.packageName, ...values })
    .onConflictDoUpdate({
      target: appSettings.packageName,
      set: values,
      setWhere: or(
        eq(appSettings.syncStatus, "local"),
        lt(appSettings.updatedAt, setting.updatedAt),
      ),
    });
}
