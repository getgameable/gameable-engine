const BUCKET = 'gameable-imported-sog-v1';
const KEY_PREFIX = '/__gameable-imported-sog/v1/';
const TIME_HEADER = 'x-gameable-imported-at';
const TTL = 30 * 60 * 1000;
const MAX_BYTES = 128 * 1024 * 1024;
const CACHE_TIMEOUT_MS = 2000;

/**
 * Recognises the browser route for a same-origin imported full SOG archive.
 *
 * @param url The requested asset.
 * @returns Its absolute URL when it uses the imported world route, or undefined.
 */
export function importedSogUrl(url: string): URL | undefined {
  const page = (globalThis as { location?: Location }).location;
  if (!page) return undefined;
  const asset = new URL(url, page.href);
  if (
    asset.origin === page.origin &&
    /^\/game\/worlds\/(?:[a-z0-9]+-)*[a-z0-9]+\/place\/place\.sog$/.test(asset.pathname)
  ) {
    return asset;
  }
  return undefined;
}

/**
 * Reads a temporary candidate saved by the browser's same-origin world import form.
 * The registry must verify the bytes before use.
 *
 * @param url The resolved same-origin archive address.
 * @param sha256 The lowercase digest declared by the generated world.
 * @param callerSignal The caller's abort signal.
 * @returns Candidate bytes, or undefined when the upload handoff is unavailable.
 */
export async function readImportedSog(
  url: URL,
  sha256: string,
  callerSignal: AbortSignal | undefined,
): Promise<ArrayBuffer | undefined> {
  callerSignal?.throwIfAborted();
  const storage = (globalThis as { caches?: CacheStorage }).caches;
  if (storage === undefined) return undefined;
  const timeout = AbortSignal.timeout(CACHE_TIMEOUT_MS);
  const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
  let stopWaiting: (() => void) | undefined;
  try {
    const cacheKey = new URL(KEY_PREFIX + sha256, url.origin);
    const stopped = new Promise<undefined>((resolve) => {
      stopWaiting = () => {
        resolve(undefined);
      };
      signal.addEventListener('abort', stopWaiting, { once: true });
    });
    const candidate = storage.match(cacheKey.href, { cacheName: BUCKET });
    const bytes = await Promise.race([readCandidate(candidate, signal), stopped]);
    callerSignal?.throwIfAborted();
    return bytes;
  } catch {
    callerSignal?.throwIfAborted();
    // Cache Storage may be disabled or unavailable in the game frame. Keep the regular import path.
    return undefined;
  } finally {
    if (stopWaiting) signal.removeEventListener('abort', stopWaiting);
  }
}

/**
 * Validates a candidate's age and reads at most its declared size.
 *
 * @param candidate The pending Cache Storage lookup.
 * @param signal Aborts a slow lookup or body.
 * @returns The exact body, or undefined when the response is unusable.
 */
async function readCandidate(
  candidate: Promise<Response | undefined>,
  signal: AbortSignal,
): Promise<ArrayBuffer | undefined> {
  const cached = await candidate;
  if (!cached?.body) return undefined;
  const saved = cached.headers.get(TIME_HEADER) ?? '';
  const declared = cached.headers.get('content-length') ?? '';
  const length = /^\d+$/.test(declared) ? Number(declared) : NaN;
  const age = /^\d+$/.test(saved) ? Date.now() - Number(saved) : NaN;
  if (
    signal.aborted ||
    cached.status !== 200 ||
    !(age >= 0 && age < TTL) ||
    !Number.isSafeInteger(length) ||
    length <= 0 ||
    length > MAX_BYTES
  ) {
    void cached.body.cancel().catch(() => undefined);
    return undefined;
  }
  const bytes = new Uint8Array(length);
  const reader = cached.body.getReader();
  const cancel = (): void => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) return offset === length ? bytes.buffer : undefined;
      if (value.byteLength > length - offset) return undefined;
      bytes.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}
