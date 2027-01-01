import { BrowserPushControl } from "@services/browser-notifications";
import { SafeAreaView } from "@components/Screen";
import { NotificationAppList } from "@components/notifications/NotificationAppList";
import { NotificationPermissionBanners } from "@components/notifications/NotificationPermissionBanners";
import { NotificationsHeader } from "@components/notifications/NotificationsHeader";
import { useNotificationCapture } from "@hooks/use-notification-capture";
import { useNotificationList } from "@hooks/use-notification-list";
import { useNotificationPermissions } from "@hooks/use-notification-permissions";
import React from "react";
import { StyleSheet } from "react-native-unistyles";

export default function NotificationsScreen() {
  const list = useNotificationList();
  const capture = useNotificationCapture();
  const permissions = useNotificationPermissions();

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <NotificationsHeader appCount={list.items.length} {...capture} />
      <NotificationPermissionBanners {...permissions} />
      <BrowserPushControl />
      <NotificationAppList {...list} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
}));
