import { expect, it } from 'vitest';
import { createWaves } from './waves';
import { defineGame, type GameContext } from '../defineGame';
import { createGuest } from '../runtime';
import {
  createFrameInput,
  createGameConfig,
  createMockHost,
  simulate,
} from '@gameable/test-harness';
const ctx = { dt: 0.1 } as GameContext;
it('delays first spawn and spaces attempts with rounded integer steps', () => {
  const spawns: number[] = [];
  const w = createWaves({
    waves: [{ count: 3, delay: 0.2, every: 0.25 }],
    onSpawn: (_ctx, _wave, i) => {
      spawns.push(i);
      return i + 1;
    },
  });
  expect(w.wave()).toBe(-1);
  expect(w.finished()).toBe(false);
  w.step(ctx);
  expect(spawns).toEqual([]);
  w.start(ctx);
  w.step(ctx);
  expect(spawns).toEqual([]);
  w.step(ctx);
  expect(spawns).toEqual([0]);
  w.step(ctx);
  w.step(ctx);
  expect(spawns).toEqual([0]);
  w.step(ctx);
  expect(spawns).toEqual([0, 1]);
  for (let i = 0; i < 3; i++) w.step(ctx);
  expect(spawns).toEqual([0, 1, 2]);
  expect(w.alive()).toBe(3);
  expect(w.spawned()).toBe(3);
});
it('capacity holds clock and killed tracks only this wave, exactly once', () => {
  const w = createWaves({
    waves: [{ count: 2, every: 0.2 }],
    maxAlive: 1,
    onSpawn: (_c, _w, i) => i + 1,
  });
  w.start(ctx);
  w.step(ctx);
  expect(w.alive()).toBe(1);
  for (let i = 0; i < 10; i++) w.step(ctx);
  expect(w.spawned()).toBe(1);
  expect(w.killed(0)).toBe(false);
  expect(w.killed(8)).toBe(false);
  expect(w.killed(1)).toBe(true);
  expect(w.killed(1)).toBe(false);
  w.step(ctx);
  expect(w.spawned()).toBe(1);
  w.step(ctx);
  expect(w.spawned()).toBe(2);
});
it('orders start, spawn, clear, next-step start and final all-clear', () => {
  const events: string[] = [];
  const w = createWaves({
    waves: [
      { count: 1, every: 0 },
      { count: 1, every: 0 },
    ],
    onSpawn: (c, wave, i) => {
      expect(c).toBe(ctx);
      events.push(`spawn${String(wave)}${String(i)}`);
      return wave + 1;
    },
    onWaveStart: (_c, i) => events.push(`start${String(i)}`),
    onWaveClear: (_c, i) => events.push(`clear${String(i)}`),
    onAllClear: () => events.push('all'),
  });
  w.start(ctx);
  w.step(ctx);
  w.step(ctx);
  expect(events).toEqual(['start0', 'spawn00']);
  w.killed(1);
  w.step(ctx);
  expect(events.at(-1)).toBe('clear0');
  w.step(ctx);
  expect(events.at(-1)).toBe('start1');
  expect(w.killed(1)).toBe(false);
  w.step(ctx);
  w.killed(2);
  w.step(ctx);
  w.step(ctx);
  expect(events).toEqual(['start0', 'spawn00', 'clear0', 'start1', 'spawn10', 'clear1', 'all']);
  expect(w.finished()).toBe(true);
  expect(w.wave()).toBe(1);
});
it('failed spawns count as attempts, zero-count waves clear and loops restart', () => {
  const events: number[] = [];
  const w = createWaves({
    waves: [
      { count: 0, every: 0 },
      { count: 2, every: 0 },
    ],
    loop: true,
    onSpawn: (_c, _w, i) => {
      events.push(i);
      return 0;
    },
    onAllClear: () => {
      throw new Error('loop must not finish');
    },
  });
  w.start(ctx);
  w.step(ctx);
  w.step(ctx);
  expect(w.wave()).toBe(1);
  w.step(ctx);
  w.step(ctx);
  expect(events).toEqual([0, 1]);
  expect(w.finished()).toBe(false);
  w.step(ctx);
  expect(w.wave()).toBe(0);
});
it('stop/reset discard state, restart wave zero; empty waves finish once', () => {
  const w = createWaves({ waves: [{ count: 1, every: 1 }], onSpawn: () => 1 });
  const initial = w.snapshot();
  w.start(ctx);
  w.step(ctx);
  w.stop();
  expect(w.snapshot()).toEqual(initial);
  expect(w.killed(1)).toBe(false);
  w.start(ctx);
  expect(w.spawned()).toBe(0);
  w.reset();
  expect(w.snapshot()).toEqual(initial);
  let clears = 0;
  const empty = createWaves({ waves: [], onSpawn: () => 0, onAllClear: () => clears++ });
  empty.start(ctx);
  empty.step(ctx);
  expect(empty.finished()).toBe(true);
  expect(clears).toBe(1);
  empty.restore(empty.snapshot());
});
it('validates options, dt, returned entity ids and malformed snapshots', () => {
  for (const waves of [
    [{ count: -1, every: 1 }],
    [{ count: 1, every: NaN }],
    [{ count: 1, every: 1, delay: -1 }],
  ])
    expect(() => createWaves({ waves, onSpawn: () => 0 })).toThrow();
  expect(() => createWaves({ waves: [], maxAlive: 0, onSpawn: () => 0 })).toThrow();
  const bad = createWaves({ waves: [{ count: 1, every: 0 }], onSpawn: () => -1 });
  bad.start(ctx);
  expect(() => {
    bad.step(ctx);
  }).toThrow();
  expect(() => {
    bad.start({ dt: 0 } as GameContext);
  }).toThrow();
  const w = createWaves({ waves: [{ count: 2, every: 0 }], onSpawn: () => 1 });
  w.start(ctx);
  w.step(ctx);
  expect(() => {
    w.step(ctx);
  }).toThrow(/unique/);
  const saved = w.snapshot();
  for (const s of [
    null,
    {},
    { ...(saved as object), living: 2 },
    { ...(saved as object), entities: [1, 1] },
    { ...(saved as object), remaining: -1 },
  ])
    expect(() => {
      w.restore(s);
    }).toThrow();
  expect(w.snapshot()).toEqual(saved);
});
it('snapshot preserves pending next-wave transition and held countdown', () => {
  const options = {
    waves: [
      { count: 1, every: 0.3 },
      { count: 2, every: 0.3, delay: 0.2 },
    ],
    onSpawn: () => 0,
  };
  const a = createWaves(options),
    b = createWaves(options);
  a.start(ctx);
  a.step(ctx);
  b.restore(JSON.parse(JSON.stringify(a.snapshot())));
  for (let i = 0; i < 10; i++) {
    a.step(ctx);
    b.step(ctx);
    expect(b.snapshot()).toEqual(a.snapshot());
  }
});
function boot() {
  const part = createWaves({
    waves: [
      { count: 7, every: 0.05, delay: 0.1 },
      { count: 5, every: 0.03 },
    ],
    loop: true,
    maxAlive: 2,
    onSpawn: (ctx) => ctx.frame + 1,
  });
  const hud = { wave: 0, spawned: 0, alive: 0 };
  const guest = createGuest(
    createMockHost({ seed: 91 }),
    defineGame({
      init(ctx) {
        part.reset();
        part.start(ctx);
      },
      systems: [
        (ctx) => {
          part.killed(ctx.frame);
          part.step(ctx);
          hud.wave = part.wave();
          hud.spawned = part.spawned();
          hud.alive = part.alive();
          ctx.hud.set(hud);
        },
      ],
      snapshot: () => JSON.parse(JSON.stringify(part.snapshot())) as unknown,
      restore: (s) => {
        part.restore(s);
      },
    }),
  );
  guest.init(createGameConfig({ seed: 91n, fixedHz: 60 }));
  return { part, guest };
}
it('waves REPLAY DETERMINISM: 300 output hashes depend on wave state', () => {
  const a = simulate(boot().guest, { frames: 300 }),
    b = simulate(boot().guest, { frames: 300 });
  expect(a.hashes).toEqual(b.hashes);
  expect(new Set(a.hashes).size).toBeGreaterThan(1);
});
it('waves SNAPSHOT: JSON state in a fresh reset part continues 150 frames', () => {
  const a = boot();
  simulate(a.guest, { frames: 150 });
  const state: unknown = JSON.parse(JSON.stringify(a.part.snapshot()));
  const saved = a.guest.snapshot();
  const expected: string[] = [];
  for (let frame = 150; frame < 300; frame++)
    expected.push(a.guest.tick(createFrameInput({ frame })).hud ?? '');
  const b = boot();
  b.part.reset();
  b.part.restore(state);
  b.guest.restore(saved);
  const actual: string[] = [];
  for (let frame = 150; frame < 300; frame++)
    actual.push(b.guest.tick(createFrameInput({ frame })).hud ?? '');
  expect(actual).toEqual(expected);
});
