type ForegroundState = {
  currentState: string | null | undefined;
  addEventListener(
    kind: "change",
    listener: (state: string) => void,
  ): { remove(): void };
};

/**
 * Recheck in both directions when returning to the app. While active, observe
 * permission changes and connection callbacks without background polling.
 * Recovery is requested only on entry/foreground, not on each poll.
 */
export function watchNotificationPermission(
  appState: ForegroundState,
  check: (recover?: boolean) => void,
): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const stopPolling = () => {
    clearInterval(timer);
    timer = undefined;
  };
  const onChange = (state: string | null | undefined) => {
    stopPolling();
    if (state !== "active") return;
    check(true);
    timer = setInterval(() => check(), 3000);
  };

  if (appState.currentState !== "active") check();
  onChange(appState.currentState);
  const subscription = appState.addEventListener("change", onChange);
  return () => {
    stopPolling();
    subscription.remove();
  };
}
