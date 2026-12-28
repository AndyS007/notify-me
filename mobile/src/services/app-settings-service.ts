import { db } from "@db";
import {
  hasCaptureOptInMigration,
  queryAppSettings,
  queryIsAppEnabled,
  writeAppEnabled,
} from "@db/app-settings";

export async function getAllAppSettings() {
  return queryAppSettings(db);
}

let optInMigrationReady = false;

/** Capture requires an explicit, saved opt-in for the package. */
export async function isAppEnabled(packageName: string): Promise<boolean> {
  if (!optInMigrationReady)
    optInMigrationReady = await hasCaptureOptInMigration(db);
  if (!optInMigrationReady) return false;
  return queryIsAppEnabled(db, packageName);
}

export async function setAppEnabled(
  packageName: string,
  appName: string,
  enabled: boolean,
): Promise<void> {
  await writeAppEnabled(db, packageName, appName, enabled);
}
