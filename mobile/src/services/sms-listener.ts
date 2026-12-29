import { Platform } from "react-native";
import * as Crypto from "expo-crypto";
import { reportError } from "@utils/error-reporter";
// The library ships no TypeScript declarations; per project convention we do
// not fabricate one — everything below is typed as `any`.
import {
  checkIfHasSMSPermission,
  requestReadSMSPermission,
  startReadSMS,
  stopReadSMS,
  // @ts-expect-error The SMS package has no declarations.
} from "@maniac-tech/react-native-expo-read-sms";
import { db } from "@db";
import { notifications } from "@db/schema";
import { queryForwardingPaused } from "@db/notification-forwarding";
import { SMS_APP_NAME, SMS_PACKAGE_NAME } from "@db/app-settings";
import { isAppEnabled } from "./app-settings-service";
import { getLocalDeviceId } from "@api/devices";

export type SmsPermissionStatus = {
  hasReceiveSmsPermission: boolean;
  hasReadSmsPermission: boolean;
};

export async function getSmsPermissionStatus(): Promise<SmsPermissionStatus> {
  if (Platform.OS !== "android") {
    return { hasReceiveSmsPermission: false, hasReadSmsPermission: false };
  }
  return checkIfHasSMSPermission();
}

export async function requestSmsPermission(): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  return requestReadSMSPermission();
}

/**
 * The native module delivers each SMS as the output of Java's
 * `Arrays.toString(new String[]{ address, body })`, e.g.
 * `"[+15551234567, hello world]"`. Parse it into the two fields.
 */
function parseNativeSmsPayload(raw: string): { address: string; body: string } {
  let inner = raw;
  if (inner.startsWith("[") && inner.endsWith("]")) {
    inner = inner.slice(1, -1);
  }
  // Arrays.toString separator is ", ". Body may contain commas, so split on
  // the FIRST occurrence only.
  const sepIdx = inner.indexOf(", ");
  if (sepIdx === -1) {
    return { address: inner.trim(), body: "" };
  }
  const address = inner.slice(0, sepIdx).trim();
  const body = inner.slice(sepIdx + 2);
  return {
    address: address === "null" ? "" : address,
    body: body === "null" ? "" : body,
  };
}

async function persistSms(address: string, body: string): Promise<boolean> {
  if (!address && !body) return false;
  if (!(await isAppEnabled(SMS_PACKAGE_NAME))) return false;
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
    suppressPush: (await queryForwardingPaused(db)) ? 1 : 0,
  });
  return true;
}

let listening = false;

/**
 * Starts listening for inbound SMS. Idempotent — a second call is a no-op.
 * Returns true when the listener is actively running (permission granted).
 */
export async function startSmsListener(
  onMessage?: () => void,
): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  if (listening) return true;

  const { hasReadSmsPermission, hasReceiveSmsPermission } =
    await getSmsPermissionStatus();
  if (!hasReadSmsPermission || !hasReceiveSmsPermission) return false;

  startReadSMS((status: string, sms: string) => {
    if (status !== "success" || typeof sms !== "string" || !sms) return;
    try {
      const { address, body } = parseNativeSmsPayload(sms);
      persistSms(address, body)
        .then((saved) => {
          if (saved) onMessage?.();
        })
        .catch((err) => reportError(err));
    } catch (err) {
      reportError(err);
    }
  });

  listening = true;
  return true;
}

export function stopSmsListener(): void {
  if (Platform.OS !== "android") return;
  if (!listening) return;
  stopReadSMS();
  listening = false;
}

export function isSmsListenerActive(): boolean {
  return listening;
}
