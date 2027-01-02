import { AppSummaryRow } from "@components/AppSummaryRow";
import { EmptyState } from "@components/EmptyState";
import { RelativeTimeClock } from "@components/RelativeTime";
import type { AppSummary } from "@hooks/use-app-summaries";
import type { AppInfo } from "@services/app-list-service";
import React from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { StyleSheet, useUnistyles } from "react-native-unistyles";

type Props = {
  items: AppSummary[];
  appMap: ReadonlyMap<string, AppInfo>;
  loading: boolean;
  refreshing: boolean;
  hasMore: boolean;
  loadMore: () => void;
  onRefresh: () => void;
  onPressApp: (summary: AppSummary) => void;
  onDisableApp: (packageName: string, appName: string) => void;
};

export function NotificationAppList({
  items,
  appMap,
  loading,
  refreshing,
  hasMore,
  loadMore,
  onRefresh,
  onPressApp,
  onDisableApp,
}: Props) {
  const { theme } = useUnistyles();

  return (
    <RelativeTimeClock>
      <FlatList
        data={items}
        keyExtractor={(s) => s.packageName}
        renderItem={({ item }) => (
          <AppSummaryRow
            summary={item}
            appInfo={appMap.get(item.packageName)}
            onPress={onPressApp}
            onDisableApp={onDisableApp}
          />
        )}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={!loading ? <EmptyState /> : undefined}
        contentContainerStyle={
          items.length === 0 ? styles.emptyContent : undefined
        }
        onEndReached={hasMore ? loadMore : undefined}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.colors.refreshIndicator}
          />
        }
      />
    </RelativeTimeClock>
  );
}

const styles = StyleSheet.create((theme) => ({
  emptyContent: {
    flex: 1,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 76,
    backgroundColor: theme.colors.divider,
  },
}));
