/**
 * The engine clock.
 *
 * One object, updated in place once per frame. Nothing here allocates, and
 * everything a module needs to know about "when" is on it.
 */

/** Read-only view of the engine clock, as modules and game code see it. */
export interface Time {
  /** `performance.now()` of the current frame, in milliseconds. */
  readonly now: number;
  /** Scaled seconds simulated since `start()`. */
  readonly elapsed: number;
  /** Length of one fixed step, in seconds. */
  readonly fixedDt: number;
  /**
   * Frames rendered since `start()`, starting at 0.
   *
   * Rendered frames, not fixed steps: on a 144 Hz display this runs ahead of
   * the simulation's own step counter, which the guest sees as its `frame`.
   */
  readonly renderFrame: number;
  /**
   * Simulation speed multiplier. `0` pauses, `0.5` is half speed.
   *
   * Changes how many fixed steps a frame buys, never how long a step is: a
   * fixed step is always `fixedDt`.
   */
  timeScale: number;
}

/** The engine's own handle on the clock: the same object, writable. */
export interface MutableTime extends Time {
  /** @inheritDoc */
  now: number;
  /** @inheritDoc */
  elapsed: number;
  /** @inheritDoc */
  fixedDt: number;
  /** @inheritDoc */
  renderFrame: number;
}

/**
 * Build an engine clock.
 *
 * @param fixedDt Length of one fixed step, in seconds.
 * @returns A clock at render frame 0, elapsed 0, `timeScale` 1.
 *
 * @example
 * ```ts
 * import { createTime } from 'gameable/core';
 *
 * const time = createTime(1 / 60);
 * time.timeScale = 0.5; // slow motion
 * console.log(time.fixedDt); // 0.016666…
 * ```
 */
export function createTime(fixedDt: number): MutableTime {
  let scale = 1;
  const reasons: string[] = [];
  let revision = 0;
  const time = {
    now: 0,
    elapsed: 0,
    fixedDt,
    renderFrame: 0,
    get timeScale() {
      return reasons.length ? 0 : scale;
    },
    set timeScale(value: number) {
      scale = value;
    },
  };
  owners.set(time, {
    push(reason) {
      if (!reasons.includes(reason)) {
        reasons.push(reason);
        revision++;
      }
    },
    pop(reason) {
      const i = reasons.indexOf(reason);
      if (i >= 0) {
        reasons.splice(i, 1);
        revision++;
      }
    },
    get revision() {
      return revision;
    },
    reasons() {
      return reasons;
    },
  });
  return time;
}

/**
 * Named, idempotent pause owners.
 *
 * @example const owners = pauseFor(engine.ctx.time); owners.push('menu'); owners.pop('menu');
 */
export interface PauseOwners {
  /** Changes whenever a reason is acquired or released. */
  readonly revision: number;
  /** Hold a reason until popped. */
  push(reason: string): void;
  /** Release only this reason. */
  pop(reason: string): void;
  /** Borrow the current reasons; do not mutate. */
  reasons(): readonly string[];
}
const owners = new WeakMap<object, PauseOwners>();
/**
 * Shared pause ownership for a clock, usable without a simulation tick.
 *
 * @param time Engine clock.
 * @returns Its pause controller.
 * @example pauseFor(engine.ctx.time).push('menu');
 */
export function pauseFor(time: { timeScale: number }): PauseOwners {
  let pause = owners.get(time);
  if (pause) return pause;
  const reasons: string[] = [];
  let revision = 0;
  let saved = 1;
  pause = {
    push(reason) {
      if (reasons.includes(reason)) return;
      if (!reasons.length) saved = time.timeScale;
      reasons.push(reason);
      revision++;
      time.timeScale = 0;
    },
    pop(reason) {
      const index = reasons.indexOf(reason);
      if (index < 0) return;
      reasons.splice(index, 1);
      revision++;
      if (!reasons.length) time.timeScale = saved;
    },
    get revision() {
      return revision;
    },
    reasons() {
      return reasons;
    },
  };
  owners.set(time, pause);
  return pause;
}
