/** Browser APIs must be called directly from a user activation, not after setup awaits. */
export function requestSystemNotificationPermission(
  notifications: Pick<typeof Notification, "permission" | "requestPermission">,
): Promise<NotificationPermission> {
  return notifications.permission === "default"
    ? notifications.requestPermission()
    : Promise.resolve(notifications.permission);
}

type SocketMessage = {
  title?: string;
  body?: string;
  data?: { notificationId?: string };
};

export type SystemNotification = {
  title: string;
  body: string;
  tag: string;
};

/** Acknowledge only successful OS notification requests, never just receipt. */
export async function showSocketNotifications(
  frame: { deliveryId?: string; notifications: SocketMessage[] },
  show: (notification: SystemNotification) => Promise<void>,
  send: (message: string) => void,
): Promise<void> {
  const seen = new Set<string>();
  try {
    await Promise.all(
      frame.notifications.map(async (item) => {
        const id = item?.data?.notificationId;
        if (typeof id !== "string" || !id || seen.has(id)) return;
        seen.add(id);
        try {
          await show({
            title: item.title || "Notify Me",
            body: item.body || "New notifications are available.",
            tag: id,
          });
          if (frame.deliveryId) send(`shown:${frame.deliveryId}:${id}`);
        } catch {
          // The server falls back to Web Push for unacknowledged messages.
        }
      }),
    );
  } finally {
    if (frame.deliveryId) send(`done:${frame.deliveryId}`);
  }
}

/** Same tag as notify-sw.js so a late Web Push replaces rather than adds
 * another notification if the socket acknowledgement was lost. */
export async function showSystemNotification(
  registration: Pick<ServiceWorkerRegistration, "showNotification">,
  { title, body, tag }: SystemNotification,
) {
  const options = { body, tag, renotify: false };
  await registration.showNotification(title, options);
}
