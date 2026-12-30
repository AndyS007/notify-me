import { getLocalDeviceId } from "@api/devices";
import { getClerkInstance } from "@clerk/expo";
import { config } from "@/src/config";
import { pullSync } from "@services/sync-service";
import { reportError } from "@utils/error-reporter";
import { useEffect, useState } from "react";
import { Button, Text, View } from "react-native";

const base = config.apiBaseUrl.replace(/\/$/, "") + "/browser";

async function request(path: string, method = "GET", body?: PushSubscription) {
  const token = await getClerkInstance().session?.getToken();
  if (!token) throw new Error("Sign in required");
  const response = await fetch(base + path, {
    method,
    headers: {
      "X-Browser-Id": await getLocalDeviceId(),
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body:
      body &&
      JSON.stringify({ ...body.toJSON(), deviceId: await getLocalDeviceId() }),
  });
  if (!response.ok)
    throw new Error("Browser notifications: " + response.status);
  return response;
}

export function useBrowserNotifications(userId?: string | null) {
  useEffect(() => {
    if (!userId) return;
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
        const { ticket } = await (await request("/ticket", "POST")).json();
        if (stopped) return;
        const ws = new WebSocket(base.replace(/^http/, "ws") + "/socket");
        socket = ws;
        timer = setTimeout(() => ws.close(), 15000);
        ws.onopen = () => ws.send(ticket);
        ws.onmessage = ({ data }) => {
          if (data === "ready") {
            clearTimeout(timer);
            delay = 1000;
            ready = true;
            visibility();
          } else if (data === "sync") sync();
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
  }, [userId]);
}

export async function disableBrowserPush() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const sub = await registration?.pushManager.getSubscription();
  if (!sub) return;
  try {
    await request("/subscription", "DELETE", sub);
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
        await request("/subscription", "PUT", sub);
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
          await request("/subscription", "PUT", sub);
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
