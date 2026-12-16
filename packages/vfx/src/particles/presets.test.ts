import { describe, expect, it } from 'vitest';
import { isPreset, PRESETS } from './presets';

describe('particle presets', () => {
  it('has seven sane built-in effects', () => {
    expect(Object.keys(PRESETS)).toHaveLength(7);
    for (const preset of Object.values(PRESETS)) {
      expect(['additive', 'alpha']).toContain(preset.pool);
      expect(preset.life[0]).toBeGreaterThan(0);
      expect(preset.life[1]).toBeGreaterThanOrEqual(preset.life[0]);
      expect(preset.burst).toBeGreaterThanOrEqual(0);
      expect(preset.rate).toBeGreaterThanOrEqual(0);
      expect(preset.duration).toBeGreaterThanOrEqual(0);
      expect(preset.speed[0]).toBeGreaterThanOrEqual(0);
      expect(preset.speed[1]).toBeGreaterThanOrEqual(preset.speed[0]);
      expect(preset.drag).toBeGreaterThanOrEqual(0);
      expect(preset.spread).toBeGreaterThanOrEqual(0);
      expect(preset.spread).toBeLessThanOrEqual(Math.PI);
      expect(Math.hypot(...preset.up)).toBeGreaterThan(0);
      for (const value of [
        ...preset.life,
        ...preset.speed,
        ...preset.size,
        ...preset.colourStart,
        ...preset.colourEnd,
        ...preset.alpha,
        ...preset.spin,
        preset.gravity,
        preset.drag,
        preset.inherit,
      ]) {
        expect(Number.isFinite(value)).toBe(true);
      }
      for (const value of [
        ...preset.size,
        ...preset.colourStart,
        ...preset.colourEnd,
        ...preset.alpha,
      ]) {
        expect(value).toBeGreaterThanOrEqual(0);
      }
      expect(preset.inherit).toBeGreaterThanOrEqual(0);
      expect(preset.inherit).toBeLessThanOrEqual(1);
    }
  });

  it('rejects unknown and prototype names', () => {
    expect(isPreset('fire')).toBe(true);
    expect(isPreset('unknown')).toBe(false);
    expect(isPreset('toString')).toBe(false);
    expect(isPreset('__proto__')).toBe(false);
  });
});
