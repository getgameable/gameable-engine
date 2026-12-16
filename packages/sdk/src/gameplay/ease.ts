/**
 * Clamp a curve's input and preserve exact endpoints.
 *
 * @param t Input fraction.
 * @returns Clamped fraction.
 */
function bounded(t: number): number {
  return Math.max(0, Math.min(1, t));
}
/**
 * Piecewise quadratic bounce.
 *
 * @param t Clamped input fraction.
 * @returns Eased fraction.
 */
function bounce(t: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) {
    t -= 1.5 / d;
    return n * t * t + 0.75;
  }
  if (t < 2.5 / d) {
    t -= 2.25 / d;
    return n * t * t + 0.9375;
  }
  t -= 2.625 / d;
  return n * t * t + 0.984375;
}
/**
 * Standard easings.net curves. Inputs are clamped; back and elastic may overshoot.
 * Every curve returns exactly zero and one at its endpoints.
 *
 * @example
 * ```ts
 * import { ease } from 'gameable';
 * console.log(ease.quadIn(0.5)); // 0.25
 * ```
 */
export const ease = {
  linear(t: number): number {
    return bounded(t);
  },
  quadIn(t: number): number {
    t = bounded(t);
    return t * t;
  },
  quadOut(t: number): number {
    t = bounded(t);
    return 1 - (1 - t) * (1 - t);
  },
  quadInOut(t: number): number {
    t = bounded(t);
    return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
  },
  cubicIn(t: number): number {
    t = bounded(t);
    return t * t * t;
  },
  cubicOut(t: number): number {
    t = bounded(t);
    return 1 - (1 - t) ** 3;
  },
  cubicInOut(t: number): number {
    t = bounded(t);
    return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
  },
  sineIn(t: number): number {
    t = bounded(t);
    return t === 0 || t === 1 ? t : 1 - Math.cos((t * Math.PI) / 2);
  },
  sineOut(t: number): number {
    t = bounded(t);
    return t === 0 || t === 1 ? t : Math.sin((t * Math.PI) / 2);
  },
  sineInOut(t: number): number {
    t = bounded(t);
    return t === 0 || t === 1 ? t : -(Math.cos(Math.PI * t) - 1) / 2;
  },
  backOut(t: number): number {
    t = bounded(t);
    return t === 0 || t === 1 ? t : 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;
  },
  elasticOut(t: number): number {
    t = bounded(t);
    return t === 0 || t === 1
      ? t
      : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
  },
  bounceOut(t: number): number {
    t = bounded(t);
    return t === 0 || t === 1 ? t : bounce(t);
  },
} as const;

/**
 * A built-in easing curve's name.
 *
 * @example
 * ```ts
 * import { ease, type EaseName } from 'gameable';
 * const name: EaseName = 'sineIn';
 * console.log(ease[name](0.5));
 * ```
 */
export type EaseName = keyof typeof ease;
