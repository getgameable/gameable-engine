const PROBE_BYTES = 1024 * 1024;
const MIN_BYTES = 16 * 1024 * 1024;
const MAX_BYTES = 128 * 1024 * 1024;
const PARTS = 4;

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * Downloads large world SOG archives through bounded byte ranges when the origin can validate them.
 *
 * @param fetch The same network transport as an ordinary asset cache miss.
 * @param input The original request's address.
 * @param url The resolved, same-origin world archive address.
 * @param init The original request options.
 * @returns A full response.
 */
export async function fetchWorldSog(
  fetch: Fetch,
  input: string | URL,
  url: URL,
  init: RequestInit,
): Promise<Response> {
  // Header conditions belong to the original request, not an independent range probe.
  const requestHeaders = new Headers(init.headers);
  if ([...requestHeaders.keys()].some((name) => name.startsWith('if-'))) {
    return fetch(input, init);
  }

  const controller = new AbortController();
  const signal = init.signal
    ? AbortSignal.any([init.signal, controller.signal])
    : controller.signal;
  const range = (start: number, end: number, validator?: string): Promise<Response> => {
    const headers = new Headers(requestHeaders);
    headers.set('range', `bytes=${String(start)}-${String(end)}`);
    if (validator) headers.set('if-range', validator);
    return fetch(input, { ...init, headers, signal, redirect: 'error' });
  };

  try {
    signal.throwIfAborted();
    const probe = await range(0, PROBE_BYTES - 1);
    // Servers that ignore Range often already sent the complete ordinary response.
    if (probe.status === 200 && sameUrl(probe, url) && !probe.headers.has('content-range')) {
      return probe;
    }
    const total = Number(
      /^bytes 0-\d+\/(\d+)$/.exec(probe.headers.get('content-range') ?? '')?.[1],
    );
    const etag = probe.headers.get('etag');
    const modified = probe.headers.get('last-modified');
    const validator =
      etag && /^"[^"]+"$/.test(etag) ? etag : viteLastModified(etag, modified, total);
    if (
      !validator ||
      !Number.isSafeInteger(total) ||
      total < MIN_BYTES ||
      total > MAX_BYTES ||
      !matches(probe, url, 0, PROBE_BYTES - 1, total, etag, modified)
    ) {
      void probe.body?.cancel().catch(() => undefined);
      throw new Error('Unsupported world SOG range response');
    }

    const bytes = new Uint8Array(total);
    await readPart(probe, bytes, 0, PROBE_BYTES - 1, signal);
    const rest = total - PROBE_BYTES;
    await Promise.all(
      Array.from({ length: PARTS }, async (_, index) => {
        const start = PROBE_BYTES + Math.floor((index * rest) / PARTS);
        const end = PROBE_BYTES + Math.floor(((index + 1) * rest) / PARTS) - 1;
        const response = await range(start, end, validator);
        if (!matches(response, url, start, end, total, etag, modified)) {
          void response.body?.cancel().catch(() => undefined);
          throw new Error('World SOG range did not match the original response');
        }
        await readPart(response, bytes, start, end, signal);
      }),
    );
    signal.throwIfAborted();
    const headers = new Headers(probe.headers);
    headers.delete('content-range');
    headers.set('content-length', String(total));
    // Response's typed-array constructor copies the assembled archive. Transfer it as one stream chunk.
    const body = new ReadableStream<Uint8Array>({
      start(stream) {
        stream.enqueue(bytes);
        stream.close();
      },
    });
    return new Response(body, { headers });
  } catch {
    // Stop every other part before retrying, including unconsumed full responses to If-Range.
    controller.abort();
    init.signal?.throwIfAborted();
    return fetch(input, init);
  }
}

/**
 * Checks that the response has stayed on the original path.
 *
 * @param response The response, which synthetic transports can return without a URL.
 * @param url The expected URL.
 * @returns Whether the response stayed on that URL.
 */
function sameUrl(response: Response, url: URL): boolean {
  return !response.redirected && (response.url === '' || response.url === url.href);
}

/**
 * Imported worlds served by Vite are validated by both its weak size/mtime tag (with millisecond
 * precision) and its matching HTTP modification date. Only that known weak-tag format is allowed.
 *
 * @param etag The response's ETag.
 * @param modified The response's Last-Modified date.
 * @param total The full archive size.
 * @returns The date to send as If-Range, or null when the validators do not agree.
 */
function viteLastModified(
  etag: string | null,
  modified: string | null,
  total: number,
): string | null {
  const mtime = Number(/^W\/"\d+-(\d+)"$/.exec(etag ?? '')?.[1]);
  if (etag !== `W/"${String(total)}-${String(mtime)}"` || modified === null) return null;
  const modifiedTime = Date.parse(modified);
  return modifiedTime === Math.floor(mtime / 1000) * 1000 ? modified : null;
}

/**
 * Checks a range's identity and boundaries before accepting any bytes.
 *
 * @param response The response for this part.
 * @param url The archive's URL.
 * @param start The first byte requested.
 * @param end The last byte requested.
 * @param total The full archive size.
 * @param etag The ETag from the first response.
 * @param modified The Last-Modified date from the first response.
 * @returns Whether the response is an exact match.
 */
function matches(
  response: Response,
  url: URL,
  start: number,
  end: number,
  total: number,
  etag: string | null,
  modified: string | null,
): boolean {
  const encoding = response.headers.get('content-encoding');
  return (
    response.status === 206 &&
    sameUrl(response, url) &&
    response.headers.get('content-range') ===
      `bytes ${String(start)}-${String(end)}/${String(total)}` &&
    response.headers.get('etag') === etag &&
    response.headers.get('last-modified') === modified &&
    (encoding === null || encoding.toLowerCase() === 'identity')
  );
}

/**
 * Copies the exact part into the shared output without buffering a second copy.
 *
 * @param response The validated range response.
 * @param bytes The output archive.
 * @param start The first output byte.
 * @param end The last output byte.
 * @param signal The shared abort signal for the download.
 * @returns A promise that resolves only when the complete part has arrived.
 */
async function readPart(
  response: Response,
  bytes: Uint8Array,
  start: number,
  end: number,
  signal: AbortSignal,
): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Missing world SOG range body');
  const cancel = (): void => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  let offset = start;
  try {
    signal.throwIfAborted();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.byteLength > end + 1 - offset) throw new Error('World SOG range is too long');
      bytes.set(value, offset);
      offset += value.byteLength;
    }
    signal.throwIfAborted();
    if (offset !== end + 1) throw new Error('World SOG range is incomplete');
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}
