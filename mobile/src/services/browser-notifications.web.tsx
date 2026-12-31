import {
  getLocalDeviceId,
  registerDeviceApi,
  registerBrowserPush,
} from "@api/devices";
import { getClerkInstance } from "@clerk/expo";
import { config } from "@/src/config";
import { pullSync } from "@services/sync-service";
import { reportError } from "@utils/error-reporter";
import { useEffect, useState } from "react";
import { Button, Text, View, Pressable } from "react-native";

const base = config.apiBaseUrl.replace(/\/$/, "") + "/browser";

async function request(path: string, method = "GET") {
  const token = await getClerkInstance().session?.getToken();
  if (!token) throw new Error("Sign in required");
  const response = await fetch(base + path, {
    method,
    headers: {
      "X-Browser-Id": await getLocalDeviceId(),
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
  });
  if (!response.ok)
    throw new Error("Browser notifications: " + response.status);
  return response;
}

type Preview = {
  title: string;
  body: string;
  data: { notificationId: string };
};

export function BrowserNotifications() {
  const [previews, setPreviews] = useState<Preview[]>([]);
  useEffect(() => {
    if (!previews.length) return;
    const timer = setTimeout(() => setPreviews([]), 8000);
    return () => clearTimeout(timer);
  }, [previews]);

  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let delay = 1000;
    const retry = () => {
      if (stopped) return;
      timer = setTimeout(connect, delay + Math.random() * 500);
      delay = Math.min(30000, delay * 2);
    };
    const sync = () => {
      if (!stopped && !document.hidden) pullSync().catch(reportError);
    };
    let ready = false;
    const visibility = () => {
      if (ready && socket?.readyState === WebSocket.OPEN) {
        socket.send(document.hidden ? "hidden" : "visible");
      }
      sync();
    };
    async function connect() {
      try {
        await registerDeviceApi();
        if (stopped) return;
        const { ticket } = await (await request("/ticket", "POST")).json();
        if (stopped) return;
        const ws = new WebSocket(base.replace(/^http/, "ws") + "/socket");
        socket = ws;
        timer = setTimeout(() => ws.close(), 15000);
        ws.onopen = () => ws.send(ticket);
        ws.onmessage = ({ data }) => {
          if (stopped) return;
          if (data === "ready") {
            clearTimeout(timer);
            delay = 1000;
            ready = true;
            visibility();
            return;
          }
          if (data !== "sync" && !document.hidden) {
            try {
              const { notifications } = JSON.parse(data);
              if (Array.isArray(notifications)) {
                setPreviews((previous) =>
                  [...previous, ...notifications].slice(-3),
                );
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
    document.addEventListener("visibilitychange", visibility);
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  if (!previews.length) return null;
  return (
    <View
      style={{
        position: "absolute",
        top: 16,
        right: 16,
        width: 340,
        maxWidth: "92%",
        gap: 8,
        zIndex: 1000,
      }}
    >
      {previews.map(({ title, body, data }) => (
        <Pressable
          key={data.notificationId}
          accessibilityRole="button"
          accessibilityLabel={`Dismiss ${title}: ${body}`}
          onPress={() =>
            setPreviews((items) =>
              items.filter(
                (item) => item.data.notificationId !== data.notificationId,
              ),
            )
          }
          style={{ backgroundColor: "#182338", padding: 16, borderRadius: 14 }}
        >
          <Text
            accessibilityLiveRegion="polite"
            numberOfLines={1}
            style={{ color: "#fff", fontWeight: "700" }}
          >
            {title || "Notify Me"}
          </Text>
          <Text numberOfLines={4} style={{ color: "#e2e8f0", marginTop: 4 }}>
            {body}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export async function disableBrowserPush() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const sub = await registration?.pushManager.getSubscription();
  if (!sub) return;
  try {
    await request("/subscription", "DELETE");
  } finally {
    await sub.unsubscribe();
  }
}

export function BrowserPushControl() {
  const [key, setKey] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    )
      return;
    async function init() {
      const { publicKey } = await (await request("/key")).json();
      if (!publicKey) return;
      await navigator.serviceWorker.register("/notify-sw.js");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      setKey(publicKey);
      if (sub) {
        setEnabled(true);
        await registerBrowserPush(sub);
      }
    }
    init().catch(() =>
      setError(
        "Could not verify browser push. Try disabling and enabling it again.",
      ),
    );
  }, []);

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      if (enabled) {
        await disableBrowserPush();
        setEnabled(false);
      } else {
        if ((await Notification.requestPermission()) !== "granted") {
          setError(
            "Allow notifications in your browser settings to enable push.",
          );
          return;
        }
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        });
        try {
          await registerBrowserPush(sub);
          setEnabled(true);
        } catch (err) {
          await sub.unsubscribe();
          throw err;
        }
      }
    } catch {
      setError("Could not update browser push. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!key) return null;
  return (
    <View>
      {!enabled && (
        <Text>
          System notifications can show message text and verification codes on
          your lock screen.
        </Text>
      )}
      <Button
        disabled={busy}
        onPress={toggle}
        title={
          enabled
            ? "Disable browser notifications"
            : "Enable browser notifications"
        }
      />
      {error && <Text accessibilityRole="alert">{error}</Text>}
    </View>
  );
}
