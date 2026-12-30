import type { NotificationResponse } from "expo-notifications";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseNotificationTarget(data: Record<string, unknown> = {}) {
  const { packageName, notificationId, revision } = data;
  if (
    data.type !== "notification" ||
    typeof packageName !== "string" ||
    !/^[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)*$/.test(packageName) ||
    typeof notificationId !== "string" ||
    !UUID.test(notificationId) ||
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0
  ) {
    return null;
  }
  return { packageName, notificationId, revision };
}

export type NotificationTarget = NonNullable<
  ReturnType<typeof parseNotificationTarget>
>;

/** The startup response and live listener can deliver the same tap. */
export function createNotificationTapHandler(
  defaultAction: string,
  navigate: (target: NotificationTarget) => void,
  fallback: () => void,
) {
  let lastHandled: string | undefined;
  return (response: NotificationResponse) => {
    if (response.actionIdentifier !== defaultAction) return false;
    const request = response.notification.request;
    if (request.identifier === lastHandled) return false;
    const target = parseNotificationTarget(request.content.data);
    if (target) navigate(target);
    else fallback();
    lastHandled = request.identifier;
    return true;
  };
}
