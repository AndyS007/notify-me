import { clearWebIcons } from "@api/icon-files";
import { useAuth } from "@clerk/expo";
import { Alert } from "@components/Alert";
import { db } from "@db";
import { appSettings, notifications, sharedIcons, syncState } from "@db/schema";
import { useCallback } from "react";
import { withAppSettingsSyncLock } from "@services/app-settings-sync-service";
import { withTappedNotificationWriteLock } from "@services/sync-service";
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
          await closeSmsListenerSession();
          await withAppSettingsSyncLock(async () => {
            await withTappedNotificationWriteLock(async () => {
              await cleanDb();
              await signOut();
            });
          });
        },
      },
    ]);
  }, [signOut, cleanDb]);
}
