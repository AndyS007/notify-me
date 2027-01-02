import * as Crypto from "expo-crypto";
import { getLocalDeviceId } from "@api/devices";
import { db } from "@db";
import { notifications } from "@db/schema";
import { getAppInfo } from "./app-list-service";
import { canCaptureNotification } from "./app-settings-service";

export type RawNotification = {
  app: string;
  title: string;
  text: string;
  bigText: string;
};

export async function saveNotification(
  payload: RawNotification,
): Promise<boolean> {
  const packageName = typeof payload?.app === "string" ? payload.app : "";
  // Unknown / disabled packages must not be persisted or handled further.
  if (!(await canCaptureNotification(packageName))) return false;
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
  });
  return true;
}
