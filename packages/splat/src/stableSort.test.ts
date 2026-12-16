import { describe, expect, it } from 'vitest';

import { SORT_KEY_MAX, sortTile, sortTiles, stableOrderOf } from './stableSort.js';

/** A plain stable sort, to hold the tiled design to. */
function plainOrder(keys: Uint32Array): number[] {
  return Array.from(keys, (_, i) => i).sort((a, b) => keys[a] - keys[b] || a - b);
}

/** A small repeatable sequence: a test's keys never change between runs. */
function keysOf(count: number, spread: number): Uint32Array {
  let s = 12345;
  return Uint32Array.from({ length: count }, () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s % spread;
  });
}

describe('the stable depth sort', () => {
  it('orders by key, across digits and tiles', () => {
    const keys = keysOf(10_000, SORT_KEY_MAX + 1);
    expect(Array.from(stableOrderOf(keys))).toEqual(plainOrder(keys));
  });

  it('keeps ties in the points’ own order: the order depends on the depths alone', () => {
    const keys = keysOf(7_000, 5);
    expect(Array.from(stableOrderOf(keys))).toEqual(plainOrder(keys));
  });

  it('gives the same order for the same depths, every time', () => {
    const keys = keysOf(5_000, 300);
    expect(stableOrderOf(keys)).toEqual(stableOrderOf(keys));
  });

  it('takes smaller tiles for a light character, so it still fills the GPU', () => {
    expect(sortTile(52_516)).toBe(256);
    expect(sortTile(146_607)).toBe(512);
    expect(sortTile(1_557_424)).toBe(2048);
  });

  it('takes a last tile that is not full, and one of a single point', () => {
    expect(sortTiles(2049)).toBe(9);
    expect(Array.from(stableOrderOf(Uint32Array.of(7)))).toEqual([0]);
    const keys = keysOf(2049, 1000);
    expect(Array.from(stableOrderOf(keys))).toEqual(plainOrder(keys));
  });
});
