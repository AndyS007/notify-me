import type { RawNotification } from "./notification-service";

// The first-party listener emits only text fields. Keep legacy image keys
// out of persistence if an older queued payload is ever encountered.
export function parseNotification(json: string): RawNotification {
  return JSON.parse(json, (key, value) =>
    key === "icon" || key === "iconLarge" || key === "image"
      ? undefined
      : value,
  );
}
