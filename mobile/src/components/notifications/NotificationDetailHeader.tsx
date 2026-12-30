import { Ionicons } from "@expo/vector-icons";
import { AppIcon } from "@components/AppIcon";
import React from "react";
import { Pressable, Text, View } from "react-native";
import { StyleSheet, useUnistyles } from "react-native-unistyles";

type Props = {
  packageName: string;
  displayName: string;
  icon: string | null;
  loadedCount: number;
  selecting: boolean;
  selectedCount: number;
  allSelected: boolean;
  busy: boolean;
  onBack: () => void;
  onSelect: () => void;
  onCancel: () => void;
  onSelectAll: () => void;
  onDelete: () => void;
  onClearAll: () => void;
};

export function NotificationDetailHeader({
  packageName,
  displayName,
  icon,
  loadedCount,
  selecting,
  selectedCount,
  allSelected,
  busy,
  onBack,
  onSelect,
  onCancel,
  onSelectAll,
  onDelete,
  onClearAll,
}: Props) {
  const { theme } = useUnistyles();
  return (
    <View style={styles.header}>
      <Pressable
        style={styles.button}
        accessibilityRole="button"
        accessibilityLabel={selecting ? "Cancel selection" : "Go back"}
        onPress={selecting ? onCancel : onBack}
        disabled={busy}
      >
        <Ionicons
          name={selecting ? "close" : "chevron-back"}
          size={26}
          color={theme.colors.accent}
        />
      </Pressable>
      {!selecting && (
        <AppIcon
          packageName={packageName}
          iconUri={icon}
          appName={displayName}
          size={36}
        />
      )}
      <View style={styles.headerText}>
        <Text style={styles.title} numberOfLines={1}>
          {selecting ? `${selectedCount} selected` : displayName}
        </Text>
        {!selecting && (
          <Text style={styles.subtitle} numberOfLines={1}>
            {loadedCount} loaded
          </Text>
        )}
      </View>

      <Pressable
        accessibilityRole="button"
        disabled={busy || (!selecting && loadedCount === 0)}
        onPress={selecting ? onSelectAll : onSelect}
        style={styles.textButton}
      >
        <Text
          style={[
            styles.actionText,
            (busy || (!selecting && loadedCount === 0)) && styles.disabledText,
          ]}
        >
          {selecting ? (allSelected ? "Deselect all" : "Select all") : "Select"}
        </Text>
      </Pressable>
      <Pressable
        style={styles.button}
        accessibilityRole="button"
        accessibilityLabel={
          selecting ? "Delete selected messages" : "Clear all messages"
        }
        disabled={busy || (selecting ? selectedCount === 0 : loadedCount === 0)}
        onPress={selecting ? onDelete : onClearAll}
      >
        <Ionicons
          name="trash-outline"
          size={24}
          color={
            busy || (selecting ? selectedCount === 0 : loadedCount === 0)
              ? theme.colors.textTertiary
              : theme.colors.badge
          }
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.divider,
    backgroundColor: theme.colors.surface,
  },
  button: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  textButton: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  headerText: { flex: 1, gap: 2 },
  title: { color: theme.colors.text, fontSize: 18, fontWeight: "700" },
  subtitle: { color: theme.colors.textTertiary, fontSize: 12 },
  actionText: { color: theme.colors.accent, fontSize: 14, fontWeight: "600" },
  disabledText: { color: theme.colors.textTertiary },
}));
