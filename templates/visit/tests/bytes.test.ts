/** The bytes of the character's files as they arrive, for the wait's ring (src/wait/bytes.ts). */
import { describe, expect, it } from 'vitest';

import { countingFetch } from '../src/wait/bytes';

const ADDRESS = 'https://cc.example/companion/public/acme/nova/files/l512-1/character.psp';

/** An answer whose body comes in the pieces given. */
function answer(pieces: number[], headers: Record<string, string> = {}): Response {
  const body = new ReadableStream<Uint8Array>({
    start(out) {
      for (const n of pieces) out.enqueue(new Uint8Array(n));
      out.close();
    },
  });
  const r = new Response(body, { status: 200, statusText: 'OK', headers });
  Object.defineProperty(r, 'url', { value: ADDRESS });
  return r;
}

describe('countingFetch', () => {
  it('counts each piece of the body as it is read, and hands the body on whole', async () => {
    const seen: number[] = [];
    const ask = countingFetch(
      () => Promise.resolve(answer([1000, 24, 3])),
      (n) => seen.push(n),
    );
    const r = await ask(ADDRESS);
    const bytes = new Uint8Array(await r.arrayBuffer());
    expect(bytes.byteLength).toBe(1027);
    expect(seen).toEqual([1000, 24, 3]);
  });

  it('keeps the answer as it came: its address, status and type; the unpacked size is the one counted', async () => {
    const ask = countingFetch(
      () =>
        Promise.resolve(
          answer([10], {
            'content-type': 'application/octet-stream',
            'content-encoding': 'gzip',
            'content-length': '4',
          }),
        ),
      () => undefined,
    );
    const r = await ask(ADDRESS);
    expect(r.url).toBe(ADDRESS);
    expect(r.status).toBe(200);
    expect(r.ok).toBe(true);
    expect(r.headers.get('content-type')).toBe('application/octet-stream');
    // (the body is the one the browser already unpacked: what the line said of its size does not hold)
    expect(r.headers.get('content-encoding')).toBeNull();
    expect(r.headers.get('content-length')).toBeNull();
  });

  it('an answer with no body, or a failure, is passed on as it is', async () => {
    const empty = new Response(null, { status: 304 });
    const seen: number[] = [];
    expect(
      await countingFetch(
        () => Promise.resolve(empty),
        (n) => seen.push(n),
      )(ADDRESS),
    ).toBe(empty);
    await expect(
      countingFetch(
        () => Promise.reject(new TypeError('offline')),
        () => undefined,
      )(ADDRESS),
    ).rejects.toThrow('offline');
    expect(seen).toEqual([]);
  });
});
