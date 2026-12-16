// Tone mapping equations and matrices adapted from three.js r186
// src/nodes/display/ToneMappingFunctions.js (MIT, Copyright © 2010-2026 three.js authors).
// https://github.com/mrdoob/three.js/blob/r186/LICENSE
import type { PostSettings } from './types.js';

type Pixel = { [index: number]: number };

/**
 * Multiply a column-major TSL matrix into caller-owned storage.
 *
 * @param p - Caller-owned RGB storage, modified in place.
 * @param m - Column-major three by three matrix.
 */
function matrix(p: Pixel, m: readonly number[]): void {
  const r = p[0],
    g = p[1],
    b = p[2];
  p[0] = m[0] * r + m[3] * g + m[6] * b;
  p[1] = m[1] * r + m[4] * g + m[7] * b;
  p[2] = m[2] * r + m[5] * g + m[8] * b;
}

// These are the matrices and fits in r186 nodes/display/ToneMappingFunctions.js.
// Numeric mat3 arguments use Matrix3.set (row-major); vec3 columns use column-major.
const ACES_IN = [0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777];
const ACES_OUT = [
  1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602,
];
const TO_2020 = [0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.088, 0.0433, 0.0113, 0.8956];
const FROM_2020 = [1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187];
const AGX_IN = [
  0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591,
  0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859,
];
const AGX_OUT = [
  1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323,
  1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257,
  1.2519364065950405,
];

/**
 * CPU equivalent of r186's TSL tone functions with exposure already applied.
 *
 * @param p - Caller-owned linear RGB storage, modified in place.
 * @param mode - Tone mapping operator to apply.
 *
 * @example
 * ```ts
 * const pixel = [1, 1, 1];
 * tonePixel(pixel, 'aces');
 * ```
 */
export function tonePixel(p: Pixel, mode: PostSettings['toneMapping']): void {
  if (mode === 'none') return;
  if (mode === 'aces') {
    p[0] /= 0.6;
    p[1] /= 0.6;
    p[2] /= 0.6;
    matrix(p, ACES_IN);
    for (let i = 0; i < 3; i++) {
      const c = p[i];
      p[i] = (c * (c + 0.0245786) - 0.000090537) / (c * ((c + 0.432951) * 0.983729) + 0.238081);
    }
    matrix(p, ACES_OUT);
  } else if (mode === 'agx') {
    matrix(p, TO_2020);
    matrix(p, AGX_IN);
    for (let i = 0; i < 3; i++) {
      const x = Math.min(
        1,
        Math.max(0, (Math.log2(Math.max(p[i], 1e-10)) + 12.47393) / (4.026069 + 12.47393)),
      );
      const x2 = x * x,
        x4 = x2 * x2;
      p[i] =
        15.5 * x4 * x2 -
        40.14 * x4 * x +
        31.96 * x4 -
        6.868 * x2 * x +
        0.4298 * x2 +
        0.1191 * x -
        0.00232;
    }
    matrix(p, AGX_OUT);
    for (let i = 0; i < 3; i++) p[i] = Math.pow(Math.max(0, p[i]), 2.2);
    matrix(p, FROM_2020);
  } else {
    const x = Math.min(p[0], p[1], p[2]);
    const offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
    p[0] -= offset;
    p[1] -= offset;
    p[2] -= offset;
    const peak = Math.max(p[0], p[1], p[2]);
    if (peak < 0.76) return;
    const newPeak = 1 - (0.24 * 0.24) / (peak + 0.24 - 0.76);
    const g = 1 - 1 / (0.15 * (peak - newPeak) + 1);
    for (let i = 0; i < 3; i++) p[i] = p[i] * (newPeak / peak) * (1 - g) + newPeak * g;
    return;
  }
  for (let i = 0; i < 3; i++) p[i] = Math.min(1, Math.max(0, p[i]));
}
