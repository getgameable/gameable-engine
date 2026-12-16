/**
 * Comfort in a headset: the rules that keep a following view from making anyone ill, as pure functions tested in
 * node. The module applies them each frame; a game only picks the options.
 *
 * - No camera motion the head did not make, except a gentle catch-up: while the followed hero stands within a
 *   small dead zone of where the view holds, the view holds still; once the hero has moved or turned past it, the
 *   view either glides after it (a critically damped approach, {@link CATCH_UP_RATE} a second) or snaps to it in
 *   one step, and holds again as soon as it has arrived.
 * - A narrowing view while moving: the module draws a tunnel ({@link ./narrow.ts}) whenever a catch-up is under way,
 *   open again as soon as the view holds.
 * - Turns smoothly by default (`controls.ts`, 90 degrees a second at full tilt, narrowed meanwhile); 30-degree
 *   steps a flick as the option (the Turning lever).
 * - The floor is always the person's real floor (`views.ts`, {@link followRig}).
 */
import type { Vec3 } from './views.js';

/** What a game may change about comfort; every default is the safe one. */
export interface ComfortOptions {
  /**
   * Turning with the right stick: smoothly while held (the default: 90 degrees a second at full tilt; steps
   * proved hard to use in a headset), or in 30-degree steps per flick. The Turning lever changes it.
   */
  readonly turn?: 'steps' | 'smooth';
  /** How a following view catches up with its hero: a short glide (the default), or one step. */
  readonly catchUp?: 'glide' | 'snap';
  /** Narrow the view (a soft tunnel) while it moves. Default `true`. */
  readonly narrow?: boolean;
  /** How far the hero may move before the view follows, real metres. Default {@link DEAD_ZONE}. */
  readonly deadZone?: number;
  /** How far the hero may turn before the view follows, radians. Default {@link YAW_DEAD_ZONE}. */
  readonly yawDeadZone?: number;
}

/** The documented defaults of {@link ComfortOptions}. */
export const COMFORT_DEFAULTS: Required<ComfortOptions> = Object.freeze({
  turn: 'smooth',
  catchUp: 'glide',
  narrow: true,
  deadZone: 0.35,
  yawDeadZone: 0.2,
});

/** How far the followed thing may stray before the view moves, metres. */
export const DEAD_ZONE = 0.35;
/** How far the followed thing may turn before the view turns, radians (about 11 degrees). */
export const YAW_DEAD_ZONE = 0.2;
/** The glide's approach rate, a second: the gap closes by about two thirds every 0.1 s. */
export const CATCH_UP_RATE = 10;
/** The gap at which a glide counts as arrived and the view holds, metres and radians. */
export const ARRIVED = 0.02;
/** A smooth turn's speed while the stick is held, radians a second (60 degrees a second). */
export const SMOOTH_TURN_RATE = Math.PI / 3;
/** How long the view stays narrowed after a snap, seconds. */
export const SNAP_NARROW_SECONDS = 0.25;

/** Where a following view holds, and whether it is on the move. */
export interface FollowState {
  /** The floor point the view holds, scene units. */
  at: [number, number, number];
  /** The facing the view holds, radians. */
  facing: number;
  /** True while the view is catching up (gliding, or just after a snap). */
  moving: boolean;
  /** Seconds left of a snap's narrowing. */
  narrowLeft: number;
  /** True once the first sample has been taken. */
  started: boolean;
}

/**
 * A fresh follow state, holding nowhere yet: the first sample is taken as it comes.
 *
 * @returns The state.
 * @example
 * ```ts
 * import { createFollowState } from 'gameable/xr';
 *
 * const state = createFollowState();
 * console.log(state.started); // false
 * ```
 */
export function createFollowState(): FollowState {
  return { at: [0, 0, 0], facing: 0, moving: false, narrowLeft: 0, started: false };
}

/**
 * The shortest signed turn from one yaw to another, radians in (-pi, pi].
 *
 * @param from The yaw now.
 * @param to The yaw wanted.
 * @returns The turn.
 * @example
 * ```ts
 * import { yawDelta } from 'gameable/xr';
 *
 * console.log(yawDelta(3, -3)); // about 0.283 (the short way round, not -6)
 * ```
 */
