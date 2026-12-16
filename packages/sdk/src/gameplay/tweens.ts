import type { GameContext } from '../defineGame';
import { Transform } from '../ecs';
import { markMoved } from '../packing';
import { ease, type EaseName } from './ease';
import { secondsToSteps, type GameplayPart } from './steps';

/**
 * Preallocated numeric lane animations. Reset clears animations, leaving lanes intact.
 *
 * @example
 * ```ts
 * import { createTweens, type Tweens } from 'gameable';
 * const tweens: Tweens = createTweens({ capacity: 8 });
 * tweens.reset();
 * ```
 */
export interface Tweens extends GameplayPart {
  /**
   * Start at the current value or explicit from; replace the same target without onDone.
   * A Transform-lane tween must be stepped inside a game system.
   */
  start(
    ctx: GameContext,
    lane: Float32Array,
    index: number,
    to: number,
    seconds: number,
    easing?: EaseName,
    options?: { from?: number; loop?: 'none' | 'repeat' | 'yoyo' },
  ): number;
  /** Free one slot without onDone. Invalid slots throw RangeError. */
  stop(tween: number): void;
  /** Stop all, all on a lane, or one index on a lane. */
  stopAll(lane?: Float32Array, index?: number): void;
  /** Whether a slot is running. Invalid slots throw RangeError. */
  active(tween: number): boolean;
  /**
   * Advance all slots, then call onDone synchronously in ascending slot order.
   * Transform-lane tweens must be stepped inside a game system with a running guest.
   */
  step(ctx: GameContext): void;
}

/**
 * Create fixed-step tweens with registered lane names for snapshots. Built-in Transform
 * lanes follow ECS resizing. Custom names must be unique and cannot shadow built-ins;
 * each custom array must have one name. Snapshots include target values, which restore
 * writes back into the registered lanes. Reset and stop do not change lane values.
 * Start does not write until step. Repeat holds its final value until the next step;
 * yoyo swaps endpoints. All final writes and loop rearming precede onDone callbacks.
 * Nonfinite values/durations, invalid indices or timesteps throw RangeError.
 *
 * @param options Capacity, custom lanes and optional nonloop completion callback.
 * @param options.capacity Number of tween slots.
 * @param options.lanes Named custom Float32Array lanes.
 * @param options.onDone Called synchronously in ascending slot order for nonloop completions.
 * @returns The tween pool implementing the gameplay lifecycle.
 *
 * @example
 * ```ts
 * import { createTweens, defineGame, Transform } from 'gameable';
 * const tweens = createTweens({ capacity: 8 });
 * export default defineGame({ init(ctx) { tweens.reset(); tweens.start(ctx, Transform.x, 1, 5, 1); }, systems: [ctx => tweens.step(ctx)] });
 * ```
 */
