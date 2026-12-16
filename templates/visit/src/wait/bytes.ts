/**
 * The bytes of the character's files as they arrive, for the wait's ring: the ring counts from the first ask, not from
 * the moment the engine's own loading begins (by then the first copy is often in, and the ring jumped from nothing to
 * half).
 *
 * @module
 */

/**
 * A fetch whose answers count their bytes as they arrive.
 *
 * @param under The fetch asked.
 * @param onBytes Told each piece's size as it arrives.
 * @returns The fetch: each answer as it came, its body counted on its way through.
 */
export function countingFetch(
  under: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
  onBytes: (bytes: number) => void,
): typeof fetch {
  return async (input, init) => {
    const response = await under(input, init);
    if (!response.ok || !response.body) return response;
    const count = new TransformStream<Uint8Array, Uint8Array>({
      transform(piece, out) {
        onBytes(piece.byteLength);
        out.enqueue(piece);
      },
    });
    const headers = new Headers(response.headers);
    // (the body passed on is the one the browser already unpacked, so what the line said of its size does not hold)
    headers.delete('content-encoding');
    headers.delete('content-length');
    const counted = new Response(response.body.pipeThrough(count), {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
    // (a new answer has no address of its own; the loader reads where its file came from)
    Object.defineProperty(counted, 'url', { value: response.url });
    return counted;
  };
}