export function yawDelta(from: number, to: number): number {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/**
 * One frame of catching up: hold while the hero is within the dead zones; glide or snap after it when it is not.
 *
 * @param state The view's state, changed in place.
 * @param target Where the hero stands and faces this frame.
 * @param dt Seconds since the last frame.
 * @param options The comfort options; the defaults where omitted.
 * @returns The same state, for chaining.
 * @example
 * ```ts
 * import { catchUp, createFollowState } from 'gameable/xr';
 *
 * const state = createFollowState();
 * catchUp(state, { at: [0, 0, 0], facing: 0 }, 1 / 72); // the first sample: taken as is
 * catchUp(state, { at: [0.1, 0, 0], facing: 0 }, 1 / 72); // within the dead zone: holds
 * console.log(state.at[0], state.moving); // 0 false
 * ```
 */
export function catchUp(
  state: FollowState,
  target: { at: Vec3; facing: number },
  dt: number,
  options: ComfortOptions = {},
): FollowState {
  const o = { ...COMFORT_DEFAULTS, ...options };
  if (!state.started) {
    state.at = [target.at[0], target.at[1], target.at[2]];
    state.facing = target.facing;
    state.started = true;
    state.moving = false;
    state.narrowLeft = 0;
    return state;
  }
  const dx = target.at[0] - state.at[0];
  const dy = target.at[1] - state.at[1];
  const dz = target.at[2] - state.at[2];
  const gap = Math.hypot(dx, dz);
  const turn = yawDelta(state.facing, target.facing);
  const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
  state.narrowLeft = Math.max(0, state.narrowLeft - step);
  // Holding: nothing moves until the hero leaves the dead zone (a change of floor height follows too).
  const outside = gap > o.deadZone || Math.abs(turn) > o.yawDeadZone || Math.abs(dy) > o.deadZone;
  if (o.catchUp === 'snap') {
    // One step to the hero when it has left the dead zone; narrowed for a moment after.
    if (outside) {
      state.at = [target.at[0], target.at[1], target.at[2]];
      state.facing = target.facing;
      state.narrowLeft = SNAP_NARROW_SECONDS;
    }
    state.moving = state.narrowLeft > 0;
    return state;
  }
  if (!state.moving && !outside) return state;
  // Gliding: a damped approach; arrived when the gap is small, and then the view holds exactly there.
  const k = 1 - Math.exp(-CATCH_UP_RATE * step);
  if (gap <= ARRIVED && Math.abs(dy) <= ARRIVED && Math.abs(turn) <= ARRIVED) {
    state.at = [target.at[0], target.at[1], target.at[2]];
    state.facing = target.facing;
    state.moving = false;
    return state;
  }
  state.at = [state.at[0] + dx * k, state.at[1] + dy * k, state.at[2] + dz * k];
  state.facing += turn * k;
  state.moving = true;
  return state;
}

/**
 * How open the view should be this frame: 1 fully open, less while moving.
 *
 * @param open How open it is now, 0 to 1.
 * @param moving True while the view is catching up or turning smoothly.
 * @param dt Seconds since the last frame.
 * @param narrowed How open the narrowed view is (0: the tunnel at its narrowest, about 30 degrees each way). Default 0.
 * @returns How open it should be now.
 * @example
 * ```ts
 * import { narrowStep } from 'gameable/xr';
 *
 * console.log(narrowStep(1, true, 0.1) < 0.4); // true: well on the way to the narrowed view
 * console.log(narrowStep(0, false, 0.1) > 0.4); // true: opening again
 * ```
 */
export function narrowStep(open: number, moving: boolean, dt: number, narrowed = 0): number {
  const target = moving ? narrowed : 1;
  const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
  // Closing is quick (12 a second), opening gentler (6 a second), so the tunnel never pops.
  const k = 1 - Math.exp(-(moving ? 12 : 6) * step);
  return open + (target - open) * k;
}
