import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as SQLite from "expo-sqlite";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Dimensions,
  NativeScrollEvent,
  NativeSyntheticEvent,
  RefreshControl,
  SectionList,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { StyleSheet, useUnistyles } from "react-native-unistyles";
import { NotificationDetailHeader } from "../../../../src/components/notifications/NotificationDetailHeader";
import { NotificationItem } from "../../../../src/components/NotificationItem";
import { SafeAreaView } from "../../../../src/components/Screen";
import {
  SMS_APP_NAME,
  SMS_PACKAGE_NAME,
} from "../../../../src/db/app-settings";
import { useAppIcon } from "../../../../src/hooks/use-app-icon";
import { useAppList } from "../../../../src/hooks/use-app-list";
import { useAppNotificationSync } from "../../../../src/hooks/use-app-notification-sync";
import { useNotificationSelection } from "../../../../src/hooks/use-notification-selection";
import {
  NotificationRecord,
  useAppNotifications,
} from "../../../../src/hooks/use-app-notifications";
import { pullSync } from "../../../../src/services/sync-service";
import { debounce } from "../../../../src/utils/debounce";
import { reportError } from "../../../../src/utils/error-reporter";
import {
  formatDateSection,
  getLocalDayKey,
} from "../../../../src/utils/format-time";

const PAGE_SIZE = 50;
const SCROLL_TO_TOP_THRESHOLD = Dimensions.get("window").height;

type DateSection = {
  key: string;
  title: string;
  data: NotificationRecord[];
};

