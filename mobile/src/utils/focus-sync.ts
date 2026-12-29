/**
 * Suppress repeated navigation-triggered syncs across screens. Explicit sync
 * requests always execute (including push events and manual refreshes); their
 * success also satisfies a subsequent navigation focus.
 */
export function createFocusSync<T>(
  sync: () => Promise<T>,
  intervalMs: number,
  now = Date.now,
) {
  let pending = 0;
  let lastSuccess: number | undefined;

  async function run(): Promise<T> {
    pending++;
    try {
      const result = await sync();
      lastSuccess = now();
      return result;
    } finally {
      pending--;
    }
  }

  async function onFocus(): Promise<T | undefined> {
    if (
      pending > 0 ||
      (lastSuccess !== undefined && now() - lastSuccess < intervalMs)
    ) {
      return;
    }
    return run();
  }

  return { run, onFocus };
}
