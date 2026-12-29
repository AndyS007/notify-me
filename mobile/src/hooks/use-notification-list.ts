import { useAppList } from "@hooks/use-app-list";
import { useAppSummaries, type AppSummary } from "@hooks/use-app-summaries";
import { useNotificationSync } from "@hooks/use-notification-sync";
import { setAppEnabled } from "@services/app-settings-service";
import { reportError } from "@utils/error-reporter";
import { useRouter } from "expo-router";
import { useCallback } from "react";

/** Notification-list data, row actions and refresh coordination. */
export function useNotificationList() {
  const { items, loading, hasMore, refresh, loadMore } = useAppSummaries();
  const { appMap } = useAppList(true);
  const { triggerPushSync, onRefresh, refreshing } =
    useNotificationSync(refresh);
  const router = useRouter();

  const handleDisableApp = useCallback(
    (packageName: string, appName: string) => {
      setAppEnabled(packageName, appName, false)
        .then(refresh)
        .catch(reportError);
    },
    [refresh],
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

  return {
    items,
    appMap,
    loading,
    refreshing,
    hasMore,
    loadMore,
    onRefresh,
    onPressApp: handlePressApp,
    onDisableApp: handleDisableApp,
    triggerPushSync,
  };
}
