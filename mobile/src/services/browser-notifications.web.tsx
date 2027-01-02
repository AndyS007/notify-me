import { registerDeviceApi } from "@api/devices";
import { pullSync } from "@services/sync-service";
import { reportError } from "@utils/error-reporter";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { Button, Text, View } from "react-native";
import {
  BROWSER_NOTIFICATION_CONTROL_ID,
  useBrowserSystemNotifications,
} from "@hooks/use-browser-system-notifications";
import { browserApiBase, browserRequest } from "./browser-push-api";
import {
  showSocketNotifications,
  showSystemNotification,
} from "./browser-system-notifications";

export { disableBrowserPush } from "./browser-push-api";

type PushState = ReturnType<typeof useBrowserSystemNotifications>;
const BrowserNotificationContext = createContext<PushState | null>(null);

/** One per signed-in session. Centralize browser permission and system
 * notification delivery, independently of whatever screen is mounted. */
export function BrowserNotifications({ children }: { children: ReactNode }) {
  const push = useBrowserSystemNotifications();
  useBrowserSocket(push);
  return (
    <BrowserNotificationContext.Provider value={push}>
      {children}
    </BrowserNotificationContext.Provider>
  );
}

function useBrowserSocket({ registration, enabled }: PushState) {
  const state = useRef({ registration, enabled });
  state.current = { registration, enabled };
  const advertise = useRef(() => {});

  useEffect(() => {
    advertise.current();
  }, [enabled, registration]);

  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let delay = 1000;
    let ready = false;
    let systemProtocol = false;

    const retry = () => {
      if (stopped) return;
      timer = setTimeout(connect, delay + Math.random() * 500);
      delay = Math.min(30000, delay * 2);
    };
    const sync = () => {
      if (!stopped && !document.hidden) pullSync().catch(reportError);
    };
    const visibility = () => {
      if (ready && socket?.readyState === WebSocket.OPEN) {
        const eligible =
          state.current.enabled && Notification.permission === "granted";
        socket.send(
          document.hidden
            ? "hidden"
            : systemProtocol && eligible
              ? "visible-system"
              : "visible",
        );
      }
    };
    advertise.current = visibility;
    const onVisibility = () => {
      visibility();
      sync();
    };
    async function connect() {
      try {
        await registerDeviceApi();
        if (stopped) return;
        const { ticket } = await (
          await browserRequest("/ticket", "POST")
        ).json();
        if (stopped) return;
        const ws = new WebSocket(
          browserApiBase.replace(/^http/, "ws") + "/socket",
        );
        socket = ws;
        systemProtocol = false;
        timer = setTimeout(() => ws.close(), 15000);
        const send = (message: string) => {
          if (!stopped && socket === ws && ws.readyState === WebSocket.OPEN) {
            ws.send(message);
          }
        };
        ws.onopen = () => send(ticket);
        ws.onmessage = ({ data }) => {
          if (stopped || socket !== ws) return;
          if (data === "ready") {
            clearTimeout(timer);
            delay = 1000;
            ready = true;
            onVisibility();
            return;
          }
          if (data !== "sync") {
            try {
              const frame = JSON.parse(data);
              if (frame.systemNotifications === true) {
                systemProtocol = true;
                visibility();
              }
              if (Array.isArray(frame.notifications)) {
                void showSocketNotifications(
                  frame,
                  async (notification) => {
                    const current = state.current;
                    if (
                      stopped ||
                      !current.enabled ||
                      !current.registration ||
                      Notification.permission !== "granted"
                    ) {
                      throw new Error("System notification unavailable");
                    }
                    // Do not check document.hidden: the user may switch tabs
                    // after the server chose this one. The OS owns the alert.
                    await showSystemNotification(
                      current.registration,
                      notification,
                    );
                  },
                  send,
                ).catch(reportError);
              }
            } catch (error) {
              reportError(error);
            }
          }
          sync();
        };
        ws.onclose = () => {
          ready = false;
          clearTimeout(timer);
          retry();
        };
      } catch {
        retry();
      }
    }
    void connect();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      advertise.current = () => {};
      clearTimeout(timer);
      socket?.close();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
}

/** Optional explicit permission retry/disable, on Devices (never Home). */
export function BrowserPushControl() {
  const push = useContext(BrowserNotificationContext);
  if (!push?.supported) return null;
  const {
    permission,
    enabled,
    subscribed,
    busy,
    error,
    registration,
    enable,
    disable,
  } = push;
  return (
    <View nativeID={BROWSER_NOTIFICATION_CONTROL_ID} style={{ gap: 8 }}>
      <Text>
        System notifications can show message text and verification codes on
        your lock screen.
      </Text>
      {permission === "denied" ? (
        <Text>
          Allow notifications in your browser settings to enable alerts.
        </Text>
      ) : (
        <>
          <Button
            title={
              enabled
                ? "Disable browser notifications"
                : "Enable browser notifications"
            }
            disabled={busy || !registration}
            onPress={enabled ? disable : enable}
          />
          {enabled && !subscribed && (
            <Button
              title="Retry background notifications"
              disabled={busy}
              onPress={enable}
            />
          )}
        </>
      )}
      {error && <Text accessibilityRole="alert">{error}</Text>}
    </View>
  );
}
