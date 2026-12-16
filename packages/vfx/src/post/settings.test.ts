import { describe, expect, it } from 'vitest';

import { gradePixel, needsPass, resolvePost } from './settings.js';
import { NEUTRAL_POST } from './types.js';
import type { PostSettings } from './types.js';

describe('resolvePost', () => {
  it('applies reset before the new fields and preserves the prior settings', () => {
    const prev = resolvePost(NEUTRAL_POST, { reset: false, exposure: 3, bloom: 2 });
    expect(resolvePost(prev, { reset: true, saturation: 0 })).toEqual({
      ...NEUTRAL_POST,
      saturation: 0,
    });
    expect(resolvePost(prev, { reset: false, contrast: 2 })).toEqual({ ...prev, contrast: 2 });
    expect(prev.exposure).toBe(3);
  });

  it('copies command colours and clamps every bounded field', () => {
    const tint = { x: 2, y: 3, z: 4 };
    const settings = resolvePost(NEUTRAL_POST, {
      reset: false,
      bloom: -2,
      bloomThreshold: -1,
      bloomRadius: 9,
      exposure: 0,
      contrast: -3,
      saturation: -4,
      vignette: 9,
      fogDensity: -2,
      tint,
      fogColor: { x: 0.1, y: 0.2, z: 0.3 },
    });
    tint.x = 99;
    expect(settings).toEqual({
      ...NEUTRAL_POST,
      bloomThreshold: 0,
      bloomRadius: 1,
      exposure: 1e-6,
      contrast: 0,
      saturation: 0,
      vignette: 1,
      tint: [2, 3, 4],
      fogColor: [0.1, 0.2, 0.3],
    });
    expect(resolvePost(settings, { reset: false, bloomRadius: -1, vignette: -1 })).toMatchObject({
      bloomRadius: 0,
      vignette: 0,
    });
  });
});

describe('needsPass', () => {
  it('bypasses neutral and fog-only looks', () => {
    expect(needsPass(NEUTRAL_POST)).toBe(false);
    expect(needsPass({ ...NEUTRAL_POST, fogDensity: 1, fogColor: [1, 0, 0] })).toBe(false);
  });

  it('ignores bloom threshold and radius while bloom is off', () => {
    for (const change of [
      { bloomThreshold: 2 },
      { bloomRadius: 0 },
      { bloomThreshold: 0, bloomRadius: 1 },
    ]) {
      const settings = resolvePost(NEUTRAL_POST, { reset: false, ...change });
      expect(needsPass(settings)).toBe(false);
      expect(needsPass(resolvePost(settings, { reset: false, bloom: 1 }))).toBe(true);
    }
  });

  it('activates for bloom strength or a non-neutral grade', () => {
    const changes: Partial<PostSettings>[] = [
      { bloom: 1 },
      { exposure: 2 },
      { toneMapping: 'aces' },
      { contrast: 0 },
      { saturation: 0 },
      { tint: [0, 1, 1] },
      { vignette: 1 },
    ];
    for (const change of changes) expect(needsPass({ ...NEUTRAL_POST, ...change })).toBe(true);
  });
});

describe('gradePixel', () => {
  it('is exactly identity at neutral, including HDR and negative values', () => {
    const rgb = [-0.1, 0.123456789, 4];
    const out = [0, 0, 0];
    gradePixel(rgb, [0, 1], NEUTRAL_POST, out);
    expect(out).toEqual(rgb);
  });

  it('doubles exposure and supports aliased output', () => {
    const out = [0.1, 0.2, 0.4];
    gradePixel(out, [0.5, 0.5], { ...NEUTRAL_POST, exposure: 2 }, out);
    expect(out).toEqual([0.2, 0.4, 0.8]);
  });

  it('desaturates to Rec.709 grey with the same luma', () => {
    const out = [0, 0, 0];
    gradePixel([0.2, 0.4, 0.8], [0.5, 0.5], { ...NEUTRAL_POST, saturation: 0 }, out);
    const luma = 0.2 * 0.2126 + 0.4 * 0.7152 + 0.8 * 0.0722;
    for (const c of out) expect(c).toBeCloseTo(luma, 12);
  });

  it('darkens corners while leaving the centre unchanged', () => {
    const out = [0, 0, 0];
    const settings = { ...NEUTRAL_POST, vignette: 0.5 };
    gradePixel([1, 1, 1], [0.5, 0.5], settings, out);
    expect(out).toEqual([1, 1, 1]);
    gradePixel([1, 1, 1], [0, 0], settings, out);
    expect(out).toEqual([0.5, 0.5, 0.5]);
  });

  it('pivots linear contrast at 0.18 and multiplies tint', () => {
    const out = [0, 0, 0];
    gradePixel(
      [0.18, 0.28, 0.38],
      [0.5, 0.5],
      { ...NEUTRAL_POST, contrast: 2, tint: [2, 1, 0.5] },
      out,
    );
    expect(out[0]).toBeCloseTo(0.36);
    expect(out[1]).toBeCloseTo(0.38);
    expect(out[2]).toBeCloseTo(0.29);
  });

  for (const toneMapping of ['none', 'aces', 'agx', 'neutral'] as const) {
    it(`${toneMapping} maps black to black and increases monotonically`, () => {
      const out = [0, 0, 0];
      const settings = { ...NEUTRAL_POST, toneMapping };
      gradePixel([0, 0, 0], [0.5, 0.5], settings, out);
      expect(out).toEqual([0, 0, 0]);
      let previous = 0;
      for (const value of [0.001, 0.01, 0.05, 0.18, 0.5, 1, 2, 4, 16]) {
        gradePixel([value, value, value], [0.5, 0.5], settings, out);
        expect(out[0]).toBeGreaterThanOrEqual(previous);
        previous = out[0];
      }
    });
  }
});
