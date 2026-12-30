import { parseNotification } from "./parse-notification";
import { reportError } from "@utils/error-reporter";
import { appendDebugLog } from "./debug-log-service";
import { saveNotification } from "./notification-service";
import { pushSync } from "./sync-service";

const headlessTask = async ({ notification }: { notification: string }) => {
  if (!notification) return;
  try {
    const parsed = parseNotification(notification);
    if (!(await saveNotification(parsed))) return;
    await appendDebugLog({
      source: "headless-task",
      message: `notification from ${parsed.app}`,
      data: parsed,
    });
    await pushSync();
  } catch (err) {
    // Do not log raw notification content when processing fails.
    await appendDebugLog({
      level: "error",
      source: "headless-task",
      message: "Failed to process notification",
      data: { errorType: err instanceof Error ? err.name : typeof err },
    });
    reportError(err);
    throw err;
  }
};

export default headlessTask;
