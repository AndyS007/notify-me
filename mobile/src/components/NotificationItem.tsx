import React from "react";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, Text, View } from "react-native";
import { StyleSheet, useUnistyles } from "react-native-unistyles";
import { NotificationRecord } from "@db/schema";
import { formatExactTime } from "@utils/format-time";

type Props = {
  item: NotificationRecord;
  onLongPress?: () => void;
  onPress?: () => void;
  selected?: boolean;
};

export function NotificationItem({
  item,
  onLongPress,
  onPress,
  selected,
}: Props) {
  const { theme } = useUnistyles();
  return (
    <Pressable
      style={[styles.container, selected !== undefined && styles.selectable]}
      onLongPress={onLongPress}
      onPress={onPress}
      accessibilityRole={selected === undefined ? undefined : "checkbox"}
      accessibilityState={
        selected === undefined ? undefined : { checked: selected }
      }
      accessibilityLabel={
        selected === undefined
          ? undefined
          : [item.title, item.text].filter(Boolean).join(", ")
      }
    >
      {selected !== undefined && (
        <Ionicons
          name={selected ? "checkmark-circle" : "ellipse-outline"}
          size={24}
          color={selected ? theme.colors.accent : theme.colors.textTertiary}
        />
      )}
      <View
        style={[
          styles.bubble,
          selected !== undefined && styles.selectableBubble,
        ]}
      >
        <View style={styles.content}>
          {!!item.title && (
            <Text style={styles.title} numberOfLines={1}>
              {item.title}
            </Text>
          )}
          {!!item.text && <Text style={styles.text}>{item.text}</Text>}
          {!item.title && !item.text && (
            <Text style={styles.empty}>(no content)</Text>
          )}
        </View>
        <Text style={styles.time}>{formatExactTime(item.timestamp)}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    paddingHorizontal: 12,
    paddingVertical: 3,
  },
  selectable: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  selectableBubble: { flex: 1 },
  bubble: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
    backgroundColor: theme.colors.surface,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  content: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: "600",
  },
  text: {
    color: theme.colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  empty: {
    color: theme.colors.textTertiary,
    fontSize: 12,
    fontStyle: "italic",
  },
  time: {
    color: theme.colors.textTertiary,
    fontSize: 11,
    flexShrink: 0,
  },
}));
