import { describe, expect, it } from 'vitest';
import { mouthPartLight, MOUTH_KEY_LINEAR } from './mouthMaterial.js';

describe('the studio plain mouth materials', () => {
  it('linearises the sRGB fill and specular separately, keeping the tongue dark and teeth lit', () => {
    const tongue = mouthPartLight([0.7, 0.36, 0.38], 0.15);
    expect(tongue.emission[0]).toBeCloseTo(0.21 ** 2.2, 10);
    expect(tongue.emission[0] / tongue.diffuse[0]).toBeCloseTo(0.3 ** 2.2, 10);
    expect(tongue.specular).toBeCloseTo(0.15 ** 2.2, 10);
    const teeth = mouthPartLight([0.9, 0.87, 0.8], 0.28);
    expect(teeth.diffuse[0]).toBeCloseTo(0.9 ** 2.2, 10);
    expect(MOUTH_KEY_LINEAR[0]).toBeCloseTo(0.95 ** 2.2, 10);
    // A deep, edge-on tongue sees the fill only; front teeth see the key and fill.
    const dark = (tongue.emission[0] * 0.08) ** (1 / 2.2);
    const band = (teeth.diffuse[0] * MOUTH_KEY_LINEAR[0] + teeth.emission[0]) ** (1 / 2.2);
    expect(dark).toBeLessThan(0.07);
    expect(band).toBeGreaterThan(0.85);
  });
});
