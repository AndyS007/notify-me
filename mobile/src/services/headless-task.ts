import { reportError } from "@utils/error-reporter";
import { appendDebugLog } from "./debug-log-service";
import { saveNotification } from "./notification-service";
import { processNotification } from "./notification-capture-task";
import { pushSync } from "./sync-service";

const headlessTask = ({ notification }: { notification: string }) =>
  processNotification(notification, {
    save: saveNotification,
    log: appendDebugLog,
    sync: pushSync,
    reportError,
  });

export default headlessTask;
