import { requireOptionalNativeModule, type EventSubscription } from "expo";
import * as Crypto from "expo-crypto";
import { PermissionsAndroid, Platform } from "react-native";
import { reportError } from "@utils/error-reporter";
import { db } from "@db";
import { notifications } from "@db/schema";
import { SMS_APP_NAME, SMS_PACKAGE_NAME } from "@db/app-settings";
import { getLocalDeviceId } from "@api/devices";
import { canCaptureNotification } from "./app-settings-service";
import { pushSync } from "./sync-service";
import {
  createSmsListenerLifecycle,
  type SmsMessage,
} from "./sms-listener-lifecycle";

type SmsModule = {
  start(): boolean;
  stop(): void;
  addListener(
    event: "onSmsReceived",
    handler: (message: SmsMessage) => void,
  ): EventSubscription;
};

const nativeSms =
  Platform.OS === "android"
    ? requireOptionalNativeModule<SmsModule>("LocalSmsListener")
    : null;

export async function hasSmsPermission(): Promise<boolean> {
  if (!nativeSms) return false;
  return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECEIVE_SMS);
}

export async function requestSmsPermission(): Promise<boolean> {
  if (!nativeSms) return false;
  return (
    (await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.RECEIVE_SMS,
    )) === PermissionsAndroid.RESULTS.GRANTED
  );
}

async function saveSms({ address, body }: SmsMessage) {
  if (!address && !body) return;
  if (!(await canCaptureNotification(SMS_PACKAGE_NAME))) return;
  const deviceId = await getLocalDeviceId();
  const now = Date.now();
  await db.insert(notifications).values({
    clientId: Crypto.randomUUID(),
    deviceId,
    packageName: SMS_PACKAGE_NAME,
    appName: SMS_APP_NAME,
    title: address,
    text: body,
    timestamp: now,
    updatedAt: now,
  });
  // Do not hold the listener lifecycle open while waiting on network sync.
  void pushSync().catch(reportError);
}

const lifecycle = createSmsListenerLifecycle({
  hasPermission: hasSmsPermission,
  subscribe(handler) {
    if (!nativeSms) return null;
    const subscription = nativeSms.addListener("onSmsReceived", handler);
    try {
      if (nativeSms.start()) {
        return {
          remove() {
            try {
              nativeSms.stop();
            } finally {
              subscription.remove();
            }
          },
        };
      }
    } catch (error) {
      subscription.remove();
      throw error;
    }
    subscription.remove();
    return null;
  },
  onMessage: saveSms,
  onError: reportError,
});

// The authenticated layout owns the session; permission UI may retry start.
export const openSmsListenerSession = lifecycle.open;
export const startSmsListener = lifecycle.start;
export const closeSmsListenerSession = lifecycle.close;
