/**
 * The fallback skin's options: the defaults, the skin and fill presets and the colour bands' texel counts (the
 * numbers the headset cost note quotes).
 */
import { describe, expect, it } from 'vitest';

import {
  FILL_PRESET_NAMES,
  FILL_PRESETS,
  resolveSkinOptions,
  setWebglSkinDefaults,
  SKIN_PRESET_NAMES,
  SKIN_PRESETS,
} from './webglSkin.js';
import { shTermsForBands, shTexelsFetched } from './webglSkinNodes.js';

const DEFAULTS = setWebglSkinDefaults({});

describe('the skin options', () => {
  it("default to today's way: the vertex stage, lazy fetches, every colour band, the whole square, every point, full size", () => {
    expect(DEFAULTS).toEqual({
      skin: 'vertex',
      lazyFetch: true,
      shBands: 3,
      extentSigma: 2,
      minContribution: 0,
      drawScale: 1,
      leanOrderUpload: false,
      boneMask: 'all',
      sortMaxPerSecond: 0,
      nearCutM: 0,
      poseHz: 0,
      streamLean: true,
      drawShape: 'full',
      discBelowPx: 220,
      maxPointPx: 0,
      maskMode: 'compact',
      swapBands: false,
    });
    expect(SKIN_PRESETS['as is']).toEqual({ skin: 'vertex', lazyFetch: true, shBands: 3 });
    expect(SKIN_PRESET_NAMES[0]).toBe('as is');
    expect(FILL_PRESETS.off).toEqual({ extentSigma: 2, minContribution: 0, drawScale: 1, maxPointPx: 0 });
    expect(FILL_PRESET_NAMES[0]).toBe('off');
  });

  it('change only the fields given', () => {
    expect(resolveSkinOptions({ skin: 'pass' }, DEFAULTS)).toEqual({ ...DEFAULTS, skin: 'pass' });
    expect(resolveSkinOptions(undefined, DEFAULTS)).toEqual(DEFAULTS);
    expect(resolveSkinOptions({ shBands: 1, lazyFetch: false }, DEFAULTS)).toEqual({
      ...DEFAULTS,
      lazyFetch: false,
      shBands: 1,
    });
    // a fill preset leaves the skin's fields, and the other way round
    const withPass = resolveSkinOptions(SKIN_PRESETS['one pass'], DEFAULTS);
    expect(resolveSkinOptions(FILL_PRESETS['tighter 1.7'], withPass)).toEqual({ ...withPass, extentSigma: 1.7 });
  });

  it('name every preset the levers offer', () => {
    for (const name of SKIN_PRESET_NAMES) expect(['pass', 'vertex', 'stream']).toContain(SKIN_PRESETS[name].skin);
    expect(SKIN_PRESET_NAMES).toContain('one pass');
    expect(SKIN_PRESET_NAMES).toContain('sorted stream');
    for (const name of FILL_PRESET_NAMES) {
      const f = FILL_PRESETS[name];
      expect(f.extentSigma).toBeGreaterThanOrEqual(1.5);
      expect(f.extentSigma).toBeLessThanOrEqual(2);
      expect(f.drawScale).toBeGreaterThanOrEqual(0.5);
      expect(f.minContribution).toBeGreaterThanOrEqual(0);
    }
    expect(FILL_PRESET_NAMES).toContain('smaller buffer 0.5');
  });
});

describe('the colour bands', () => {
  it('count the harmonics per channel a band count evaluates', () => {
    expect([0, 1, 2, 3].map(shTermsForBands)).toEqual([0, 3, 8, 15]);
  });

  it('count the texels a point fetches for its colour (45 harmonics: 12, 8, 5, 0)', () => {
    expect([3, 2, 1, 0].map((b) => shTexelsFetched(45, b))).toEqual([12, 8, 5, 0]);
    expect(shTexelsFetched(9, 3)).toBe(3);
    expect(shTexelsFetched(0, 3)).toBe(0);
  });
});
