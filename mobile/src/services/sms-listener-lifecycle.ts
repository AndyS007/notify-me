export type SmsMessage = { address: string; body: string };

type Subscription = { remove: () => void };

type Options = {
  hasPermission: () => Promise<boolean>;
  subscribe: (handler: (message: SmsMessage) => void) => Subscription | null;
  onMessage: (message: SmsMessage) => Promise<void>;
  onError: (error: unknown) => void;
};

/** Own one subscription for the authenticated session, including concurrent starts. */
export function createSmsListenerLifecycle({
  hasPermission,
  subscribe,
  onMessage,
  onError,
}: Options) {
  let sessionOpen = false;
  let generation = 0;
  let subscription: Subscription | null = null;
  let starting: Promise<boolean> | null = null;
  const writes = new Set<Promise<void>>();

  function start(): Promise<boolean> {
    if (!sessionOpen) return Promise.resolve(false);
    if (subscription) return Promise.resolve(true);
    if (starting) return starting;

    const current = generation;
    const attempt = hasPermission()
      .then((granted) => {
        if (!granted || current !== generation) return false;
        subscription = subscribe((message) => {
          // Ignore a late callback from a previous account/session.
          if (current !== generation) return;
          const write = onMessage(message).catch(onError);
          writes.add(write);
          void write.then(
            () => writes.delete(write),
            () => writes.delete(write),
          );
        });
        return subscription !== null;
      })
      .finally(() => {
        if (starting === attempt) starting = null;
      });
    starting = attempt;
    return attempt;
  }

  function open() {
    sessionOpen = true;
    return start();
  }

  async function close() {
    sessionOpen = false;
    generation++;
    starting = null;
    const previous = subscription;
    subscription = null;
    try {
      previous?.remove();
    } finally {
      // Sign-out can clear SQLite only after already-started writes finish.
      await Promise.allSettled(writes);
    }
  }

  return { open, start, close };
}
