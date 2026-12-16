/**
 * Seconds to fixed steps, the one conversion every gameplay part shares.
 *
 * ADR 0016: a fixed step is always `ctx.dt` long, so a duration is counted in
 * whole steps. Converting once, when a timer starts, keeps replays bit-identical.
 */

/**
 * How many fixed steps last `seconds`: rounded to the nearest step, at least one.
 *
 * @param seconds The duration in simulated seconds. Zero or less is one step.
 * @param dt The fixed timestep, `ctx.dt`.
 * @returns A whole number of steps, at least 1.
 * @example
 * ```ts
 * import { secondsToSteps } from 'gameable';
 * console.log(secondsToSteps(0.5, 1 / 60)); // 30
 * ```
 */
export function secondsToSteps(seconds: number, dt: number): number {
  if (!(seconds > 0) || !(dt > 0)) return 1;
  return Math.max(1, Math.round(seconds / dt));
}

/**
 * The lifecycle every gameplay part shares.
 *
 * @example
 * ```ts
 * import { createTimers, type GameplayPart } from 'gameable';
 * const part: GameplayPart = createTimers({ capacity: 4 });
 * part.reset();
 * ```
 */
export interface GameplayPart {
  /** Back to the state right after creation. Call from `init`. */
  reset(): void;
  /** Plain JSON-safe data for `defineGame({ snapshot })`. */
  snapshot(): unknown;
  /** Read back what `snapshot` returned. Throws on a malformed state. */
  restore(state: unknown, options?: { crossBuild?: boolean }): void;
}
