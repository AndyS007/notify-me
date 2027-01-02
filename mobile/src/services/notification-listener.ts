import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

export type ListenerStatus = "denied" | "connected" | "disconnected";

type NativeNotificationListener = {
  getStatus(): ListenerStatus;
  requestReconnect(): void;
  openSettings(): void;
};

const listener =
  Platform.OS === "android"
    ? requireOptionalNativeModule<NativeNotificationListener>(
        "LocalNotificationListener",
      )
    : null;

export function getNotificationListenerStatus(): ListenerStatus {
  // iOS/web have no Android notification listener.
  if (Platform.OS !== "android") return "connected";
  return listener?.getStatus() ?? "denied";
}

export function requestNotificationReconnect(): void {
  listener?.requestReconnect();
}

export function openPermissionSettings(): void {
  listener?.openSettings();
}
