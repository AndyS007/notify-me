import React, { useMemo, useState } from "react";
import { View, Text, TouchableOpacity } from "react-native";
import * as Haptics from "expo-haptics";
import { StyleSheet } from "react-native-unistyles";
import { AppIcon } from "./AppIcon";
import { ContextMenu, type ContextMenuAction } from "./ContextMenu";
import { useAppIcon } from "@hooks/use-app-icon";
import { AppInfo } from "@services/app-list-service";
import { AppSummary } from "@hooks/use-app-summaries";
import { formatRelativeTime } from "@utils/format-time";
import { SMS_APP_NAME, SMS_PACKAGE_NAME } from "@db/app-settings";

type Props = {
  summary: AppSummary;
  now: number;
  appInfo: AppInfo | undefined;
  onPress: (summary: AppSummary) => void;
  onDisableApp?: (packageName: string, appName: string) => void;
};

export function AppSummaryRow({
  summary,
  now,
  appInfo,
  onPress,
  onDisableApp,
}: Props) {
  const [menuVisible, setMenuVisible] = useState(false);
  const icon = useAppIcon(summary.packageName);

  const isSms = summary.packageName === SMS_PACKAGE_NAME;
  const displayName = isSms
    ? SMS_APP_NAME
    : appInfo?.appName || summary.appName || summary.packageName;

  const preview = summary.latestTitle
    ? `${summary.latestTitle}: ${summary.latestText}`
    : summary.latestText;

  const handleLongPress = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setMenuVisible(true);
  };

  const menuActions = useMemo<ContextMenuAction[]>(
    () => [
      {
        label: `Stop notifications from ${displayName}`,
        destructive: true,
        onPress: () => onDisableApp?.(summary.packageName, displayName),
      },
    ],
    [displayName, summary.packageName, onDisableApp],
  );

  return (
    <View>
      <ContextMenu
        visible={menuVisible}
        title={displayName}
        actions={menuActions}
        onClose={() => setMenuVisible(false)}
      />
      <TouchableOpacity
        style={[styles.row, isSms && styles.smsRow]}
        onPress={() => onPress(summary)}
        onLongPress={handleLongPress}
        activeOpacity={0.6}
      >
        <AppIcon
          packageName={summary.packageName}
          iconUri={icon}
          appName={displayName}
          size={48}
        />
        <View style={styles.body}>
          <View style={styles.topRow}>
            <Text style={styles.appName} numberOfLines={1}>
              {displayName}
            </Text>
            {isSms && <Text style={styles.smsLabel}>Text messages</Text>}
            <Text style={styles.time}>
              {formatRelativeTime(summary.latestTimestamp, now)}
            </Text>
          </View>
          <View style={styles.bottomRow}>
            <Text style={styles.preview} numberOfLines={1}>
              {preview || "(no content)"}
            </Text>
            {summary.totalCount > 1 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{summary.totalCount}</Text>
              </View>
            )}
          </View>
        </View>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
    backgroundColor: theme.colors.surface,
  },
  smsRow: {
    backgroundColor: theme.colors.smsSurface,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.smsAccent,
    paddingLeft: 13,
  },
  smsLabel: {
    color: theme.colors.smsAccent,
    fontSize: 11,
    fontWeight: "600",
  },
  body: {
    flex: 1,
    gap: 4,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  bottomRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  appName: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "600",
    flex: 1,
  },
  time: {
    color: theme.colors.textTertiary,
    fontSize: 11,
  },
  preview: {
    color: theme.colors.textSecondary,
    fontSize: 13,
    flex: 1,
  },
  badge: {
    backgroundColor: theme.colors.badge,
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  badgeText: {
    color: theme.colors.badgeText,
    fontSize: 11,
    fontWeight: "700",
  },
}));
