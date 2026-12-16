/** Injectable browser facilities for game-file downloads. */
interface FetchGameFileOptions {
  /** Transport, before retries. */
  fetch?: typeof globalThis.fetch;
  /** Millisecond clock. */
  now?: () => number;
  /** Uniform value in [0, 1). */
  random?: () => number;
  /** Abortable delay; tests can resolve it without real timers. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Current connection state. */
  isOnline?: () => boolean;
  /** Target that dispatches the browser's online event. */
  onlineTarget?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  /** Called when a retry wait starts, with the attempts made so far. */
  onRetry?: (attempts: number) => void;
  /** Called with the number of attempts when the download settles. */
  onAttempts?: (attempts: number) => void;
}

const retryStatuses = new Set([408, 429, 500, 502, 503, 504]);

/**
 * A cancellation always stays recognisable, even with a custom signal reason.
 *
 * @param signal Cancelled operation's signal.
 * @returns The original AbortError, or a standard cancellation error.
 */
function abortError(signal: AbortSignal): DOMException {
  return signal.reason instanceof DOMException && signal.reason.name === 'AbortError'
    ? signal.reason
    : new DOMException('The operation was aborted.', 'AbortError');
}

/**
 * Delay with cleanup on cancellation.
 *
 * @param ms Delay in milliseconds.
 * @param signal Cancels the timer.
 * @returns Resolves after the delay.
 */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      reject(abortError(signal));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}

/**
 * Race cancellation even when an injected transport ignores its signal.
 *
 * @param pending Operation to await.
 * @param signal Cancels the wait.
 * @returns The operation's result, unless cancelled first.
 */
async function abortable<T>(pending: Promise<T>, signal?: AbortSignal | null): Promise<T> {
  if (!signal) return pending;
  let abort: () => void = () => undefined;
  const cancelled = new Promise<never>((_resolve, reject) => {
    abort = () => {
      reject(abortError(signal));
    };
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
  try {
    return await Promise.race([pending, cancelled]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

/**
 * Wait for a delay, or for reconnection with a bounded offline wait.
 *
 * @param ms Backoff delay while online.
 * @param signal Cancels the wait.
 * @param options Timing and connection facilities.
 * @returns Resolves when the next attempt can start.
 */
async function waitForRetry(
  ms: number,
  signal: AbortSignal | null | undefined,
  options: FetchGameFileOptions,
): Promise<void> {
  const offline = !(
    options.isOnline ??
    (() => (globalThis as { navigator?: { onLine?: boolean } }).navigator?.onLine !== false)
  )();
  const target = options.onlineTarget ?? (typeof window === 'undefined' ? undefined : window);
  const controller = new AbortController();
  const now = options.now ?? Date.now;
  const deadline = now() + (offline ? 30_000 : ms);
  let online: () => void = () => undefined;
  const reconnected = new Promise<void>((resolve) => {
    online = resolve;
  });
  if (offline) target?.addEventListener('online', online, { once: true });
  try {
    const timer = (options.sleep ?? sleep)(Math.max(0, deadline - now()), controller.signal);
    await abortable(offline ? Promise.race([timer, reconnected]) : timer, signal);
  } finally {
    target?.removeEventListener('online', online);
    controller.abort();
  }
}

/**
 * Download a game file with up to three attempts for transient connection failures.
 * HTTP errors other than 408, 429, 500, 502, 503 and 504 return immediately.
 * Retries use jittered backoff, honour numeric Retry-After (up to ten seconds),
 * and wait up to thirty seconds for reconnection when offline.
 *
 * @param url Game-file URL.
 * @param init Standard fetch options, including an optional abort signal.
 * @param options Injectable transport, timing and connection state; attempt reporting.
 * @returns The final response, including an unsuccessful HTTP response.
 * @example
 * ```ts
 * import { fetchGameFile } from 'gameable/assets';
 * const response = await fetchGameFile('/assets/arena.glb');
 * if (response.ok) console.log((await response.arrayBuffer()).byteLength);
 * ```
 */
export async function fetchGameFile(
  url: RequestInfo | URL,
  init?: RequestInit,
  options: FetchGameFileOptions = {},
): Promise<Response> {
  const signal =
    init?.signal ??
    (typeof Request !== 'undefined' && url instanceof Request ? url.signal : undefined);
  let attempts = 0;
  try {
    for (;;) {
      if (signal?.aborted) throw abortError(signal);
      attempts += 1;
      let response: Response | undefined;
      try {
        const transport = options.fetch ?? globalThis.fetch;
        // Called as the page would call fetch: no second argument when there are no options.
        response = await abortable(
          init === undefined ? transport(url) : transport(url, init),
          signal,
        );
      } catch (cause) {
        if (signal?.aborted) throw abortError(signal);
        // A page wrapper or iframe can reject with an error from another realm.
        // Its constructor differs, but the transport failure still needs retries.
        if (
          !(cause instanceof TypeError) &&
          (cause === null || typeof cause !== 'object' || !isNetworkLoadError(cause))
        )
          throw cause;
        if (attempts === 3) throw Object.assign(cause as Error, { attempts });
      }
      if (response && (!retryStatuses.has(response.status) || attempts === 3)) return response;
      const retryAfter = response?.headers.get('Retry-After');
      const seconds =
        retryAfter !== null && retryAfter !== undefined && /^\s*\d+(?:\.\d+)?\s*$/.test(retryAfter)
          ? Number(retryAfter)
          : NaN;
      const delay = Number.isFinite(seconds)
        ? Math.min(seconds * 1000, 10_000)
        : 500 * 3 ** (attempts - 1) * (0.5 + (options.random ?? Math.random)());
      // Release discarded HTTP bodies before starting another download.
      void response?.body?.cancel().catch(() => undefined);
      options.onRetry?.(attempts);
      await waitForRetry(delay, signal, options);
    }
  } finally {
    options.onAttempts?.(attempts);
  }
}

const networkFailureText =
  /GAMEABLE_ASSET_NETWORK|Failed to fetch|NetworkError|Load failed|ERR_INTERNET|ERR_NETWORK|network error|both async and sync fetching of the wasm failed/i;

/**
 * Recognise a game-file connection failure through transport text, markers and causes.
 *
 * @param error Any thrown value, optionally wrapping a network error.
 * @returns Whether the failure describes a game-file network failure.
 * @example
 * ```ts
 * import { isNetworkLoadError } from 'gameable/assets';
 * console.log(isNetworkLoadError(new Error('Bad model'))); // false
 * ```
 */
export function isNetworkLoadError(error: unknown): boolean {
  const seen = new Set<object>();
  if (typeof error === 'string') return networkFailureText.test(error);
  while (error !== null && typeof error === 'object' && !seen.has(error)) {
    seen.add(error);
    const current = error as {
      code?: unknown;
      attempts?: unknown;
      cause?: unknown;
      message?: unknown;
    };
    if (
      current.code === 'GAMEABLE_ASSET_NETWORK' ||
      (typeof current.message === 'string' && networkFailureText.test(current.message)) ||
      (error instanceof TypeError && typeof current.attempts === 'number')
    )
      return true;
    error = current.cause;
    if (typeof error === 'string') return networkFailureText.test(error);
  }
  return false;
}
