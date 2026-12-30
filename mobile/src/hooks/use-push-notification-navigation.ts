import * as Notifications from "expo-notifications";
import { useRootNavigationState, useRouter } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import {
  addPushReceivedListener,
  addPushResponseListener,
} from "@services/push-service";
import { createNotificationTapHandler } from "@services/notification-tap";
import { pullSync } from "@services/sync-service";
import { reportError } from "@utils/error-reporter";

/** Foreground deliveries sync; notification taps open their app's history. */
export function usePushNotificationNavigation(isSignedIn: boolean | undefined) {
  const router = useRouter();
  const ready = Boolean(useRootNavigationState()?.key);

  useEffect(() => {
    if (!isSignedIn || !ready || Platform.OS === "web") return;

    const sync = () => void pullSync().catch(reportError);
    const handleTap = createNotificationTapHandler(
      Notifications.DEFAULT_ACTION_IDENTIFIER,
      (target) =>
        router.navigate(
          {
            pathname: "/notifications/[packageName]",
            params: {
              packageName: target.packageName,
              notificationId: target.notificationId,
              revision: String(target.revision),
            },
          },
          { withAnchor: true },
        ),
      sync,
    );

    const onResponse = (response: Notifications.NotificationResponse) => {
      if (!handleTap(response)) return;
      // Only clear the response we consumed, not a newer pending tap.
      if (
        Notifications.getLastNotificationResponse()?.notification.request
          .identifier === response.notification.request.identifier
      ) {
        Notifications.clearLastNotificationResponse();
      }
    };

    const received = addPushReceivedListener(sync);
    const responses = addPushResponseListener(onResponse);
    // The listener alone may miss the tap that cold-started the JS runtime.
    const initial = Notifications.getLastNotificationResponse();
    if (initial) onResponse(initial);

    return () => {
      received.remove();
      responses.remove();
    };
  }, [isSignedIn, ready, router]);
}
