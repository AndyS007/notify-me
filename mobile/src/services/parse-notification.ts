import type { RawNotification } from "./notification-service";

// The native listener includes Base64 images outside the typed payload.
// Drop them before either persistence path sees the notification.
export function parseNotification(json: string): RawNotification {
  return JSON.parse(json, (key, value) =>
    key === "icon" || key === "iconLarge" || key === "image"
      ? undefined
      : value,
  );
}
