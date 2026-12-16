import { tonePixel } from './tone.js';
import { NEUTRAL_POST, type PostCommand, type PostSettings } from './types.js';

const clamp = (n: number, lo = 0, hi = Infinity): number =>
  Math.min(hi, Math.max(lo, Number.isNaN(n) ? lo : n));

/**
 * Reset first, then apply present fields. Exposure is floored to 1e-6.
 *
 * @param prev - Previously resolved settings.
 * @param cmd - Partial settings to apply after an optional reset.
 * @returns Immutable settings with bounded fields clamped.
 *
 * @example
 * ```ts
 * import { resolvePost, NEUTRAL_POST } from 'gameable/vfx';
 * const look = resolvePost(NEUTRAL_POST, { reset: false, exposure: 2 });
 * console.log(look.exposure); // 2
 * ```
 */
export function resolvePost(prev: PostSettings, cmd: PostCommand): PostSettings {
  const base = cmd.reset ? NEUTRAL_POST : prev;
  return Object.freeze({
    bloom: cmd.bloom === undefined ? base.bloom : clamp(cmd.bloom),
    bloomThreshold:
      cmd.bloomThreshold === undefined ? base.bloomThreshold : clamp(cmd.bloomThreshold),
    bloomRadius: cmd.bloomRadius === undefined ? base.bloomRadius : clamp(cmd.bloomRadius, 0, 1),
    exposure: cmd.exposure === undefined ? base.exposure : clamp(cmd.exposure, 1e-6),
    toneMapping: cmd.toneMapping ?? base.toneMapping,
    contrast: cmd.contrast === undefined ? base.contrast : clamp(cmd.contrast),
    saturation: cmd.saturation === undefined ? base.saturation : clamp(cmd.saturation),
    tint:
      cmd.tint === undefined
        ? base.tint
        : Object.freeze([cmd.tint.x, cmd.tint.y, cmd.tint.z] as const),
    vignette: cmd.vignette === undefined ? base.vignette : clamp(cmd.vignette, 0, 1),
    fogColor:
      cmd.fogColor === undefined
        ? base.fogColor
        : Object.freeze([cmd.fogColor.x, cmd.fogColor.y, cmd.fogColor.z] as const),
    fogDensity: cmd.fogDensity === undefined ? base.fogDensity : clamp(cmd.fogDensity),
  });
}

/**
 * Whether a full-screen pass is needed. Fog is handled by the scene alone.
 * Bloom threshold and radius only affect a pass when bloom strength is nonzero.
 *
 * @param s - Resolved settings to inspect.
 * @returns Whether bloom or grading needs a full-screen pass.
 *
 * @example
 * ```ts
 * import { needsPass, NEUTRAL_POST } from 'gameable/vfx';
 * console.log(needsPass(NEUTRAL_POST)); // false
 * ```
 */
export function needsPass(s: PostSettings): boolean {
  return (
    s.bloom !== 0 ||
    s.exposure !== 1 ||
    s.toneMapping !== 'none' ||
    s.contrast !== 1 ||
    s.saturation !== 1 ||
    s.tint[0] !== 1 ||
    s.tint[1] !== 1 ||
    s.tint[2] !== 1 ||
    s.vignette !== 0
  );
}

/**
 * CPU reference of the linear grade (bloom and canvas encoding are separate).
 * Order: exposure, r186 tone mapping, contrast around linear 0.18, Rec.709 saturation,
 * tint, then radial vignette (squared centre distance, normalized to one at corners).
 * Writes into the caller's output, which may alias rgbLinear. Neutral is an exact identity.
 *
 * @param rgbLinear - Input linear RGB channels.
 * @param uv - Normalized screen coordinates.
 * @param s - Resolved grade settings.
 * @param out - Caller-owned output RGB storage, optionally aliasing the input.
 *
 * @example
 * ```ts
 * import { gradePixel, NEUTRAL_POST } from 'gameable/vfx';
 * const out = new Float32Array(3);
 * gradePixel([0.2, 0.3, 0.4], [0.5, 0.5], NEUTRAL_POST, out);
 * console.log(out[0]); // approximately 0.2
 * ```
 */
export function gradePixel(
  rgbLinear: ArrayLike<number>,
  uv: ArrayLike<number>,
  s: PostSettings,
  out: { [n: number]: number },
): void {
  for (let i = 0; i < 3; i += 1) out[i] = rgbLinear[i] * s.exposure;
  tonePixel(out, s.toneMapping);
  if (s.contrast !== 1) for (let i = 0; i < 3; i += 1) out[i] += (out[i] - 0.18) * (s.contrast - 1);
  if (s.saturation !== 1) {
    const luma = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
    for (let i = 0; i < 3; i += 1) out[i] = luma + (out[i] - luma) * s.saturation;
  }
  const dx = uv[0] - 0.5,
    dy = uv[1] - 0.5;
  const v = 1 - s.vignette * Math.min(1, 2 * (dx * dx + dy * dy));
  for (let i = 0; i < 3; i += 1) out[i] *= s.tint[i] * v;
}
