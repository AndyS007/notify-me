import { Platform } from "react-native";
import * as Crypto from "expo-crypto";
import RNAndroidNotificationListener from "react-native-android-notification-listener";
import { getLocalDeviceId } from "@api/devices";
import { db } from "@db";
import { notifications } from "@db/schema";
import { queryForwardingPaused } from "@db/notification-forwarding";
import { getAppInfo } from "./app-list-service";
import { isAppEnabled } from "./app-settings-service";

export type RawNotification = {
  app: string;
  title: string;
  titleBig: string;
  text: string;
  subText: string;
  summaryText: string;
  bigText: string;
  audioContentsURI: string;
  imageBackgroundURI: string;
  extraInfoText: string;
  groupedMessages: { title: string; text: string }[];
};

export async function getPermissionStatus(): Promise<string> {
  // iOS has no equivalent to Android's NotificationListenerService — report
  // authorized so the permission banner never appears on iOS.
  if (Platform.OS !== "android") return "authorized";
  return RNAndroidNotificationListener.getPermissionStatus();
}

export function openPermissionSettings(): void {
  if (Platform.OS !== "android") return;
  RNAndroidNotificationListener.requestPermission();
}

export async function saveNotification(
  payload: RawNotification,
): Promise<boolean> {
  const packageName = typeof payload?.app === "string" ? payload.app : "";
  // Unknown / disabled packages must not be persisted or handled further.
  if (!(await isAppEnabled(packageName))) return false;
  const title = typeof payload.title === "string" ? payload.title : "";
  const text =
    (typeof payload.text === "string" && payload.text) ||
    (typeof payload.bigText === "string" && payload.bigText) ||
    "";
  if (!title.trim() && !text.trim()) return false;

  const deviceId = await getLocalDeviceId();
  const appInfo = await getAppInfo(packageName);
  const now = Date.now();
  await db.insert(notifications).values({
    clientId: Crypto.randomUUID(),
    deviceId,
    packageName,
    appName: appInfo?.appName ?? "",
    title,
    text,
    timestamp: now,
    updatedAt: now,
    suppressPush: (await queryForwardingPaused(db)) ? 1 : 0,
  });
  return true;
}