export default function AppNotificationsScreen() {
  const params = useLocalSearchParams<{
    packageName: string;
    appName?: string;
    notificationId?: string;
    revision?: string;
  }>();
  const router = useRouter();
  const { theme } = useUnistyles();
  const { appMap } = useAppList(true);

  const packageName = params.packageName ?? "";
  const { items, loading, hasMore, refresh, loadMore } = useAppNotifications(
    packageName,
    PAGE_SIZE,
  );

  const syncingTap = useAppNotificationSync(
    packageName,
    params.notificationId,
    params.revision,
    refresh,
  );
  const appInfo = appMap.get(packageName);
  const icon = useAppIcon(packageName);
  const displayName =
    packageName === SMS_PACKAGE_NAME
      ? SMS_APP_NAME
      : appInfo?.appName ||
        params.appName ||
        items[0]?.appName ||
        packageName ||
        "Unknown app";
  const selection = useNotificationSelection(packageName, displayName, refresh);

  // Keep the local list fresh when the headless task or sync writes new rows.
  // `addDatabaseChangeListener` fires once per row, so a bulk pull (hundreds of
  // inserts) would otherwise stampede `refresh()` and hammer the DB; collapse
  // the burst into a single refresh on the trailing edge.
  useEffect(() => {
    const debouncedRefresh = debounce(refresh, 150);
    const sub = SQLite.addDatabaseChangeListener(({ tableName }) => {
      if (tableName === "notifications") debouncedRefresh();
    });
    return () => {
      debouncedRefresh.cancel();
      sub.remove();
    };
  }, [refresh]);

  const onRefresh = useCallback(async () => {
    try {
      await pullSync();
    } catch (err) {
      // Pull failed (commonly: offline). Report it but still fall back to
      // whatever's cached locally so the UI stays usable.
      reportError(err);
    }
    await refresh();
  }, [refresh]);

  // `items` arrives DESC by timestamp — newest first. Group consecutive
  // items by their local day, keeping sections in the same DESC order so
  // the newest day (and newest item inside it) sits at the top of the list.
  const sections = useMemo<DateSection[]>(() => {
    if (items.length === 0) return [];
    const groups: DateSection[] = [];
    let current: DateSection | null = null;
    for (const item of items) {
      const key = getLocalDayKey(item.timestamp);
      if (!current || current.key !== key) {
        current = {
          key,
          title: formatDateSection(item.timestamp),
          data: [item],
        };
        groups.push(current);
      } else {
        current.data.push(item);
      }
    }
    return groups;
  }, [items]);

  const listRef = useRef<SectionList<NotificationRecord, DateSection>>(null);
  const showScrollToTopRef = useRef(false);
  const [showScrollToTop, setShowScrollToTop] = useState(false);

  const onEndReached = useCallback(() => {
    if (!hasMore || loading) return;
    loadMore();
  }, [hasMore, loading, loadMore]);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const shouldShow = e.nativeEvent.contentOffset.y > SCROLL_TO_TOP_THRESHOLD;
    if (shouldShow !== showScrollToTopRef.current) {
      showScrollToTopRef.current = shouldShow;
      setShowScrollToTop(shouldShow);
    }
  }, []);

  const scrollToTop = useCallback(() => {
    listRef.current?.getScrollResponder()?.scrollTo({ y: 0, animated: true });
  }, []);

  const revealedTap = useRef<string | undefined>(undefined);
  useEffect(() => {
    const id = params.notificationId;
    if (
      !id ||
      revealedTap.current === id ||
      !items.some((item) => item.clientId === id)
    ) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      scrollToTop();
      revealedTap.current = id;
    });
    return () => cancelAnimationFrame(frame);
  }, [params.notificationId, items, scrollToTop]);

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <NotificationDetailHeader
        packageName={packageName}
        displayName={displayName}
        icon={icon}
        loadedCount={items.length}
        selecting={selection.selecting}
        selectedCount={selection.selectedIds.size}
        allSelected={selection.allSelected}
        busy={selection.busy}
        onBack={() => router.back()}
        onSelect={() => selection.beginSelection()}
        onCancel={selection.cancelSelection}
        onSelectAll={selection.selectAll}
        onDelete={selection.deleteSelected}
        onClearAll={selection.clearAll}
      />

      {items.length === 0 ? (
        <View style={styles.empty}>
          {loading || syncingTap ? (
            <ActivityIndicator color={theme.colors.accent} />
          ) : (
            <Text style={styles.emptyText}>No notifications yet</Text>
          )}
        </View>
      ) : (
        <View style={styles.listWrap}>
          <SectionList<NotificationRecord, DateSection>
            ref={listRef}
            sections={sections}
            keyExtractor={(item) => item.clientId}
            extraData={selection.selectedIds}
            renderItem={({ item }) => (
              <NotificationItem
                item={item}
                selected={
                  selection.selecting
                    ? selection.selectedIds.has(item.id)
                    : undefined
                }
                onPress={
                  selection.selecting
                    ? () => selection.toggle(item.id)
                    : undefined
                }
                onLongPress={
                  selection.selecting
                    ? undefined
                    : () => selection.beginSelection(item.id)
                }
              />
            )}
            renderSectionHeader={({ section }) => (
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionHeaderPill}>
                  <Text style={styles.sectionHeaderText}>{section.title}</Text>
                </View>
              </View>
            )}
            stickySectionHeadersEnabled
            contentContainerStyle={styles.list}
            ListFooterComponent={
              loading && items.length > 0 ? (
                <ActivityIndicator
                  style={styles.loadingMore}
                  color={theme.colors.accent}
                />
              ) : undefined
            }
            onEndReached={onEndReached}
            onEndReachedThreshold={0.5}
            onScroll={onScroll}
            scrollEventThrottle={16}
            refreshControl={
              <RefreshControl
                refreshing={loading && items.length === 0}
                onRefresh={onRefresh}
                tintColor={theme.colors.refreshIndicator}
              />
            }
          />
          {showScrollToTop && !selection.selecting && (
            <TouchableOpacity
              style={styles.fab}
              onPress={scrollToTop}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Scroll to top"
            >
              <Ionicons
                name="arrow-up"
                size={22}
                color={theme.colors.accentText}
              />
            </TouchableOpacity>
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  listWrap: {
    flex: 1,
  },
  list: {
    paddingBottom: 24,
  },
  sectionHeaderRow: {
    alignItems: "center",
    paddingVertical: 8,
  },
  sectionHeaderPill: {
    backgroundColor: theme.colors.surface,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.divider,
  },
  sectionHeaderText: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyText: {
    color: theme.colors.textTertiary,
    fontSize: 14,
  },
  loadingMore: {
    paddingVertical: 16,
  },
  fab: {
    position: "absolute",
    right: 16,
    bottom: 24,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.accent,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 4,
  },
}));
