import type { RawNotification } from "./notification-service";
import type { appendDebugLog } from "./debug-log-service";

type CaptureDependencies = {
  save: (payload: RawNotification) => Promise<boolean>;
  log: typeof appendDebugLog;
  sync: () => Promise<unknown>;
  reportError: (error: unknown) => void;
};

/** Persist only enabled notifications; log and sync only if the insert succeeds. */
export async function processNotification(
  notification: string,
  deps: CaptureDependencies,
): Promise<void> {
  if (!notification) return;
  let stage = "parse";
  try {
    const parsed: RawNotification = JSON.parse(notification);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.app !== "string" ||
      !parsed.app
    )
      return;

    stage = "capture";
    const saved = await deps.save(parsed);
    if (!saved) return;

    stage = "log";
    await deps.log({
      source: "headless-task",
      message: `notification from ${parsed.app}`,
      data: parsed,
    });
    stage = "sync";
    await deps.sync();
  } catch (err) {
    await deps.log({
      level: "error",
      source: "headless-task",
      message: `Notification ${stage} failed`,
      // JSON errors and native errors may include excerpts of the raw payload.
      data: { errorType: err instanceof Error ? err.name : typeof err },
    });
    const error =
      stage === "parse" ? new Error("Invalid notification JSON") : err;
    deps.reportError(error);
    throw error;
  }
}
