/**
 * seatedAhead — what a take known ahead needs, eased over the take's own time.
 *
 * A move played from a seat (`createSeatedMoves`) is known from its first frame to its last
 * the moment it is asked. Where it would take a part of the rider into the machine she sits
 * on, something has to be given up on those frames (the back raised, a share of the hips'
 * turn taken back, a hand moved out of the way): the NEED, one number a sample of the take.
 * A need met frame by frame comes on in a frame or two and jumps. This file turns the needs
 * of a whole take into a curve that
 *
 * - is never under the need on any sample (the part stays out of the machine);
 * - rises and falls no faster than a rate stated for each sample (the take's own speed
 *   there): it starts giving way early enough, and comes back no faster;
 * - is rounded, so that its speed has no step where it starts, peaks and ends;
 * - starts from a value given (what was given up when the take was asked) and, when asked,
 *   ends on the last sample's own need (a hand that ends on its grip ends there);
 * - is nothing at all, to the last bit, where the take needs nothing.
 *
 * Pure numbers: no bones, no allocation (the caller owns the arrays).
 */

const smooth = (x: number): number => x * x * (3 - 2 * x);

/** What {@link easeAhead} is asked beside the needs. */
export interface EaseAheadOptions {
  /** The value the curve starts from on the first sample (what was given up when the take was asked). Left out: the first sample's need. */
  start?: number;
  /** Whether the curve ends on the last sample's own need (true), or only never under it. Left out: true. */
  ends?: boolean;
  /** The rounding's half width, samples: the curve starts giving way up to twice this before the rate alone would have it. Left out: 2. 0: no rounding. */
  round?: number;
  /**
   * The most the curve may FALL from sample `i` to sample `i + 1` (one entry a sample), where
   * that is not the same as the most it may rise (`rate`). Left out: `rate`.
   */
  fall?: ArrayLike<number>;
}

/**
 * Ease a take's needs into a curve ({@link EaseAheadOptions}).
 *
 * @param need The need on each sample, 0 or more.
 * @param rate The most the curve may change from sample `i` to sample `i + 1`, over 0 (one entry a sample; the last is not read).
 * @param count How many samples.
 * @param out Written: the curve, one value a sample.
 * @param work Scratch, at least `count` long.
 * @param options The start, the end, the rounding.
 * @returns The curve's largest value: 0 when the take needs nothing (`out` is then all zeros).
 *
 * @example
 * ```ts
 * import { easeAhead } from 'gameable/animation';
 *
 * const need = new Float64Array([0, 0, 0, 0, 0.3, 0.3, 0, 0, 0, 0]);
 * const rate = new Float64Array(10).fill(0.1);
 * const curve = new Float64Array(10);
 * easeAhead(need, rate, 10, curve, new Float64Array(10));
 * console.log(Array.from(curve, (x) => x.toFixed(2)).join(' ')); // rises before sample 4, never under 0.3 on 4 and 5
 * ```
 */
export function easeAhead(
  need: ArrayLike<number>,
  rate: ArrayLike<number>,
  count: number,
  out: Float64Array,
  work: Float64Array,
  options: EaseAheadOptions = {},
): number {
  const n = Math.min(count, need.length, out.length, work.length);
  if (n <= 0) return 0;
  const first = Math.max(0, need[0]);
  const from = Math.max(first, options.start ?? first);
  let most = from;
  for (let i = 0; i < n; i += 1) if (need[i] > most) most = need[i];
  // (nothing needed, nothing given up before: nothing, to the last bit)
  if (!(most > 0)) {
    out.fill(0, 0, n);
    return 0;
  }
  const last = n - 1;
  const rateAt = (i: number): number => {
    const r = rate[Math.min(i, rate.length - 1)];
    return r > 0 ? r : 0;
  };
  const falls = options.fall;
  const fallAt =
    falls === undefined
      ? rateAt
      : (i: number): number => {
          const r = falls[Math.min(i, falls.length - 1)];
          return r > 0 ? r : 0;
        };

  // 1. Never under the need, and rising no faster than the rate: backward, so that it starts
  //    giving way early enough.
  out[last] = Math.max(0, need[last]);
  for (let i = last - 1; i >= 0; i -= 1) out[i] = Math.max(0, need[i], out[i + 1] - rateAt(i));
  // Where the take leaves less time before its first need than the rate asks for, the rise
  // is spread over all the time there is (the need stands; the rate gives way).
  if (out[0] > from) {
    let bind = last;
    for (let i = 1; i <= last; i += 1)
      if (need[i] >= out[i] - 1e-12) {
        bind = i;
        break;
      }
    const top = out[bind];
    for (let i = 0; i < bind; i += 1)
      out[i] = Math.max(0, need[i], from + (top - from) * smooth(i / bind));
  }
  out[0] = Math.max(out[0], from);
  // 2. Falling no faster than the rate: forward.
  for (let i = 0; i < last; i += 1) out[i + 1] = Math.max(out[i + 1], out[i] - fallAt(i));
  // 3. Ending on the last sample's own need: where the fall has not got there, it is spread
  //    over the time since the last sample that needed what the curve holds.
  const ends = options.ends !== false;
  const end = Math.max(0, need[last]);
  if (ends && out[last] > end) {
    let bind = 0;
    for (let i = last - 1; i >= 0; i -= 1)
      if (need[i] >= out[i] - 1e-12 || i === 0) {
        bind = i;
        break;
      }
    const top = out[bind];
    const span = last - bind;
    for (let i = bind + 1; i <= last; i += 1)
      out[i] = Math.max(
        0,
        need[i],
        Math.min(out[i], end + (top - end) * smooth((last - i) / span)),
      );
  }

  // 4. Rounded: the largest value within the half width on either side, then a weighted mean
  //    over the same width (weights falling off in a line). Each value of that mean is at
  //    least the curve's own value there, so it is still never under the need; and its speed
  //    changes over several samples where the curve's changed in one.
  const half = Math.max(0, Math.round(options.round ?? 2));
  if (half > 0 && n > 2) {
    for (let i = 0; i < n; i += 1) {
      let top = out[i];
      for (let j = 1; j <= half; j += 1) {
        const before = out[Math.max(0, i - j)];
        const after = out[Math.min(last, i + j)];
        if (before > top) top = before;
        if (after > top) top = after;
      }
      work[i] = top;
    }
    const whole = (half + 1) * (half + 1);
    // (near the two ends the rounded curve is brought back onto the curve itself, so the
    // first and the last value stand)
    const lead = Math.min(2 * half, last);
    for (let i = 0; i < n; i += 1) {
      let sum = (half + 1) * work[i];
      for (let j = 1; j <= half; j += 1)
        sum += (half + 1 - j) * (work[Math.max(0, i - j)] + work[Math.min(last, i + j)]);
      let value = sum / whole;
      const own = out[i];
      // (the mean is of values none of which is under the curve's own: a rounding error of
      // the sum must not put it under)
      if (value < own) value = own;
      const edge = Math.min(i, ends ? last - i : Infinity);
      if (edge < lead) value = own + (value - own) * smooth(edge / lead);
      out[i] = value;
    }
  }
  let top = 0;
  for (let i = 0; i < n; i += 1) if (out[i] > top) top = out[i];
  return top;
}
