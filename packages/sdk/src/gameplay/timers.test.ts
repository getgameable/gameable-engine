import { describe, expect, it } from 'vitest';
import {
  createFrameInput,
  createGameConfig,
  createMockHost,
  simulate,
} from '@gameable/test-harness';
import { defineGame, type GameContext } from '../defineGame';
import { createGuest } from '../runtime';
import { createTimers } from './timers';

const ctx = { dt: 1 / 60 } as GameContext;

describe('timers', () => {
  it('fires a one-second timer on exactly step 60, keeping fired for one step', () => {
    const calls: number[] = [];
    const timers = createTimers({
      capacity: 1,
      onFire: (context, slot) => {
        expect(context).toBe(ctx);
        calls.push(slot);
      },
    });
    expect(timers.progress(0)).toBe(0);
    timers.start(ctx, 0, 1);
    expect(timers.remaining(0)).toBe(1);
    for (let i = 1; i < 60; i++) {
      timers.step(ctx);
      expect(calls).toEqual([]);
    }
    expect(timers.active(0)).toBe(true);
    expect(timers.progress(0)).toBeCloseTo(59 / 60);
    timers.step(ctx);
    expect(calls).toEqual([0]);
    expect(timers.active(0)).toBe(false);
    expect(timers.remaining(0)).toBe(0);
    expect(timers.progress(0)).toBe(1);
    expect(timers.fired(0)).toBe(true);
    timers.cancel(0);
    expect(timers.fired(0)).toBe(true);
    timers.step(ctx);
    expect(timers.fired(0)).toBe(false);
  });
  it('repeats, restarts, cancels and uses the original dt', () => {
    const calls: number[] = [];
    const timers = createTimers({
      capacity: 2,
      onFire: (_, slot) => {
        calls.push(slot);
      },
    });
    timers.start(ctx, 1, 2 / 60, true);
    timers.start(ctx, 0, 2 / 60, true);
    timers.step({ dt: 1 } as GameContext);
    expect(timers.remaining(0)).toBe(1 / 60);
    timers.step(ctx);
    expect(calls).toEqual([0, 1]);
    expect(timers.progress(0)).toBe(0);
    timers.step(ctx);
    timers.start(ctx, 0, 1);
    timers.cancel(1);
    expect(timers.fired(1)).toBe(false);
    expect(timers.progress(1)).toBe(0);
    expect(timers.remaining(0)).toBe(1);
    expect(timers.active(1)).toBe(false);
    timers.reset();
    expect(timers.snapshot()).toEqual(createTimers({ capacity: 2 }).snapshot());
  });
  it('rounds durations, treats nonpositive durations as one step and validates inputs', () => {
    const timers = createTimers({ capacity: 1 });
    for (const seconds of [0, -1, 0.001, 1.4 / 60]) {
      timers.start(ctx, 0, seconds);
      timers.step(ctx);
      expect(timers.fired(0)).toBe(true);
    }
    for (const slot of [-1, 1, 0.5, NaN]) {
      expect(() => {
        timers.start(ctx, slot, 1);
      }).toThrow(RangeError);
      expect(() => {
        timers.cancel(slot);
      }).toThrow(RangeError);
      expect(() => timers.active(slot)).toThrow(RangeError);
      expect(() => timers.remaining(slot)).toThrow(RangeError);
      expect(() => timers.progress(slot)).toThrow(RangeError);
      expect(() => timers.fired(slot)).toThrow(RangeError);
    }
    for (const seconds of [NaN, Infinity])
      expect(() => {
        timers.start(ctx, 0, seconds);
      }).toThrow(RangeError);
    expect(() => {
      timers.start({ dt: 0 } as GameContext, 0, 1);
    }).toThrow(RangeError);
    expect(() => createTimers({ capacity: -1 })).toThrow(RangeError);
    createTimers({ capacity: 0 }).step(ctx);
  });
  it('validates snapshots atomically', () => {
    const timers = createTimers({ capacity: 1 });
    timers.start(ctx, 0, 1);
    const before = timers.snapshot();
    for (const state of [
      null,
      {},
      { left: [] },
      { ...(before as object), period: [-1] },
      { ...(before as object), running: [2] },
      { ...(before as object), left: [0] },
    ]) {
      expect(() => {
        timers.restore(state);
      }).toThrow();
      expect(timers.snapshot()).toEqual(before);
    }
  });
  it('replays deterministically for 300 guest frames', () => {
    function run() {
      const timers = createTimers({
        capacity: 2,
        onFire: (context, slot) => {
          timers.start(context, slot, context.rng.float() * 0.2);
        },
      });
      const hud = { remaining: 0, progress: 0 };
      const game = defineGame({
        init(context) {
          timers.reset();
          timers.start(context, 0, 0.1);
          timers.start(context, 1, 0.2, true);
        },
        systems: [
          (context) => {
            timers.step(context);
            hud.remaining = timers.remaining(0);
            hud.progress = timers.progress(1);
            context.hud.set(hud);
          },
        ],
      });
      const guest = createGuest(createMockHost({ seed: 123, nowMs: () => 0 }), game);
      guest.init(createGameConfig({ seed: 123n, fixedHz: 60 }));
      return simulate(guest, { frames: 300 }).hashes;
    }
    expect(run()).toEqual(run());
  });
  it('continues 150 frames after a JSON snapshot into a fresh reset part', () => {
    const timers = createTimers({ capacity: 2 });
    timers.start(ctx, 0, 2.8);
    timers.start(ctx, 1, 0.13, true);
    for (let i = 0; i < 150; i++) timers.step(ctx);
    const restored = createTimers({ capacity: 2 });
    restored.reset();
    restored.restore(JSON.parse(JSON.stringify(timers.snapshot())));
    for (let i = 150; i < 300; i++) {
      timers.step(ctx);
      restored.step(ctx);
      for (let slot = 0; slot < 2; slot++)
        expect([
          restored.remaining(slot),
          restored.progress(slot),
          restored.active(slot),
          restored.fired(slot),
        ]).toEqual([
          timers.remaining(slot),
          timers.progress(slot),
          timers.active(slot),
          timers.fired(slot),
        ]);
    }
    // Also exercises guest snapshot hooks and frame input plumbing.
    const game = defineGame({
      snapshot: () => timers.snapshot(),
      restore: (s) => {
        timers.restore(s);
      },
    });
    const guest = createGuest(createMockHost({ seed: 1, nowMs: () => 0 }), game);
    guest.init(createGameConfig());
    guest.tick(createFrameInput());
    const saved = guest.snapshot();
    guest.restore(saved);
  });
});
