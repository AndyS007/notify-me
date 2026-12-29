import { usePermission } from "@hooks/use-permission";
import { useSmsPermission } from "@hooks/use-sms-permission";
import { startSmsListener } from "@services/sms-listener";
import { reportError } from "@utils/error-reporter";
import { useCallback, useEffect } from "react";
import { Platform } from "react-native";

/** Manage Android capture permissions and the SMS listener. */
export function useNotificationPermissions(triggerPushSync: () => void) {
  const { hasPermission, request, recheck } = usePermission();
  const {
    hasPermission: hasSmsPermission,
    request: requestSms,
    recheck: recheckSms,
  } = useSmsPermission();

  useEffect(() => {
    if (Platform.OS !== "android" || hasPermission) return;
    const id = setInterval(recheck, 3000);
    return () => clearInterval(id);
  }, [hasPermission, recheck]);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    if (hasSmsPermission) {
      startSmsListener(triggerPushSync).catch((err) => reportError(err));
      return;
    }
    const id = setInterval(recheckSms, 3000);
    return () => clearInterval(id);
  }, [hasSmsPermission, recheckSms, triggerPushSync]);

  const handleRequestSms = useCallback(async () => {
    const granted = await requestSms();
    if (granted) {
      startSmsListener(triggerPushSync).catch((err) => reportError(err));
    }
  }, [requestSms, triggerPushSync]);

  return {
    hasPermission,
    requestPermission: request,
    hasSmsPermission,
    requestSmsPermission: handleRequestSms,
  };
}
