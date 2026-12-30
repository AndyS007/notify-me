import { useCallback, useEffect, useState } from "react";
import { hasSmsPermission, requestSmsPermission } from "@services/sms-listener";
import { reportError } from "@utils/error-reporter";

export function useSmsPermission() {
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);

  const check = useCallback(async () => {
    try {
      setHasPermission(await hasSmsPermission());
    } catch (error) {
      reportError(error);
      setHasPermission(false);
    }
  }, []);

  const request = useCallback(async () => {
    try {
      const granted = await requestSmsPermission();
      setHasPermission(granted);
      return granted;
    } catch (error) {
      reportError(error);
      setHasPermission(false);
      return false;
    }
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  return { hasPermission, request, recheck: check };
}
