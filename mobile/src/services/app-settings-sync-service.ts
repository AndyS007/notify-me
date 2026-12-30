import { Mutex } from "async-mutex";
import { getClerkInstance } from "@clerk/expo";
import { db } from "@db";
import {
  acknowledgeAppSetting,
  mergeRemoteAppSetting,
  queryPendingAppSettings,
} from "@db/app-settings";
import { pushAppSettingsApi, pullAppSettingsApi } from "@api/app-settings";

const syncMutex = new Mutex();

// Sign-out clears SQLite under the same lock so an old pull cannot restore
// the previous account's settings after the clear.
export function withAppSettingsSyncLock<T>(work: () => Promise<T>) {
  return syncMutex.runExclusive(work);
}

/** Push explicit edits, then merge the account's latest preferences. */
export async function syncAppSettings(): Promise<void> {
  const sessionId = getClerkInstance().session?.id;
  if (!sessionId) return;
  await withAppSettingsSyncLock(async () => {
    if (getClerkInstance().session?.id !== sessionId) return;
    const pending = await queryPendingAppSettings(db);
    if (pending.length > 0) {
      await pushAppSettingsApi(pending);
      for (const setting of pending) {
        await acknowledgeAppSetting(db, setting);
      }
    }

    const remote = await pullAppSettingsApi();
    for (const setting of remote) {
      await mergeRemoteAppSetting(db, setting);
    }
  });
}
