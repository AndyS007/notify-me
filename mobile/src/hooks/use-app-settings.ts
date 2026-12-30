import { syncAppSettings } from "@services/app-settings-sync-service";
import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { addDatabaseChangeListener } from "expo-sqlite";
import { AppState } from "react-native";
import type { AppSettingRow } from "@db/app-settings";
import {
  getAllAppSettings,
  setAppEnabled,
} from "@services/app-settings-service";
import {
  getInstalledPackageNames,
  hasDeviceSyncedThisSession,
  syncAppsFromDevice,
} from "@services/app-list-service";
import { debounce } from "@utils/debounce";
import { reportError } from "@utils/error-reporter";

export function useAppSettings() {
  const [installedPackages, setInstalledPackages] = useState<
    ReadonlySet<string>
  >(new Set());
  const [settings, setSettings] = useState<AppSettingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const requestId = useRef(0);
  const focused = useRef(false);

  const load = useCallback(async () => {
    if (!focused.current) return;
    const id = ++requestId.current;
    try {
      const rows = await getAllAppSettings();
      // An earlier async read must never revert a later database snapshot.
      if (id !== requestId.current) return;
      setSettings(rows);
      setInstalledPackages(getInstalledPackageNames());
      setLoadError(false);
    } catch (err) {
      reportError(err);
      if (id === requestId.current) setLoadError(true);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      setLoading(true);
      const refresh = debounce(load, 100);
      const dbSub = addDatabaseChangeListener(({ tableName }) => {
        if (tableName === "app_settings") refresh();
      });
      const appSub = AppState.addEventListener("change", (state) => {
        if (state === "active") void load();
      });

      void load();
      if (!hasDeviceSyncedThisSession()) {
        // App discovery can insert rows after the first read. Read again
        // even on platforms where SQLite change events are unavailable.
        void syncAppsFromDevice().catch(reportError).finally(load);
      }

      return () => {
        focused.current = false;
        ++requestId.current;
        refresh.cancel();
        dbSub.remove();
        appSub.remove();
      };
    }, [load]),
  );

  const toggle = useCallback(
    async (packageName: string, appName: string, enabled: boolean) => {
      try {
        await setAppEnabled(packageName, appName, enabled);
      } finally {
        // Always display the committed value, even if the write failed.
        await load();
      }
    },
    [load],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      await syncAppsFromDevice();
      await syncAppSettings();
    } catch (err) {
      reportError(err);
    } finally {
      await load();
    }
  }, [load]);

  return { settings, installedPackages, loading, loadError, refresh, toggle };
}
