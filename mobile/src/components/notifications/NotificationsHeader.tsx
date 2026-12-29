import { ScreenHeader } from "@components/ScreenHeader";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { StyleSheet, useUnistyles } from "react-native-unistyles";

type Props = {
  appCount: number;
  paused: boolean | null;
  saving: boolean;
  onToggle: () => void;
};

export function NotificationsHeader({
  appCount,
  paused,
  saving,
  onToggle,
}: Props) {
  const { theme } = useUnistyles();

  return (
    <>
      <ScreenHeader
        title="Notifications"
        rightContent={
          Platform.OS === "android" || appCount > 0 ? (
            <>
              {appCount > 0 && (
                <Text style={styles.subtitle}>{appCount} apps</Text>
              )}
              {Platform.OS === "android" && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    paused
                      ? "Resume notification capture"
                      : "Pause notification capture"
                  }
                  disabled={paused === null || saving}
                  onPress={onToggle}
                  style={styles.captureButton}
                >
                  <Ionicons
                    name={
                      paused ? "play-circle-outline" : "pause-circle-outline"
                    }
                    size={28}
                    color={paused ? theme.colors.badge : theme.colors.accent}
                  />
                </Pressable>
              )}
            </>
          ) : null
        }
      />

      {Platform.OS === "android" && paused === true && (
        <View style={styles.captureBanner}>
          <Ionicons
            name="pause-circle"
            size={18}
            color={theme.colors.bannerSubtext}
          />
          <Text style={styles.captureBannerText}>
            Capture paused · New notifications are not recorded
          </Text>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  subtitle: {
    color: theme.colors.textTertiary,
    fontSize: 14,
  },
  captureButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  captureBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 10,
    borderRadius: 8,
    backgroundColor: theme.colors.bannerBg,
  },
  captureBannerText: {
    color: theme.colors.bannerSubtext,
    flex: 1,
    fontSize: 13,
  },
}));
