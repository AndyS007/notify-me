import { resetDeviceRegistration } from "@api/devices";
import { disableBrowserPush } from "@services/browser-notifications";
import { reportError } from "@utils/error-reporter";
import { clearWebIcons } from "@api/icon-files";
import { useAuth } from "@clerk/expo";
import { Alert } from "@components/Alert";
import { db } from "@db";
import { appSettings, notifications, sharedIcons, syncState } from "@db/schema";
import { useCallback } from "react";
import { withDeviceAppInventoryClear } from "@services/app-list-service";
import { withAppSettingsSyncLock } from "@services/app-settings-sync-service";
import { closeSmsListenerSession } from "@services/sms-listener";

export function useSignOutConfirm() {
  const { signOut } = useAuth();

  const cleanDb = useCallback(async () => {
    await Promise.all([
      db.delete(notifications),
      db.delete(appSettings),
      db.delete(sharedIcons),
      clearWebIcons(),
      db.delete(syncState),
    ]);
  }, []);
  return useCallback(() => {
    Alert.alert("Sign out", "Are you sure you want to sign out?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: async () => {
          await disableBrowserPush().catch(reportError);
          await closeSmsListenerSession();
          await withAppSettingsSyncLock(async () => {
            await withDeviceAppInventoryClear(async () => {
              await cleanDb();
              await signOut();
              resetDeviceRegistration();
            });
          });
        },
      },
    ]);
  }, [signOut, cleanDb]);
}
