import { usePermission } from "@hooks/use-permission";
import { useSmsPermission } from "@hooks/use-sms-permission";
import { startSmsListener } from "@services/sms-listener";
import { reportError } from "@utils/error-reporter";
import { useEffect } from "react";
import { Platform } from "react-native";

/** Manage Android capture permissions and the SMS listener. */
export function useNotificationPermissions() {
  const { hasPermission, isListenerConnected, request, reconnect } =
    usePermission();
  const {
    hasPermission: hasSmsPermission,
    request: requestSms,
    recheck: recheckSms,
  } = useSmsPermission();

  useEffect(() => {
    if (Platform.OS !== "android") return;
    if (hasSmsPermission) {
      startSmsListener().catch(reportError);
      return;
    }
    const id = setInterval(recheckSms, 3000);
    return () => clearInterval(id);
  }, [hasSmsPermission, recheckSms]);

  return {
    hasPermission,
    requestPermission: request,
    isListenerConnected,
    reconnectListener: reconnect,
    hasSmsPermission,
    requestSmsPermission: requestSms,
  };
}
