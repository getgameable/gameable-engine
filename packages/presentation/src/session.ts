/**
 * Reverse-order asynchronous cleanup, also used for failed boots.
 *
 * @returns A lifetime whose disposal runs once and awaits every registered cleanup.
 */
export function createSession() {
  const stack: (() => void | Promise<void>)[] = [];
  let pending: Promise<void> | undefined;
  return {
    use(cleanup: () => void | Promise<void>) {
      if (pending) throw new Error('Session is disposing');
      stack.push(cleanup);
    },
    dispose(): Promise<void> {
      return (pending ??= Promise.resolve().then(async () => {
        const errors: unknown[] = [];
        while (stack.length) {
          try {
            const cleanup = stack.pop();
            if (cleanup) await cleanup();
          } catch (error) {
            errors.push(error);
          }
        }
        if (errors.length) throw new AggregateError(errors, 'Session cleanup failed');
      }));
    },
  };
}

/**
 * Serialize menu, boot and complete cleanup; a rejoin retains the last intent.
 *
 * @param options Validated configuration and caller-owned host callbacks.
 * @param options.choose Deliver the selected session intent, or end the loop with undefined.
 * @param options.boot Run one session and register resources as they are acquired.
 * @param options.failed Handle a failed boot after its cleanup has finished.
 * @param options.initial Direct-link intent, used before showing the menu.
 */
export async function runSessions<T>(options: {
  choose(): Promise<T | undefined>;
  boot(intent: T, lifetime: ReturnType<typeof createSession>): Promise<'menu' | 'rejoin' | 'stop'>;
  failed(error: unknown): Promise<'menu' | 'stop'>;
  initial?: T;
}) {
  let intent = options.initial;
  for (;;) {
    intent ??= await options.choose();
    if (intent === undefined) return;
    const lifetime = createSession();
    let next: 'menu' | 'rejoin' | 'stop';
    try {
      next = await options.boot(intent, lifetime);
    } catch (error) {
      await lifetime.dispose();
      next = await options.failed(error);
    }
    await lifetime.dispose();
    if (next === 'stop') return;
    if (next === 'menu') intent = undefined;
  }
}
