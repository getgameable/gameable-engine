/**
 * The mixer's manners, part one: a fade on every weight change.
 *
 * A game says which clips it wants at which weights (`set-clip-weights`), and
 * says so once, when its mind changes. Applying the new weights at once snaps
 * the body from one clip to the next; every game on the engine so far wrote
 * its own ramp over about a quarter of a second. The fader is that ramp, in
 * the engine: each clip's applied weight moves toward its wanted weight at a
 * steady rate, so a change from `{ idle: 1 }` to `{ wave: 1 }` takes
 * `seconds` and the two sum to 1 the whole way (a sum under 1 lets the rig's
 * rest pose show through, in three's mixer). A clip on its way out stays in
 * the output until it reaches 0, so the mixer keeps playing it until then.
 *
 * Two things are not faded: the very first weights (from nothing, a fade
 * would blend the rest pose in for a moment), and a set given when everything
 * had faded to nothing (the same reason). Nothing allocates after the first
 * use of a clip name: the maps are kept and rewritten.
 */

/** Default fade, seconds. */
export const DEFAULT_FADE_SECONDS = 0.4;

/** A weight fader. */
export interface WeightFader {
  /** The fade's length, seconds; settable at any time, applies from the next step. */
  seconds: number;
  /** The weights as applied this step, by clip name; the object is reused. */
  readonly applied: ReadonlyMap<string, number>;
  /**
   * Move the applied weights toward `wanted` by `dt` seconds.
   *
   * @param wanted The weights the game wants, by clip name. Names absent want 0.
   * @param dt Seconds since the previous step.
   *
   * @returns `applied`, the weights to hand the mixer this step.
   */
  step(wanted: ReadonlyMap<string, number>, dt: number): ReadonlyMap<string, number>;
  /** Forget everything: the next `step` applies its weights at once. */
  reset(): void;
}

/**
 * Create a weight fader.
 *
 * @param seconds How long a weight takes to go from 0 to 1 (or back). Default 0.4.
 *
 * @returns The fader.
 *
 * @example
 * ```ts
 * import { createWeightFader } from 'gameable/animation';
 *
 * const fader = createWeightFader(0.4);
 * fader.step(new Map([['idle', 1]]), 1 / 60); // the first set applies at once
 * const mid = fader.step(new Map([['wave', 1]]), 0.2); // halfway: idle 0.5, wave 0.5
 * console.log(mid.get('idle'), mid.get('wave')); // 0.5 0.5
 * ```
 */
export function createWeightFader(seconds = DEFAULT_FADE_SECONDS): WeightFader {
  const applied = new Map<string, number>();
  /** Names whose applied weight reached 0 this step, dropped after the loop. */
  const done: string[] = [];
  let started = false;

  return {
    seconds,
    applied,

    step(wanted, dt): ReadonlyMap<string, number> {
      // From nothing (the first set, or after everything faded out): at once.
      if (!started || applied.size === 0) {
        applied.clear();
        for (const [name, weight] of wanted) if (weight > 0) applied.set(name, weight);
        started = true;
        return applied;
      }
      const rate = this.seconds > 0 ? dt / this.seconds : Number.POSITIVE_INFINITY;
      done.length = 0;
      // Clips the game names: toward their weight (0 included).
      for (const [name, target] of wanted) {
        const want = target > 0 ? target : 0;
        const have = applied.get(name);
        if (have === undefined) {
          if (want > 0) applied.set(name, Math.min(want, rate));
          continue;
        }
        if (have === want) continue;
        const next = have < want ? Math.min(want, have + rate) : Math.max(want, have - rate);
        if (next <= 0) done.push(name);
        else applied.set(name, next);
      }
      // Clips the game no longer names: toward 0, then gone.
      for (const [name, have] of applied) {
        if (wanted.has(name)) continue;
        const next = have - rate;
        if (next <= 0) done.push(name);
        else applied.set(name, next);
      }
      for (let i = 0; i < done.length; i += 1) applied.delete(done[i]);
      return applied;
    },

    reset(): void {
      applied.clear();
      started = false;
    },
  };
}
