import { AppSummaryRow } from "@components/AppSummaryRow";
import { EmptyState } from "@components/EmptyState";
import { PermissionBanner } from "@components/PermissionBanner";
import { SafeAreaView } from "@components/Screen";
import { ScreenHeader } from "@components/ScreenHeader";
import { useAppList } from "@hooks/use-app-list";
import { useAppSettings } from "@hooks/use-app-settings";
import { AppSummary, useAppSummaries } from "@hooks/use-app-summaries";
import { usePermission } from "@hooks/use-permission";
import { useSmsPermission } from "@hooks/use-sms-permission";
import { useFocusEffect } from "expo-router";
import { startSmsListener } from "@services/sms-listener";
import { pullSync, pushSync } from "@services/sync-service";
import { debounce } from "@utils/debounce";
import { reportError } from "@utils/error-reporter";
import { useRouter } from "expo-router";
import * as SQLite from "expo-sqlite";
import React, { useCallback, useEffect, useMemo } from "react";
import {
  AppState,
  FlatList,
  Platform,
  RefreshControl,
  Text,
  View,
} from "react-native";
import { StyleSheet, useUnistyles } from "react-native-unistyles";

export default function NotificationsScreen() {
  const {
    items: visibleItems,
    loading,
    hasMore,
    refresh,
    loadMore,
  } = useAppSummaries();
  const { appMap } = useAppList(true);
  const { toggle: toggleApp, refresh: refreshSettings } = useAppSettings();
  const { hasPermission, request, recheck } = usePermission();
  const {
    hasPermission: hasSmsPermission,
    request: requestSms,
    recheck: recheckSms,
  } = useSmsPermission();
  const { theme } = useUnistyles();
  const router = useRouter();

  const handleDisableApp = useCallback(
    (packageName: string, appName: string) => {
      toggleApp(packageName, appName, false);
    },
    [toggleApp],
  );

  const handlePressApp = useCallback(
    (summary: AppSummary) => {
      router.push({
        pathname: "/notifications/[packageName]",
        params: {
          packageName: summary.packageName,
          appName: summary.appName,
        },
      });
    },
    [router],
  );

  const triggerPushSync = useMemo(
    () => debounce(() => pushSync().catch((err) => reportError(err)), 1000),
    [],
  );
  const triggerPullSync = useMemo(
    () => debounce(() => pullSync().catch((err) => reportError(err)), 1000),
    [],
  );
  useEffect(
    () => () => {
      triggerPushSync.cancel();
      triggerPullSync.cancel();
    },
    [triggerPushSync, triggerPullSync],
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
      refreshSettings().catch(reportError);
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
  }, [refresh, refreshSettings, triggerPushSync]);

  useFocusEffect(
    useCallback(() => {
      refresh().catch(reportError);
      triggerPushSync();
      triggerPullSync();

      // Headless/background writes may happen while this tab stays selected,
      // without a navigation focus event when the app returns to foreground.
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "active") refresh().catch(reportError);
      });
      return () => sub.remove();
    }, [refresh, triggerPushSync, triggerPullSync]),
  );

  useEffect(() => {
    if (hasPermission) return;
    const id = setInterval(recheck, 3000);
    return () => clearInterval(id);
  }, [hasPermission, recheck]);

  useEffect(() => {
    if (hasSmsPermission) {
      startSmsListener(triggerPushSync).catch((err) => reportError(err));
      return;
    }
    const id = setInterval(recheckSms, 3000);
    return () => clearInterval(id);
  }, [hasSmsPermission, recheckSms, triggerPushSync]);

  const handleRequestSms = useCallback(async () => {
    const granted = await requestSms();
    if (granted) {
      startSmsListener(triggerPushSync).catch((err) => reportError(err));
    }
  }, [requestSms, triggerPushSync]);

  const onRefresh = useCallback(async () => {
    try {
      await pullSync();
    } catch (err) {
      // Pull failed (commonly: offline). Report it but still fall back to
      // whatever's cached locally so the UI stays usable.
      reportError(err);
    }
    await refresh();
    triggerPushSync();
  }, [refresh, triggerPushSync]);

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <ScreenHeader
        title="Notifications"
        rightContent={
          visibleItems.length > 0 ? (
            <Text style={styles.subtitle}>{visibleItems.length} apps</Text>
          ) : null
        }
      />

      {Platform.OS === "android" && hasPermission === false && (
        <PermissionBanner onPress={request} />
      )}

      {Platform.OS === "android" && hasSmsPermission === false && (
        <PermissionBanner
          onPress={handleRequestSms}
          title="SMS access required"
          subtitle="Grant READ_SMS and RECEIVE_SMS so incoming text messages are captured alongside notifications."
        />
      )}

      <FlatList
        data={visibleItems}
        keyExtractor={(s) => s.packageName}
        renderItem={({ item }) => (
          <AppSummaryRow
            summary={item}
            appInfo={appMap.get(item.packageName)}
            onPress={handlePressApp}
            onDisableApp={handleDisableApp}
          />
        )}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={!loading ? <EmptyState /> : undefined}
        contentContainerStyle={
          visibleItems.length === 0 ? styles.emptyContent : undefined
        }
        onEndReached={hasMore ? loadMore : undefined}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={onRefresh}
            tintColor={theme.colors.refreshIndicator}
          />
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  subtitle: {
    color: theme.colors.textTertiary,
    fontSize: 14,
  },
  emptyContent: {
    flex: 1,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 76,
    backgroundColor: theme.colors.divider,
  },
}));
