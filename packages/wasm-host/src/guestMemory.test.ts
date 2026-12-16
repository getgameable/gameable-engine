import { describe, expect, it } from 'vitest';
import { GuestMemory } from './guestMemory';
import { limitMemory } from './limitMemory';

/** One growable, exported wasm memory, initially one page, without a maximum. */
const MEMORY = Uint8Array.from([
  0, 97, 115, 109, 1, 0, 0, 0, 5, 3, 1, 0, 1, 7, 10, 1, 6, 109, 101, 109, 111, 114, 121, 2, 0,
]);
const PAGE = 65536;

describe('guest linear memory', () => {
  it('imposes a hard maximum before instantiation, even without a declared maximum', async () => {
    const module = await WebAssembly.compile(limitMemory(MEMORY, 2 * PAGE));
    const instance = await WebAssembly.instantiate(module);
    const memory = instance.exports.memory as WebAssembly.Memory;
    memory.grow(1);
    expect(() => memory.grow(1)).toThrow(RangeError);
    expect(memory.buffer.byteLength).toBe(2 * PAGE);
  });

  it('bounds memory.grow executed inside wasm, not just JavaScript growth', async () => {
    const bytes = Uint8Array.from([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 6, 1, 96, 1, 127, 1, 127, 3, 2, 1, 0, 5, 3, 1, 0, 1, 7, 8, 1,
      4, 103, 114, 111, 119, 0, 0, 10, 8, 1, 6, 0, 32, 0, 64, 0, 11,
    ]);
    const instance = await WebAssembly.instantiate(
      await WebAssembly.compile(limitMemory(bytes, 2 * PAGE)),
    );
    const grow = instance.exports.grow as (pages: number) => number;
    expect(grow(1)).toBe(1);
    expect(grow(1)).toBe(-1);
  });

  it('rejects an oversized initial memory before instantiation', () => {
    const bytes = MEMORY.slice();
    bytes[12] = 3;
    expect(() => limitMemory(bytes, 2 * PAGE)).toThrow(/limit exceeded/);
  });

  it('accounts for separate core memories together and detects growth', async () => {
    const budget = new GuestMemory(3 * PAGE);
    const module = await WebAssembly.compile(MEMORY);
    const first = await budget.instantiate(module);
    await budget.instantiate(module);
    (first.exports.memory as WebAssembly.Memory).grow(2);
    expect(() => {
      budget.check();
    }).toThrow(/262144 bytes > 196608 bytes/);
  });

  it('counts a memory imported and re-exported by another core only once', async () => {
    const budget = new GuestMemory(PAGE);
    const module = await WebAssembly.compile(MEMORY);
    const first = await budget.instantiate(module);
    // (import "m" "memory" (memory 1)), exported as memory.
    const reexport = Uint8Array.from([
      0, 97, 115, 109, 1, 0, 0, 0, 2, 13, 1, 1, 109, 6, 109, 101, 109, 111, 114, 121, 2, 0, 1, 7,
      10, 1, 6, 109, 101, 109, 111, 114, 121, 2, 0,
    ]);
    await budget.instantiate(await WebAssembly.compile(reexport), { m: first.exports });
    expect(() => {
      budget.check();
    }).not.toThrow();
  });

  it.each([0, -1, NaN, Infinity, 1.5])('refuses invalid budget %s', (bytes) => {
    expect(() => new GuestMemory(bytes)).toThrow(RangeError);
  });
});
