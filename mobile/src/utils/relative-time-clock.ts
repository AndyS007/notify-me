type ForegroundState = {
  currentState: string | null | undefined;
  addEventListener(
    kind: "change",
    listener: (state: string) => void,
  ): { remove(): void };
};

// One low-frequency clock per focused list, not a timer per row or a DB poll.
const UPDATE_INTERVAL = 30_000;

export function watchRelativeTimeClock(
  appState: ForegroundState,
  update: (now: number) => void,
): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    clearInterval(timer);
    timer = undefined;
  };
  const tick = () => update(Date.now());
  const onChange = (state: string | null | undefined) => {
    stop();
    if (state != null && state !== "active") return;
    // Catch up immediately when coming back from the background or another
    // screen, even if the summary data has not changed.
    tick();
    timer = setInterval(tick, UPDATE_INTERVAL);
  };

  onChange(appState.currentState);
  const subscription = appState.addEventListener("change", onChange);
  return () => {
    stop();
    subscription.remove();
  };
}
