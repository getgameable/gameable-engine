/**
 * The crowd's depth of field (`crowdBlurSquare`): sharp at the focus, the far background blurred by the asked pixels,
 * and nearer copies as a lens blurs them.
 */
import { describe, expect, it } from 'vitest';

import { HITCH_MS, crowdBlurSquare, holdFrameRate, type FrameRateHold } from './crowd.js';

describe("the crowd's depth of field", () => {
  const tanHalf = Math.tan((35 * Math.PI) / 360);
  const heightPx = 900;
  // metres a pixel spans at distance z
  const pixel = (z: number): number => (2 * z * tanHalf) / heightPx;

  it('is sharp at the focus and without a focus', () => {
    expect(crowdBlurSquare({ distance: 1.55, blurPx: 2 }, 1.55, tanHalf, heightPx)).toBe(0);
    expect(crowdBlurSquare(null, 30, tanHalf, heightPx)).toBe(0);
    expect(crowdBlurSquare({ distance: 1.55, blurPx: 0 }, 30, tanHalf, heightPx)).toBe(0);
    expect(crowdBlurSquare({ distance: 1.55, blurPx: 2 }, Number.NaN, tanHalf, heightPx)).toBe(0);
  });

  it('blurs the far background by the asked pixels, and a copy at twice the focus by half of it', () => {
    const focus = { distance: 1.55, blurPx: 2 };
    const far = 1e6;
    expect(Math.sqrt(crowdBlurSquare(focus, far, tanHalf, heightPx)) / pixel(far)).toBeCloseTo(
      2,
      4,
    );
    const twice = 2 * focus.distance;
    expect(Math.sqrt(crowdBlurSquare(focus, twice, tanHalf, heightPx)) / pixel(twice)).toBeCloseTo(
      1,
      6,
    );
    // a copy nearer than the focus is blurred too (in front of it)
    expect(crowdBlurSquare(focus, 0.8, tanHalf, heightPx)).toBeGreaterThan(0);
  });
});

describe("the crowd's frame-rate holder", () => {
  const fresh = (): FrameRateHold => ({ interval: 1000 / 60, slowFor: 0, fastFor: 0, bias: 0 });
  const run = (held: FrameRateHold, ms: number, frames: number, fps = 30): FrameRateHold => {
    for (let i = 0; i < frames; i++) holdFrameRate(held, ms, fps, 9);
    return held;
  };

  it('thins every copy while frames are steadily slower than the target, and comes back once they are quick', () => {
    const held = run(fresh(), 50, 60);
    expect(held.bias).toBeGreaterThan(1);
    const thin = held.bias;
    run(held, 10, 600);
    expect(held.bias).toBeLessThan(thin);
  });

  it("never counts a hitch: a hundred copies' loads, frames of a second each, leave every copy as fine as it was", () => {
    const held = run(fresh(), 1000, 30);
    expect(held.bias).toBe(0);
    run(held, HITCH_MS + 1, 100);
    expect(held.bias).toBe(0);
    run(held, 16.7, 120);
    expect(held.bias).toBe(0);
  });

  it('holds nothing at a target of 0', () => {
    expect(run(fresh(), 200, 100, 0).bias).toBe(0);
  });
});
