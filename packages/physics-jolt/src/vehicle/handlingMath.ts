import type { Curve } from './handlingTypes';

/**
 * Clamp to an inclusive interval.
 *
 * @param value - Number to inspect.
 * @param low - Inclusive lower bound.
 * @param high - Inclusive upper bound.
 * @returns The clamped value.
 */
export function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

/**
 * Reject nonfinite numeric input.
 *
 * @param value - Number to inspect.
 */
export function finite(value: number): void {
  if (!Number.isFinite(value)) throw new RangeError('Vehicle numbers must be finite');
}

/**
 * Interpolate a curve, holding its endpoint values outside the domain.
 *
 * @param curve - Piecewise linear multiplier points.
 * @param x - Input coordinate.
 * @returns The interpolated multiplier.
 */
export function sample(curve: Curve, x: number): number {
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1];
    const b = curve[i];
    if (x < b[0]) return a[1] + (b[1] - a[1]) * clamp((x - a[0]) / (b[0] - a[0]), 0, 1);
  }
  return curve[curve.length - 1][1];
}
