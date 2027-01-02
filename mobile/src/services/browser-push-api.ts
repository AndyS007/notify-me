import { getLocalDeviceId, registerBrowserPush } from "@api/devices";
import { getClerkInstance } from "@clerk/expo";
import { config } from "@/src/config";
import { Mutex } from "async-mutex";

export const browserApiBase = config.apiBaseUrl.replace(/\/$/, "") + "/browser";

export async function browserRequest(path: string, method = "GET") {
  const token = await getClerkInstance().session?.getToken();
  if (!token) throw new Error("Sign in required");
  const response = await fetch(browserApiBase + path, {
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

const subscriptionLock = new Mutex();
let generation = 0;
export const browserPushGeneration = () => generation;

export async function enableBrowserPush(
  registration: ServiceWorkerRegistration,
  key: string,
  current: () => boolean,
  create: boolean,
) {
  await subscriptionLock.runExclusive(async () => {
    if (!current() || !("PushManager" in window) || !key) return;
    let sub = await registration.pushManager.getSubscription();
    if (!current()) return;
    if (!sub && create) {
      sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      });
    }
    if (!sub) return;
    if (!current()) {
      await sub.unsubscribe();
      return;
    }
    try {
      await registerBrowserPush(sub);
    } catch (error) {
      await sub.unsubscribe();
      throw error;
    }
  });
}

export async function disableBrowserPush() {
  ++generation; // invalidate requests that are still waiting for permission
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
  await subscriptionLock.runExclusive(async () => {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const sub = await registration?.pushManager.getSubscription();
    try {
      await browserRequest("/subscription", "DELETE");
    } finally {
      await sub?.unsubscribe();
    }
  });
}
