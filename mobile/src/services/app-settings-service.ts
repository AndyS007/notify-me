import { db } from "@db";
import {
  queryAppSettings,
  queryIsAppEnabled,
  writeAppEnabled,
} from "@db/app-settings";

export async function getAllAppSettings() {
  return queryAppSettings(db);
}

/** Unknown packages remain enabled until app discovery creates a setting. */
export async function isAppEnabled(packageName: string): Promise<boolean> {
  return queryIsAppEnabled(db, packageName);
}

export async function setAppEnabled(
  packageName: string,
  appName: string,
  enabled: boolean,
): Promise<void> {
  await writeAppEnabled(db, packageName, appName, enabled);
}
