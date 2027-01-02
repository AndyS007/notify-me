import { useCallback, useEffect, useRef, useState } from "react";
import {
  browserPushGeneration,
  browserRequest,
  disableBrowserPush,
  enableBrowserPush,
} from "@services/browser-push-api";
import { requestSystemNotificationPermission } from "@services/browser-system-notifications";

const OPT_OUT_KEY = "notify-me-browser-notifications-disabled";
export const BROWSER_NOTIFICATION_CONTROL_ID = "browser-notification-control";

export function isBrowserNotificationSupported() {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "Notification" in window &&
    "serviceWorker" in navigator
  );
}

function optedOut() {
  return localStorage.getItem(OPT_OUT_KEY) === "true";
}

/** Signed-in web permission lifecycle. No banner: the first trusted click
 * after setup requests the native browser dialog; Devices provides retry. */
export function useBrowserSystemNotifications() {
  const supported = isBrowserNotificationSupported();
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    supported ? Notification.permission : "denied",
  );
  const [disabled, setDisabled] = useState(() => supported && optedOut());
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [key, setKey] = useState<string>();
  const [subscribed, setSubscribed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const active = useRef(false);
  const attempted = useRef(false);

  useEffect(() => {
    if (!supported) return;
    active.current = true;
    let stopped = false;
    const epoch = browserPushGeneration();
    const current = () => !stopped && epoch === browserPushGeneration();
    async function init() {
      try {
        await navigator.serviceWorker.register("/notify-sw.js");
        const reg = await navigator.serviceWorker.ready;
        if (!current()) return;
        setRegistration(reg);
        let publicKey = "";
        try {
          ({ publicKey } = await (await browserRequest("/key")).json());
        } catch {
          if (current())
            setError("Background push is unavailable. Try again in Devices.");
        }
        if (!current()) return;
        setKey(publicKey);
        if (Notification.permission === "granted" && !optedOut()) {
          await enableBrowserPush(
            reg,
            publicKey,
            () => current() && !optedOut(),
            false,
          );
          if (current() && "PushManager" in window) {
            const sub = await reg.pushManager.getSubscription();
            if (current()) setSubscribed(!!sub);
          }
        }
      } catch {
        if (current()) {
          setError("Could not initialize browser notifications.");
          setKey("");
        }
      }
    }
    const refresh = () => {
      setPermission(Notification.permission);
      setDisabled(optedOut());
    };
    void init();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    // Permissions API support differs across browsers. Focus/visibility
    // checks remain the fallback where querying notification state fails.
    let status: PermissionStatus | undefined;
    navigator.permissions
      ?.query({ name: "notifications" })
      .then((result) => {
        if (!current()) return;
        status = result;
        status.addEventListener("change", refresh);
      })
      .catch(() => {});
    return () => {
      stopped = true;
      active.current = false;
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);
      status?.removeEventListener("change", refresh);
    };
  }, [supported]);

  const enable = useCallback(async () => {
    if (!supported || !registration || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    attempted.current = true;
    const epoch = browserPushGeneration();
    const current = () => active.current && epoch === browserPushGeneration();
    try {
      // No network or worker awaits before this call. Safari and Chrome
      // require user activation for the native permission dialog.
      const next = await requestSystemNotificationPermission(Notification);
      if (!current()) return;
      setPermission(next);
      if (next !== "granted") {
        if (next === "denied") {
          setError(
            "Allow notifications in your browser settings to enable alerts.",
          );
        }
        return;
      }
      localStorage.removeItem(OPT_OUT_KEY);
      setDisabled(false);
      let publicKey = key ?? "";
      if (!publicKey) {
        ({ publicKey } = await (await browserRequest("/key")).json());
        if (!current()) return;
        setKey(publicKey);
      }
      await enableBrowserPush(registration, publicKey, current, true);
      if (current() && "PushManager" in window) {
        const sub = await registration.pushManager.getSubscription();
        if (current()) setSubscribed(!!sub);
      }
      if (current() && !publicKey) {
        setError(
          "System alerts work while this tab is visible. Background push is unavailable.",
        );
      }
    } catch {
      if (current()) setError("Could not enable background push. Try again.");
    } finally {
      busyRef.current = false;
      if (active.current) setBusy(false);
    }
  }, [supported, registration, key]);

  useEffect(() => {
    if (
      !registration ||
      key === undefined ||
      disabled ||
      attempted.current ||
      permission === "denied" ||
      (permission === "granted" && subscribed)
    )
      return;
    const onClick = (event: MouseEvent) => {
      if (
        !event.isTrusted ||
        optedOut() ||
        (event.target instanceof Element &&
          event.target.closest("#" + BROWSER_NOTIFICATION_CONTROL_ID)) ||
        (navigator.userActivation && !navigator.userActivation.isActive)
      )
        return;
      document.removeEventListener("click", onClick, true);
      void enable();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [registration, key, disabled, permission, subscribed, enable]);

  const disable = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    localStorage.setItem(OPT_OUT_KEY, "true");
    setDisabled(true);
    try {
      await disableBrowserPush();
      if (active.current) setSubscribed(false);
    } catch {
      if (active.current)
        setError("Could not disable background push. Try again.");
    } finally {
      busyRef.current = false;
      if (active.current) setBusy(false);
    }
  }, []);

  return {
    supported,
    permission,
    registration,
    enabled: !!registration && permission === "granted" && !disabled,
    subscribed,
    busy,
    error,
    enable,
    disable,
  };
}
