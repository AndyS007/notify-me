import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import DeviceInfo from "react-native-device-info";
import { Platform } from "react-native";
import {
  api,
  type DeviceResponse,
  type RegisterDeviceRequest,
  type RegisterDeviceResponse,
  type UpdateDeviceRequest,
} from "./backend";
import { registerForPushTokenAsync } from "@services/push-service";

export type {
  RegisterDeviceRequest,
  RegisterDeviceResponse,
  DeviceResponse,
  UpdateDeviceRequest,
};

const DEVICES_QUERY_KEY = ["devices"] as const;

// ---- API helpers ----

let cachedDeviceId: string | null = null;

export async function getLocalDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId;
  if (Platform.OS === "web") {
    // DeviceInfo returns "unknown" for all browsers. Keep push toggles independent.
    const key = "notify-me-browser-id";
    cachedDeviceId = localStorage.getItem(key) ?? crypto.randomUUID();
    localStorage.setItem(key, cachedDeviceId);
    return cachedDeviceId;
  }
  cachedDeviceId = await DeviceInfo.getUniqueId();
  return cachedDeviceId;
}

let registrationPromise: Promise<RegisterDeviceResponse> | null = null;
let registeredId: string | null = null;

export function isDeviceRegistered(): boolean {
  return registeredId !== null;
}

export function waitForDeviceRegistration(): Promise<RegisterDeviceResponse> | null {
  return registrationPromise;
}

async function collectDeviceInfo(): Promise<RegisterDeviceRequest> {
  const [deviceId, deviceName] = await Promise.all([
    getLocalDeviceId(),
    DeviceInfo.getDeviceName(),
  ]);
  return {
    deviceId,
    deviceName: Platform.OS === "web" ? "Web browser" : deviceName,
    brand: DeviceInfo.getBrand(),
    model: DeviceInfo.getModel(),
    osName: DeviceInfo.getSystemName(),
    osVersion: DeviceInfo.getSystemVersion(),
    appVersion: DeviceInfo.getVersion(),
    platform: Platform.OS,
  };
}

export async function registerDeviceApi(): Promise<RegisterDeviceResponse> {
  if (registrationPromise) return registrationPromise;
  registrationPromise = (async () => {
    try {
      const body = await collectDeviceInfo();
      const result = await api.registerDevice(body);
      registeredId = result.id ?? null;
      return result;
    } catch (err) {
      registrationPromise = null;
      throw err;
    }
  })();
  return registrationPromise;
}

export function resetDeviceRegistration() {
  registrationPromise = null;
  registeredId = null;
}

export async function registerBrowserPush(sub: PushSubscription) {
  const { endpoint, keys } = sub.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth)
    throw new Error("Incomplete push subscription");
  await registerDeviceApi();
  await api.registerDevice({
    deviceId: await getLocalDeviceId(),
    platform: "web",
    webPush: { endpoint, p256dh: keys.p256dh, auth: keys.auth },
  });
}

export async function syncPushTokenAsync(): Promise<void> {
  if (Platform.OS === "web") return;
  if (registrationPromise) {
    await registrationPromise;
  } else if (!isDeviceRegistered()) {
    return;
  }

  const expoPushToken = await registerForPushTokenAsync();
  if (!expoPushToken || !isDeviceRegistered()) return;

  const deviceId = await getLocalDeviceId();
  await api.registerDevice({
    deviceId,
    platform: Platform.OS,
    expoPushToken,
  });
}

async function fetchDevices(): Promise<DeviceResponse[]> {
  return api.fetchDevices();
}

async function updateDeviceApi(
  id: string,
  body: UpdateDeviceRequest,
): Promise<DeviceResponse> {
  return api.updateDevice(id, body);
}

// ---- Hooks ----

export function useRegisterDevice() {
  return useMutation({
    mutationFn: () => registerDeviceApi(),
  });
}

export function useDevices() {
  return useQuery({
    queryKey: DEVICES_QUERY_KEY,
    queryFn: () => fetchDevices(),
  });
}

export function useDeleteDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteDevice(id),
    onSuccess: async (_, id) => {
      if (registeredId === id) {
        registrationPromise = null;
        registeredId = null;
      }
      await queryClient.cancelQueries({ queryKey: DEVICES_QUERY_KEY });
      queryClient.setQueryData<DeviceResponse[]>(DEVICES_QUERY_KEY, (old) =>
        old?.filter((device) => device.id !== id),
      );
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: DEVICES_QUERY_KEY });
    },
  });
}

export function useUpdateDevicePushEnabled() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, pushEnabled }: { id: string; pushEnabled: boolean }) =>
      updateDeviceApi(id, { pushEnabled }),
    onMutate: async ({ id, pushEnabled }) => {
      await queryClient.cancelQueries({ queryKey: DEVICES_QUERY_KEY });
      const previous =
        queryClient.getQueryData<DeviceResponse[]>(DEVICES_QUERY_KEY);
      queryClient.setQueryData<DeviceResponse[]>(DEVICES_QUERY_KEY, (old) =>
        old?.map((d) => (d.id === id ? { ...d, pushEnabled } : d)),
      );
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(DEVICES_QUERY_KEY, context.previous);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: DEVICES_QUERY_KEY });
    },
  });
}
