import { syncAppSettings } from "@services/app-settings-sync-service";
import {
  pullSync,
  pullSyncOnFocus,
  pushSync,
  pushSyncOnFocus,
} from "@services/sync-service";
import { debounce } from "@utils/debounce";
import { reportError } from "@utils/error-reporter";
import { useFocusEffect } from "expo-router";
import * as SQLite from "expo-sqlite";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";

/** Keep the local notification list current across sync and lifecycle events. */
export function useNotificationSync(refresh: () => Promise<void>) {
  const [refreshing, setRefreshing] = useState(false);
  const triggerPushSync = useMemo(
    () => debounce(() => pushSync().catch((err) => reportError(err)), 1000),
    [],
  );
  const triggerFocusSync = useMemo(
    () =>
      debounce(() => {
        pushSyncOnFocus().catch(reportError);
        pullSyncOnFocus().catch(reportError);
      }, 1000),
    [],
  );
  useEffect(
    () => () => {
      triggerPushSync.cancel();
      triggerFocusSync.cancel();
    },
    [triggerPushSync, triggerFocusSync],
  );

  // `addDatabaseChangeListener` fires per row, so a bulk pull would otherwise
  // call `refresh()` hundreds of times back-to-back. Collapse each table's
  // burst into a single trailing-edge call.
  useEffect(() => {
    const debouncedNotif = debounce(() => {
      refresh().catch(reportError);
      triggerPushSync();
    }, 150);
    const debouncedSettings = debounce(() => {
      // The summary query also depends on app_settings (e.g. toggles and
      // initial app discovery), even when no notification rows have changed.
      refresh().catch(reportError);
    }, 150);
    const sub = SQLite.addDatabaseChangeListener(({ tableName }) => {
      if (tableName === "notifications") debouncedNotif();
      else if (tableName === "app_settings") debouncedSettings();
    });
    return () => {
      debouncedNotif.cancel();
      debouncedSettings.cancel();
      sub.remove();
    };
  }, [refresh, triggerPushSync]);

  useFocusEffect(
    useCallback(() => {
      refresh().catch(reportError);
      triggerFocusSync();

      // Headless/background writes may happen while this tab stays selected,
      // without a navigation focus event when the app returns to foreground.
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "active") refresh().catch(reportError);
      });
      return () => sub.remove();
    }, [refresh, triggerFocusSync]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      try {
        await pullSync();
      } catch (err) {
        // Offline: still refresh from the local cache.
        reportError(err);
      }
      await syncAppSettings().catch(reportError);
      await refresh();
      triggerPushSync();
    } catch (err) {
      reportError(err);
    } finally {
      setRefreshing(false);
    }
  }, [refresh, triggerPushSync]);

  return { triggerPushSync, onRefresh, refreshing };
}
