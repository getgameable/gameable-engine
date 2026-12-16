import { describe, expect, it } from 'vitest';

import { easeAhead } from './seatedAhead';

/**
 * Ease a list of needs at one rate.
 *
 * @param need The needs.
 * @param rate The most the curve may change a sample.
 * @param options The start, the end, the rounding.
 * @returns The curve and its largest value.
 */
function eased(
  need: number[],
  rate: number,
  options: Parameters<typeof easeAhead>[5] = {},
): { curve: number[]; most: number } {
  const out = new Float64Array(need.length);
  const most = easeAhead(
    Float64Array.from(need),
    new Float64Array(need.length).fill(rate),
    need.length,
    out,
    new Float64Array(need.length),
    options,
  );
  return { curve: Array.from(out), most };
}

/** A take of 60 samples that needs 0.5 on samples 30 to 34 and a little on 45. */
const bump = (): number[] => {
  const need = new Array<number>(60).fill(0);
  for (let i = 30; i < 35; i += 1) need[i] = 0.5;
  need[45] = 0.1;
  return need;
};

describe('what a take known ahead needs, eased over its own time (easeAhead)', () => {
  it('is never under the need on any sample, rounded or not, whatever the rate', () => {
    for (const round of [0, 1, 2, 4])
      for (const rate of [0.01, 0.05, 0.2, 5]) {
        const need = bump();
        const { curve, most } = eased(need, rate, { round });
        for (let i = 0; i < need.length; i += 1) expect(curve[i]).toBeGreaterThanOrEqual(need[i]);
        expect(most).toBeGreaterThanOrEqual(0.5);
        expect(most).toBeLessThan(0.5 + 1e-9);
      }
  });

  it('is nothing at all, to the last bit, where the take needs nothing', () => {
    const { curve, most } = eased(new Array<number>(40).fill(0), 0.05);
    expect(most).toBe(0);
    for (const value of curve) expect(Object.is(value, 0)).toBe(true);
  });

  it('starts giving way early enough and comes back no faster: no step is over the rate (before the rounding)', () => {
    const rate = 0.05;
    const { curve } = eased(bump(), rate, { round: 0 });
    for (let i = 1; i < curve.length; i += 1)
      expect(Math.abs(curve[i] - curve[i - 1])).toBeLessThanOrEqual(rate + 1e-12);
    // (it has begun ten samples before the need begins, and is nothing well before that)
    expect(curve[20]).toBeCloseTo(0, 12);
    expect(curve[25]).toBeCloseTo(0.25, 9);
    expect(curve[39]).toBeCloseTo(0.25, 9);
  });

  it('rounded, no step is over the largest rate, and its speed changes by a part of the rate a sample', () => {
    const rate = 0.05;
    const sharp = eased(bump(), rate, { round: 0 }).curve;
    const { curve } = eased(bump(), rate, { round: 2 });
    let bend = 0;
    let sharpBend = 0;
    for (let i = 1; i < curve.length; i += 1) {
      expect(Math.abs(curve[i] - curve[i - 1])).toBeLessThanOrEqual(rate + 1e-9);
      if (i < 2) continue;
      bend = Math.max(bend, Math.abs(curve[i] - 2 * curve[i - 1] + curve[i - 2]));
      sharpBend = Math.max(sharpBend, Math.abs(sharp[i] - 2 * sharp[i - 1] + sharp[i - 2]));
    }
    // (unrounded, the speed steps by the whole rate, or twice it at a peak, in one sample)
    expect(sharpBend).toBeGreaterThanOrEqual(rate - 1e-9);
    expect(bend).toBeLessThan(rate * 0.45);
  });

  it('starts from what was given up when the take was asked, and ends on the last sample`s own need', () => {
    const need = bump();
    const from = eased(need, 0.05, { start: 0.3 }).curve;
    expect(from[0]).toBeCloseTo(0.3, 12);
    expect(from[1]).toBeLessThan(0.3);
    expect(from[1]).toBeGreaterThan(0.2);
    expect(from[from.length - 1]).toBe(0);
    // a need on the last samples but one: the curve still ends on the last one's own (nothing)
    const late = new Array<number>(30).fill(0);
    late[27] = 0.4;
    const ended = eased(late, 0.02).curve;
    expect(ended[27]).toBeGreaterThanOrEqual(0.4);
    expect(ended[29]).toBe(0);
    // ... unless it is asked only never to be under it
    expect(eased(late, 0.02, { ends: false }).curve[29]).toBeGreaterThan(0.3);
  });

  it('where the take leaves no time before its first need, the need stands and the rise is spread over the time there is', () => {
    const need = new Array<number>(30).fill(0);
    for (let i = 3; i < 8; i += 1) need[i] = 0.6;
    const { curve } = eased(need, 0.02, { round: 0 });
    expect(curve[0]).toBe(0);
    expect(curve[3]).toBeGreaterThanOrEqual(0.6);
    expect(curve[1]).toBeGreaterThan(0);
    expect(curve[1]).toBeLessThan(curve[2]);
    expect(curve[2]).toBeLessThan(0.6);
  });
  it('falls by a rate of its own where one is given (`fall`), and rises by `rate` as before', () => {
    // a need in the middle; the curve may rise fast and fall slowly
    const n = 40;
    const need = new Float64Array(n);
    need[20] = 0.3;
    const rise = new Float64Array(n).fill(0.1);
    const fall = new Float64Array(n).fill(0.02);
    const curve = new Float64Array(n);
    easeAhead(need, rise, n, curve, new Float64Array(n), { round: 0, fall, ends: false });
    expect(curve[20]).toBeCloseTo(0.3, 12);
    // up in three samples (0.1 a sample) ...
    expect(curve[16]).toBe(0);
    expect(curve[17]).toBeCloseTo(0, 12);
    expect(curve[18]).toBeCloseTo(0.1, 12);
    // ... and down by 0.02 a sample
    for (let i = 21; i < 35; i += 1) expect(curve[i - 1] - curve[i]).toBeCloseTo(0.02, 12);
    // without `fall` it comes down as fast as it went up, as before
    const same = new Float64Array(n);
    easeAhead(need, rise, n, same, new Float64Array(n), { round: 0, ends: false });
    expect(same[21]).toBeCloseTo(0.2, 12);
    expect(same[23]).toBeCloseTo(0, 12);
    // a fall rate that stands still where the curve should come down: it does not
    const held = new Float64Array(n);
    easeAhead(need, rise, n, held, new Float64Array(n), {
      round: 0,
      fall: new Float64Array(n),
      ends: false,
    });
    for (let i = 20; i < n; i += 1) expect(held[i]).toBeCloseTo(0.3, 12);
  });
});
