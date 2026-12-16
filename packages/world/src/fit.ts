/**
 * The one number a thing's model is scaled by to stand at the size its record gives.
 *
 * A model may come in any unit, so the loader measures it (after its nodes' own
 * transforms) and fits it. Its height is the measure, as it always was, with one
 * exception: when the height alone disagrees with BOTH other sides, and those two
 * agree with each other, the model is missing its tallest parts (a lighter copy
 * cut down from the full one keeps the full one's size in the record), and the fit
 * is the width's and the depth's. Court-v1.2's road edge: its lighter
 * copy is 2.456 m tall without its cypresses, the record says 9.351 m from the full
 * copy, and fitting the height drew it 3.81 times too large over the court.
 *
 * @param size The record's size: width (x), height (y), depth (z), metres.
 * @param measured The model's own size, measured the same way.
 * @param fallback The scale to use when the model has no height to measure.
 * @returns The scale.
 *
 * @example
 * ```ts
 * import { fitOf } from 'gameable/world';
 *
 * fitOf([93.196, 9.351, 81.464], [93.196, 2.456, 81.464], 1); // 1, not 3.81
 * fitOf([2, 1, 2], [1, 0.5, 1], 1); // 2: a model in half metres
 * ```
 */
export function fitOf(
  size: readonly [number, number, number],
  measured: readonly [number, number, number],
  fallback: number,
): number {
  const [sx, sy, sz] = size;
  const [mx, my, mz] = measured;
  if (!(my > 1e-6)) return fallback;
  const byHeight = sy / my;
  if (!(mx > 1e-6 && mz > 1e-6 && sx > 1e-6 && sz > 1e-6)) return byHeight;
  const byWidth = sx / mx;
  const byDepth = sz / mz;
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= FIT_AGREE * Math.max(a, b);
  if (near(byWidth, byDepth) && !near(byHeight, byWidth) && !near(byHeight, byDepth)) {
    return Math.sqrt(byWidth * byDepth);
  }
  return byHeight;
}

/** How far apart two sides' fits may be and still agree: a quarter, as the loader's own warning. */
export const FIT_AGREE = 0.25;
