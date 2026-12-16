/**
 * Package files hash-checked off the page thread: the worker's own text gives the hash and the
 * bytes back; without a worker (here) every file is hashed in place, the bytes untouched.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { HASH_IN_PLACE_BYTES, hashWorkerSource, sha256Hex, sha256Of } from './fileHash.js';

/**
 * A file's bytes.
 *
 * @param n Its length.
 * @returns The bytes.
 */
function file(n: number): Uint8Array {
  const bytes = new Uint8Array(n);
  for (let i = 0; i < n; i++) bytes[i] = (i * 31 + 7) & 255;
  return bytes;
}

const hexOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

describe('sha256Of', () => {
  it('hashes in place where the page has no worker, handing back the very bytes', async () => {
    const big = file(HASH_IN_PLACE_BYTES + 5);
    const hashed = await sha256Of(big);
    expect(hashed.hex).toBe(hexOf(big));
    expect(hashed.bytes).toBe(big);
    expect(await sha256Hex(big)).toBe(hexOf(big));
  });
});

describe('the hashing worker', () => {
  it('runs from its own text: the hash, and the bytes handed back whole', async () => {
    const replies: { id: number; hex: string | null; buffer: ArrayBuffer }[] = [];
    const scope: {
      onmessage: ((e: { data: unknown }) => void) | null;
      postMessage(m: { id: number; hex: string | null; buffer: ArrayBuffer }): void;
    } = {
      onmessage: null,
      postMessage(m) {
        replies.push(m);
      },
    };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const run = new Function('self', hashWorkerSource()) as (self: typeof scope) => void;
    run(scope);
    const bytes = file(3000);
    scope.onmessage?.({ data: { id: 4, buffer: bytes.buffer, offset: 0, length: bytes.length } });
    await expect.poll(() => replies.length).toBe(1);
    expect(replies[0]?.id).toBe(4);
    expect(replies[0]?.hex).toBe(hexOf(bytes));
    expect(replies[0]?.buffer).toBe(bytes.buffer);
  });
});
