import { describeModule } from './moduleCatalog';
import type { GameContext } from '../defineGame';
import { secondsToSteps, type GameplayPart } from './steps';

/**
 * Fixed-step timer slots. Call reset from game init.
 *
 * @example
 * ```ts
 * import { createTimers, type Timers } from 'gameable';
 * const timers: Timers = createTimers({ capacity: 4 });
 * timers.reset();
 * ```
 */
export interface Timers extends GameplayPart {
  /** Start or restart a slot; duration is converted once using ctx.dt. */
  start(ctx: GameContext, timer: number, seconds: number, repeat?: boolean): void;
  /** Cancel a slot and clear its progress. */
  cancel(timer: number): void;
  /** Whether the slot is counting down. */
  active(timer: number): boolean;
  /** Remaining seconds using the timestep captured at start. */
  remaining(timer: number): number;
  /** Elapsed fraction; completed one-shots retain one until cancelled. */
  progress(timer: number): number;
  /** True from firing until the next step, including after restart or cancel. */
  fired(timer: number): boolean;
  /** Advance all slots, then call onFire synchronously in ascending slot order. */
  step(ctx: GameContext): void;
}

/**
 * Create preallocated timers. Invalid slots throw RangeError. Nonfinite durations
 * or nonpositive/nonfinite timesteps throw RangeError; zero/negative durations take one step.
 * Repeating timers rearm before callbacks. All timers advance before callbacks run.
 *
 * @param options Slot capacity and optional synchronous onFire callback.
 * @param options.capacity Number of timer slots.
 * @param options.onFire Called synchronously in ascending slot order.
 * @returns Timer slots implementing the gameplay lifecycle.
 *
 * @example
 * ```ts
 * import { createTimers, defineGame } from 'gameable';
 * const timers = createTimers({ capacity: 1 });
 * export default defineGame({ init(ctx) { timers.reset(); timers.start(ctx, 0, 1); }, systems: [ctx => timers.step(ctx)] });
 * ```
 */
export function createTimers(options: {
  capacity: number;
  onFire?: (ctx: GameContext, timer: number) => void;
}): Timers {
  const { capacity, onFire } = options;
  if (!Number.isSafeInteger(capacity) || capacity < 0)
    throw new RangeError('Invalid timer capacity');
  // Float64 holds exact integer step counts without a 32-bit rollover.
  const left = new Float64Array(capacity);
  const period = new Float64Array(capacity);
  const dt = new Float64Array(capacity);
  const running = new Uint8Array(capacity);
  const repeat = new Uint8Array(capacity);
  const fired = new Uint8Array(capacity);
  const check = (slot: number): void => {
    if (!Number.isInteger(slot) || slot < 0 || slot >= capacity)
      throw new RangeError('Invalid timer slot');
  };
  const keys = ['left', 'period', 'dt', 'running', 'repeat', 'fired'];
  const flags = ['running', 'repeat', 'fired'];
  return {
    start(ctx, slot, seconds, looping = false) {
      check(slot);
      const steps = secondsToSteps(seconds, ctx.dt);
      if (
        !Number.isFinite(seconds) ||
        !Number.isFinite(ctx.dt) ||
        ctx.dt <= 0 ||
        !Number.isSafeInteger(steps)
      )
        throw new RangeError('Invalid timer duration or timestep');
      left[slot] = period[slot] = steps;
      dt[slot] = ctx.dt;
      repeat[slot] = looping ? 1 : 0;
      running[slot] = 1;
    },
    cancel(slot) {
      check(slot);
      left[slot] = period[slot] = dt[slot] = running[slot] = repeat[slot] = 0;
    },
    active(slot) {
      check(slot);
      return running[slot] !== 0;
    },
    remaining(slot) {
      check(slot);
      return running[slot] ? left[slot] * dt[slot] : 0;
    },
    progress(slot) {
      check(slot);
      return period[slot] ? 1 - left[slot] / period[slot] : 0;
    },
    fired(slot) {
      check(slot);
      return fired[slot] !== 0;
    },
    step(ctx) {
      fired.fill(0);
      for (let i = 0; i < capacity; i++) {
        if (!running[i]) continue;
        left[i]--;
        if (left[i] !== 0) continue;
        fired[i] = 1;
        if (repeat[i]) left[i] = period[i];
        else running[i] = 0;
      }
      for (let i = 0; i < capacity; i++) if (fired[i]) onFire?.(ctx, i);
    },
    reset() {
      left.fill(0);
      period.fill(0);
      dt.fill(0);
      running.fill(0);
      repeat.fill(0);
      fired.fill(0);
    },
    snapshot() {
      return {
        left: Array.from(left),
        period: Array.from(period),
        dt: Array.from(dt),
        running: Array.from(running),
        repeat: Array.from(repeat),
        fired: Array.from(fired),
      };
    },
    restore(state) {
      if (!state || typeof state !== 'object') throw new Error('Invalid timer snapshot');
      const s = state as Record<string, unknown>;
      for (let k = 0; k < keys.length; k++) {
        const values = s[keys[k]];
        if (!Array.isArray(values) || values.length !== capacity)
          throw new Error('Invalid timer snapshot');
      }
      const rows = s as Record<string, number[]>;
      for (let i = 0; i < capacity; i++) {
        const p = rows.period[i],
          l = rows.left[i],
          d = rows.dt[i];
        if (
          !Number.isSafeInteger(p) ||
          p < 0 ||
          !Number.isSafeInteger(l) ||
          l < 0 ||
          l > p ||
          !Number.isFinite(d) ||
          d < 0 ||
          (p > 0 && d <= 0)
        )
          throw new Error('Invalid timer snapshot');
        for (let k = 0; k < flags.length; k++)
          if (rows[flags[k]][i] !== 0 && rows[flags[k]][i] !== 1)
            throw new Error('Invalid timer snapshot');
        if (
          (rows.running[i] && (!l || !p)) ||
          (!p && (l || d || rows.running[i] || rows.repeat[i])) ||
          (!rows.running[i] && l)
        )
          throw new Error('Invalid timer snapshot');
      }
      left.set(rows.left);
      period.set(rows.period);
      dt.set(rows.dt);
      running.set(rows.running);
      repeat.set(rows.repeat);
      fired.set(rows.fired);
    },
  };
}

describeModule({
  name: 'createTimers',
  category: 'time',
  description:
    'Fixed-step one-shot/repeating timer slots with persistence. Durations capture ctx.dt at start; zero/negative durations take one step.',
  aliases: ['timer', 'countdown', 'cooldown', 'interval'],
  options: {
    capacity: {
      type: 'number',
      description: 'Slot capacity (safe integer).',
      min: 0,
    },
    onFire: {
      type: 'function',
      description: '(ctx: GameContext, timer: number) => void. Slot-order callback.',
      optional: true,
    },
  },
  events: [
    {
      name: 'onFire',
      description: 'Runs after all timers advance, in ascending slot order.',
    },
  ],
  example:
    "import { createTimers, defineGame } from 'gameable';\nconst timers = createTimers({ capacity: 1 });\nexport default defineGame({ init(ctx) { timers.reset(); timers.start(ctx, 0, 1); }, systems: [ctx => timers.step(ctx)] });",
});
