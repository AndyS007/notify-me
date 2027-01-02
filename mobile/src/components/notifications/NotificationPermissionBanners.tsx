import { PermissionBanner } from "@components/PermissionBanner";
import React from "react";
import { Platform } from "react-native";

type Props = {
  hasPermission: boolean | null;
  requestPermission: () => void;
  isListenerConnected: boolean | null;
  reconnectListener: () => void;
  hasSmsPermission: boolean | null;
  requestSmsPermission: () => void;
};

export function NotificationPermissionBanners({
  hasPermission,
  requestPermission,
  isListenerConnected,
  reconnectListener,
  hasSmsPermission,
  requestSmsPermission,
}: Props) {
  if (Platform.OS !== "android") return null;
  return (
    <>
      {hasPermission === false && (
        <PermissionBanner onPress={requestPermission} />
      )}

      {hasPermission === true && isListenerConnected === false && (
        <PermissionBanner
          onPress={reconnectListener}
          title="Notification listener disconnected"
          subtitle="Notification access is granted, but Android is not delivering notifications. Try reconnecting."
          buttonText="Reconnect"
        />
      )}

      {hasSmsPermission === false && (
        <PermissionBanner
          onPress={requestSmsPermission}
          title="Enable SMS access"
          subtitle="Grant SMS access and turn on SMS in App Settings to capture incoming text messages."
        />
      )}
    </>
  );
}
