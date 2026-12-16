import { describe, expect, it, vi } from 'vitest';
import { createGameConfig, createMockHost, simulate } from '@gameable/test-harness';
import { defineGame, type GameContext } from '../defineGame';
import { Transform } from '../ecs';
import { createGuest } from '../runtime';
import { createTweens } from './tweens';

const ctx = { dt: 1 / 60 } as GameContext;

describe('tweens', () => {
  it('advances exactly 60 steps and completes exactly at the target', () => {
    const lane = new Float32Array([2]);
    const done = vi.fn();
    const tweens = createTweens({ capacity: 1, lanes: { value: lane }, onDone: done });
    expect(tweens.start(ctx, lane, 0, 8, 1)).toBe(0);
    expect(lane[0]).toBe(2);
    for (let i = 0; i < 59; i++) tweens.step(ctx);
    expect(lane[0]).toBeCloseTo(7.9);
    expect(tweens.active(0)).toBe(true);
    expect(done).not.toHaveBeenCalled();
    tweens.step(ctx);
    expect(lane[0]).toBe(8);
    expect(tweens.active(0)).toBe(false);
    expect(done).toHaveBeenCalledExactlyOnceWith(ctx, 0);
    tweens.step(ctx);
    expect(done).toHaveBeenCalledTimes(1);
  });
  it('uses explicit from and easing; nonpositive durations take one step', () => {
    const lane = new Float32Array([100]);
    const tweens = createTweens({ capacity: 1, lanes: { value: lane } });
    tweens.start(ctx, lane, 0, 8, 4 / 60, 'quadIn', { from: 0 });
    tweens.step(ctx);
    expect(lane[0]).toBe(0.5);
    for (const seconds of [0, -1, 0.001]) {
      tweens.start(ctx, lane, 0, 9, seconds);
      tweens.step(ctx);
      expect(lane[0]).toBe(9);
      expect(tweens.active(0)).toBe(false);
    }
  });
  it('allocates first free slot and replaces a target even when full without onDone', () => {
    const lane = new Float32Array(3);
    const done = vi.fn();
    const tweens = createTweens({ capacity: 2, lanes: { value: lane }, onDone: done });
    expect(tweens.start(ctx, lane, 0, 1, 1)).toBe(0);
    expect(tweens.start(ctx, lane, 1, 1, 1)).toBe(1);
    expect(() => tweens.start(ctx, lane, 2, 1, 1)).toThrow(/capacity/);
    expect(tweens.start(ctx, lane, 1, 3, 1)).toBe(1);
    expect(done).not.toHaveBeenCalled();
    tweens.stop(0);
    expect(tweens.start(ctx, lane, 2, 1, 1)).toBe(0);
    tweens.stopAll();
    expect(tweens.active(0)).toBe(false);
    expect(tweens.active(1)).toBe(false);
  });
  it('stops by lane and index, leaving values intact', () => {
    const a = new Float32Array(2),
      b = new Float32Array(1);
    const tweens = createTweens({ capacity: 3, lanes: { a, b } });
    tweens.start(ctx, a, 0, 1, 1);
    tweens.start(ctx, a, 1, 1, 1);
    tweens.start(ctx, b, 0, 1, 1);
    tweens.step(ctx);
    const value = a[0];
    tweens.stopAll(a, 0);
    expect(tweens.active(0)).toBe(false);
    expect(tweens.active(1)).toBe(true);
    tweens.stopAll(a);
    expect(tweens.active(1)).toBe(false);
    expect(tweens.active(2)).toBe(true);
    tweens.reset();
    expect(a[0]).toBe(value);
    expect(tweens.active(2)).toBe(false);
  });
  it('repeats or yoyos without calling onDone', () => {
    const lane = new Float32Array(2);
    const done = vi.fn();
    const tweens = createTweens({ capacity: 2, lanes: { lane }, onDone: done });
    tweens.start(ctx, lane, 0, 2, 2 / 60, 'linear', { loop: 'repeat' });
    tweens.start(ctx, lane, 1, 2, 2 / 60, 'linear', { loop: 'yoyo' });
    tweens.step(ctx);
    expect(Array.from(lane)).toEqual([1, 1]);
    tweens.step(ctx);
    expect(Array.from(lane)).toEqual([2, 2]);
    tweens.step(ctx);
    expect(Array.from(lane)).toEqual([1, 1]);
    tweens.step(ctx);
    expect(Array.from(lane)).toEqual([2, 0]);
    expect(done).not.toHaveBeenCalled();
    expect(tweens.active(0)).toBe(true);
    expect(tweens.active(1)).toBe(true);
  });
  it('finishes all writes before ascending callbacks and permits callback restarts', () => {
    const lane = new Float32Array(2),
      order: number[] = [];
    const tweens = createTweens({
      capacity: 2,
      lanes: { lane },
      onDone: (context, slot) => {
        expect(Array.from(lane)).toEqual([1, 1]);
        order.push(slot);
        tweens.start(context, lane, slot, 2, 1);
      },
    });
    tweens.start(ctx, lane, 1, 1, 0);
    tweens.start(ctx, lane, 0, 1, 0);
    tweens.step(ctx);
    expect(order).toEqual([0, 1]);
    expect(tweens.active(0)).toBe(true);
    expect(tweens.active(1)).toBe(true);
  });
  it('validates capacities, slots, lanes, durations, targets and easing names', () => {
    const lane = new Float32Array(1);
    const tweens = createTweens({ capacity: 1, lanes: { lane } });
    expect(() => createTweens({ capacity: -1 })).toThrow(RangeError);
    expect(() => createTweens({ capacity: 1, lanes: { a: lane, b: lane } })).toThrow();
    expect(() => createTweens({ capacity: 1, lanes: { 'Transform.x': lane } })).toThrow();
    expect(() => tweens.start(ctx, new Float32Array(1), 0, 1, 1)).toThrow(/Transform.x.*lane/);
    expect(() => {
      tweens.stopAll(new Float32Array(1));
    }).toThrow(/known lanes/);
    for (const slot of [-1, 1, 0.5, NaN]) {
      expect(() => {
        tweens.stop(slot);
      }).toThrow(RangeError);
      expect(() => tweens.active(slot)).toThrow(RangeError);
    }
    for (const index of [-1, 1, 0.5, NaN])
      expect(() => tweens.start(ctx, lane, index, 1, 1)).toThrow(RangeError);
    for (const value of [NaN, Infinity, 1e100])
      expect(() => tweens.start(ctx, lane, 0, value, 1)).toThrow(RangeError);
    expect(() => tweens.start(ctx, lane, 0, 1, Infinity)).toThrow(RangeError);
    expect(() => tweens.start({ dt: 0 } as GameContext, lane, 0, 1, 1)).toThrow(RangeError);
    expect(() => tweens.start(ctx, lane, 0, 1, 1, 'bad' as 'linear')).toThrow(/known ids.*linear/);
    expect(() => createTweens({ capacity: 0, lanes: { lane } }).start(ctx, lane, 0, 1, 1)).toThrow(
      /capacity/,
    );
  });
  it('names Transform lanes and resolves arrays after guest initialization', () => {
    const tweens = createTweens({ capacity: 1 });
    const game = defineGame({
      world: { maxEntities: 128 },
      init(context) {
        tweens.reset();
        tweens.start(context, Transform.x, 1, 5, 0);
      },
      systems: [
        (context) => {
          tweens.step(context);
        },
      ],
    });
    const guest = createGuest(createMockHost({ seed: 1, nowMs: () => 0 }), game);
    guest.init(createGameConfig());
    expect(tweens.snapshot()).toMatchObject({ slots: [{ lane: 'Transform.x' }] });
    simulate(guest, { frames: 1 });
    expect(Transform.x[1]).toBe(5);
    expect(tweens.active(0)).toBe(false);
  });
  it('validates snapshots atomically, rejecting unknown lanes and duplicate targets', () => {
    const lane = new Float32Array(2);
    const tweens = createTweens({ capacity: 2, lanes: { lane } });
    tweens.start(ctx, lane, 0, 1, 1);
    const before = tweens.snapshot() as { slots: (Record<string, unknown> | null)[] };
    const row = before.slots[0]!;
    for (const state of [
      null,
      {},
      { slots: [] },
      { slots: [{ ...row, lane: 'missing' }, null] },
      { slots: [{ ...row, steps: 0 }, null] },
      { slots: [{ ...row, elapsed: 60 }, null] },
      { slots: [{ ...row, index: 2 }, null] },
      { slots: [row, row] },
      { slots: [{ ...row, value: Infinity }, null] },
    ]) {
      expect(() => {
        tweens.restore(state);
      }).toThrow();
      expect(tweens.snapshot()).toEqual(before);
    }
  });
  it('replays deterministically for 300 guest frames', () => {
    function run() {
      const lane = new Float32Array(1);
      const hud = { value: 0 };
      const tweens = createTweens({
        capacity: 1,
        lanes: { lane },
        onDone: (context) => {
          tweens.start(context, lane, 0, context.rng.float() * 10, 0.1, 'bounceOut');
        },
      });
      const game = defineGame({
        init(context) {
          lane.fill(0);
          tweens.reset();
          tweens.start(context, lane, 0, context.rng.float(), 0.2);
        },
        systems: [
          (context) => {
            tweens.step(context);
            hud.value = lane[0];
            context.hud.set(hud);
          },
        ],
      });
      const guest = createGuest(createMockHost({ seed: 123, nowMs: () => 0 }), game);
      guest.init(createGameConfig({ seed: 123n }));
      return simulate(guest, { frames: 300 }).hashes;
    }
    expect(run()).toEqual(run());
  });
  it('continues 150 frames from a JSON snapshot including loop direction and lane values', () => {
    const a = new Float32Array(3),
      b = new Float32Array(3);
    const first = createTweens({ capacity: 3, lanes: { lane: a } });
    const second = createTweens({ capacity: 3, lanes: { lane: b } });
    first.start(ctx, a, 0, 7, 4, 'elasticOut');
    first.start(ctx, a, 1, 5, 0.13, 'quadIn', { loop: 'repeat' });
    first.start(ctx, a, 2, 3, 0.21, 'sineInOut', { loop: 'yoyo' });
    for (let i = 0; i < 150; i++) first.step(ctx);
    second.reset();
    second.restore(JSON.parse(JSON.stringify(first.snapshot())));
    expect(b).toEqual(a);
    for (let i = 150; i < 300; i++) {
      first.step(ctx);
      second.step(ctx);
      expect(b).toEqual(a);
      for (let j = 0; j < 3; j++) expect(second.active(j)).toBe(first.active(j));
    }
  });
});
