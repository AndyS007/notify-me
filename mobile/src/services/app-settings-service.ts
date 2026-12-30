import { db } from "@db";
import { reportError } from "@utils/error-reporter";
import { syncAppSettings } from "./app-settings-sync-service";
import {
  queryAppSettings,
  queryCanCaptureNotification,
  queryCapturePaused,
  writeCapturePaused,
  writeAppEnabled,
} from "@db/app-settings";

export async function getAllAppSettings() {
  return queryAppSettings(db);
}

export async function canCaptureNotification(
  packageName: string,
): Promise<boolean> {
  return queryCanCaptureNotification(db, packageName);
}

export async function isCapturePaused(): Promise<boolean> {
  return queryCapturePaused(db);
}

export async function setCapturePaused(paused: boolean): Promise<void> {
  await writeCapturePaused(db, paused);
}

export async function setAppEnabled(
  packageName: string,
  appName: string,
  enabled: boolean,
): Promise<void> {
  await writeAppEnabled(db, packageName, appName, enabled);
  // Keep the switch local-first. Offline edits stay pending for the next sync.
  void syncAppSettings().catch(reportError);
}
