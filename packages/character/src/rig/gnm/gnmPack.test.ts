import { describe, expect, it } from 'vitest';

import { decodeHalf, halfToFloat } from './gnmPack.js';

describe('halfToFloat', () => {
  it('gives every half the value its fields give, signed zeros, subnormals, infinities and NaN too', () => {
    let differ = -1;
    for (let h = 0; h < 65536 && differ < 0; h++)
      if (!Object.is(halfToFloat(h), decodeHalf(h))) differ = h;
    expect(differ).toBe(-1);
    expect(Object.is(halfToFloat(0x8000), -0)).toBe(true);
    expect(halfToFloat(0x0001)).toBe(2 ** -24);
    expect(halfToFloat(0x3c00)).toBe(1);
    expect(halfToFloat(0xc000)).toBe(-2);
    expect(halfToFloat(0x7c00)).toBe(Infinity);
    expect(halfToFloat(0xfc00)).toBe(-Infinity);
    expect(halfToFloat(0x7e00)).toBeNaN();
  });
});