export function createTweens(options: {
  capacity: number;
  lanes?: Record<string, Float32Array>;
  onDone?: (ctx: GameContext, tween: number) => void;
}): Tweens {
  const { capacity, onDone } = options;
  if (!Number.isSafeInteger(capacity) || capacity < 0)
    throw new RangeError('Invalid tween capacity');
  const transformKeys = ['x', 'y', 'z', 'qx', 'qy', 'qz', 'qw', 'sx', 'sy', 'sz'] as const;
  const names: string[] = [];
  const ids = new Map<string, number>();
  const custom = new Map<Float32Array, number>();
  const lanes: Float32Array[] = [];
  for (let i = 0; i < transformKeys.length; i++) {
    const name = 'Transform.' + transformKeys[i];
    ids.set(name, i);
    names.push(name);
  }
  if (options.lanes) {
    for (const name of Object.keys(options.lanes)) {
      const lane = options.lanes[name];
      if (ids.has(name) || custom.has(lane) || !(lane instanceof Float32Array))
        throw new Error('Invalid or duplicate tween lane');
      for (let i = 0; i < transformKeys.length; i++)
        if (lane === Transform[transformKeys[i]])
          throw new Error('Transform lanes already have names');
      const id = names.length;
      ids.set(name, id);
      custom.set(lane, id);
      names.push(name);
      lanes[id] = lane;
    }
  }
  const knownLanes = 'Unknown tween lane; known lanes: ' + names.join(', ');
  const easingNames = Object.keys(ease) as EaseName[];
  const easingIds = new Map<EaseName, number>();
  for (let i = 0; i < easingNames.length; i++) easingIds.set(easingNames[i], i);
  const unknownEase = 'Unknown easing; known ids: ' + easingNames.join(', ');
  const running = new Uint8Array(capacity);
  const done = new Uint8Array(capacity);
  const laneId = new Uint32Array(capacity);
  const target = new Float64Array(capacity);
  const from = new Float64Array(capacity);
  const to = new Float64Array(capacity);
  const steps = new Float64Array(capacity);
  const elapsed = new Float64Array(capacity);
  const curve = new Uint8Array(capacity);
  const loop = new Uint8Array(capacity);
  const laneAt = (id: number): Float32Array =>
    id < transformKeys.length ? Transform[transformKeys[id]] : lanes[id];
  const resolve = (lane: Float32Array): number => {
    for (let i = 0; i < transformKeys.length; i++)
      if (lane === Transform[transformKeys[i]]) return i;
    const id = custom.get(lane);
    if (id === undefined) throw new Error(knownLanes);
    return id;
  };
  const check = (slot: number): void => {
    if (!Number.isInteger(slot) || slot < 0 || slot >= capacity)
      throw new RangeError('Invalid tween slot');
  };
  const loopIds = new Map<string, number>([
    ['none', 0],
    ['repeat', 1],
    ['yoyo', 2],
  ]);
  const numericKeys = ['index', 'from', 'to', 'steps', 'elapsed', 'loop', 'value'];
  return {
    start(ctx, lane, index, end, seconds, easing = 'linear', settings) {
      const id = resolve(lane);
      const duration = secondsToSteps(seconds, ctx.dt);
      const begin = settings?.from ?? lane[index];
      const easingId = easingIds.get(easing);
      if (easingId === undefined) throw new Error(unknownEase);
      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= lane.length ||
        !Number.isFinite(begin) ||
        !Number.isFinite(end) ||
        !Number.isFinite(Math.fround(begin)) ||
        !Number.isFinite(Math.fround(end)) ||
        !Number.isFinite(seconds) ||
        !Number.isFinite(ctx.dt) ||
        ctx.dt <= 0 ||
        !Number.isSafeInteger(duration)
      )
        throw new RangeError('Invalid tween target, duration or timestep');
      const mode = loopIds.get(settings?.loop ?? 'none');
      if (mode === undefined) throw new Error('Invalid tween loop; known ids: none, repeat, yoyo');
      for (let i = 0; i < capacity; i++)
        if (running[i] && laneId[i] === id && target[i] === index) running[i] = 0;
      let slot = 0;
      while (slot < capacity && running[slot]) slot++;
      if (slot === capacity) throw new Error('Tween capacity exhausted');
      laneId[slot] = id;
      target[slot] = index;
      from[slot] = begin;
      to[slot] = end;
      steps[slot] = duration;
      elapsed[slot] = 0;
      curve[slot] = easingId;
      loop[slot] = mode;
      running[slot] = 1;
      return slot;
    },
    stop(slot) {
      check(slot);
      running[slot] = 0;
    },
    stopAll(lane, index) {
      const id = lane === undefined ? -1 : resolve(lane);
      for (let i = 0; i < capacity; i++)
        if (id === -1 || (laneId[i] === id && (index === undefined || target[i] === index)))
          running[i] = 0;
    },
    active(slot) {
      check(slot);
      return running[slot] !== 0;
    },
    step(ctx) {
      done.fill(0);
      for (let i = 0; i < capacity; i++) {
        if (!running[i]) continue;
        elapsed[i]++;
        const final = elapsed[i] === steps[i];
        const lane = laneAt(laneId[i]);
        lane[target[i]] = final
          ? to[i]
          : from[i] + (to[i] - from[i]) * ease[easingNames[curve[i]]](elapsed[i] / steps[i]);
        if (laneId[i] < transformKeys.length) markMoved(target[i]);
        if (!final) continue;
        if (!loop[i]) {
          running[i] = 0;
          done[i] = 1;
        } else {
          elapsed[i] = 0;
          if (loop[i] === 2) {
            const previous = from[i];
            from[i] = to[i];
            to[i] = previous;
          }
        }
      }
      for (let i = 0; i < capacity; i++) if (done[i]) onDone?.(ctx, i);
    },
    reset() {
      running.fill(0);
      done.fill(0);
      laneId.fill(0);
      target.fill(0);
      from.fill(0);
      to.fill(0);
      steps.fill(0);
      elapsed.fill(0);
      curve.fill(0);
      loop.fill(0);
    },
    snapshot() {
      const slots = [];
      for (let i = 0; i < capacity; i++)
        slots.push(
          running[i]
            ? {
                lane: names[laneId[i]],
                index: target[i],
                from: from[i],
                to: to[i],
                steps: steps[i],
                elapsed: elapsed[i],
                easing: easingNames[curve[i]],
                loop: loop[i],
                value: laneAt(laneId[i])[target[i]],
              }
            : null,
        );
      return { slots };
    },
    restore(state) {
      if (
        !state ||
        typeof state !== 'object' ||
        !('slots' in state) ||
        !Array.isArray(state.slots) ||
        state.slots.length !== capacity
      )
        throw new Error('Invalid tween snapshot');
      const slots: unknown[] = state.slots;
      for (let i = 0; i < capacity; i++) {
        const row = slots[i];
        if (row === null) continue;
        if (!row || typeof row !== 'object') throw new Error('Invalid tween snapshot');
        const r = row as Record<string, unknown>;
        const id = typeof r.lane === 'string' ? ids.get(r.lane) : undefined;
        if (
          id === undefined ||
          typeof r.easing !== 'string' ||
          !easingIds.has(r.easing as EaseName)
        )
          throw new Error('Invalid tween snapshot lane or easing');
        for (let k = 0; k < numericKeys.length; k++) {
          const value = r[numericKeys[k]];
          if (typeof value !== 'number' || !Number.isFinite(value))
            throw new Error('Invalid tween snapshot');
        }
        const n = r as Record<string, number>;
        if (
          !Number.isInteger(n.index) ||
          n.index < 0 ||
          n.index >= laneAt(id).length ||
          !Number.isSafeInteger(n.steps) ||
          n.steps < 1 ||
          !Number.isSafeInteger(n.elapsed) ||
          n.elapsed < 0 ||
          n.elapsed >= n.steps ||
          !Number.isInteger(n.loop) ||
          n.loop < 0 ||
          n.loop > 2 ||
          !Number.isFinite(Math.fround(n.from)) ||
          !Number.isFinite(Math.fround(n.to)) ||
          !Number.isFinite(Math.fround(n.value))
        )
          throw new Error('Invalid tween snapshot');
        for (let j = 0; j < i; j++) {
          const previous = slots[j] as Record<string, unknown> | null;
          if (previous && previous.lane === r.lane && previous.index === r.index)
            throw new Error('Duplicate tween snapshot target');
        }
      }
      this.reset();
      for (let i = 0; i < capacity; i++) {
        const row = slots[i];
        if (row === null) continue;
        const r = row as {
          lane: string;
          index: number;
          from: number;
          to: number;
          steps: number;
          elapsed: number;
          easing: EaseName;
          loop: number;
          value: number;
        };
        const id = ids.get(r.lane) ?? 0;
        laneId[i] = id;
        target[i] = r.index;
        from[i] = r.from;
        to[i] = r.to;
        steps[i] = r.steps;
        elapsed[i] = r.elapsed;
        curve[i] = easingIds.get(r.easing) ?? 0;
        loop[i] = r.loop;
        running[i] = 1;
        laneAt(id)[r.index] = r.value;
        if (id < transformKeys.length) markMoved(r.index);
      }
    },
  };
}
