import { getClerkInstance } from "@clerk/expo";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { parseNotificationTarget } from "@services/notification-tap";
import {
  pullSync,
  pullSyncOnFocus,
  syncTappedNotification,
} from "@services/sync-service";
import { reportError } from "@utils/error-reporter";

/** Keep detail history current, prioritizing a notification opened from a push. */
export function useAppNotificationSync(
  packageName: string,
  notificationId: string | undefined,
  revision: string | undefined,
  refresh: () => Promise<void>,
) {
  const [syncing, setSyncing] = useState(false);
  const lastTap = useRef<string | undefined>(undefined);
  const target = useMemo(
    () =>
      parseNotificationTarget({
        type: "notification",
        packageName,
        notificationId,
        revision:
          revision && /^\d+$/.test(revision) ? Number(revision) : undefined,
      }),
    [packageName, notificationId, revision],
  );

  useFocusEffect(
    useCallback(() => {
      refresh().catch(reportError);
      const key = target
        ? `${target.notificationId}:${target.revision}`
        : undefined;
      if (!target || lastTap.current === key) {
        setSyncing(false);
        pullSyncOnFocus().catch(reportError);
        return;
      }

      lastTap.current = key;
      let active = true;
      const sessionId = getClerkInstance().session?.id;
      const sameSession = () =>
        sessionId != null && getClerkInstance().session?.id === sessionId;
      setSyncing(true);

      void (async () => {
        try {
          await syncTappedNotification(target.notificationId, target.revision);
          if (active && sameSession()) await refresh();
        } catch (error) {
          // A new client may receive a push before the backend deploy finishes.
          // Fall back to the normal feed and keep the cached history visible.
          reportError(error);
          if (sameSession()) await pullSync().catch(reportError);
          if (active && sameSession()) await refresh().catch(reportError);
          return;
        } finally {
          if (active) setSyncing(false);
        }
        // The targeted GET doesn't move the incremental cursor. Pull the
        // normal feed too, but don't delay the first render for it.
        if (sameSession()) pullSync().catch(reportError);
      })();

      return () => {
        active = false;
      };
    }, [target, refresh]),
  );

  return syncing;
}
