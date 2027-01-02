import { useState, useCallback, useEffect } from "react";
import { AppState, Platform } from "react-native";
import {
  getNotificationListenerStatus,
  openPermissionSettings,
  requestNotificationReconnect,
  type ListenerStatus,
} from "@services/notification-listener";
import { reportError } from "@utils/error-reporter";
import { watchNotificationPermission } from "@services/notification-permission-monitor";

export function usePermission() {
  const [status, setStatus] = useState<ListenerStatus | null>(null);

  const check = useCallback((recover = false) => {
    try {
      const current = getNotificationListenerStatus();
      setStatus(current);
      if (recover && current === "disconnected") {
        requestNotificationReconnect();
      }
    } catch (error) {
      reportError(error);
    }
  }, []);

  const reconnect = useCallback(() => check(true), [check]);

  useEffect(() => {
    if (Platform.OS !== "android") {
      check();
      return;
    }

    return watchNotificationPermission(AppState, check);
  }, [check]);

  return {
    hasPermission: status === null ? null : status !== "denied",
    isListenerConnected: status === null ? null : status === "connected",
    request: openPermissionSettings,
    reconnect,
  };
}
