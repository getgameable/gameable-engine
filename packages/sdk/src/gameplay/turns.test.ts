import { expect, it } from 'vitest';
import { createTurns } from './turns';
import { defineGame, type GameContext } from '../defineGame';
import { createGuest } from '../runtime';
import {
  createFrameInput,
  createGameConfig,
  createMockHost,
  simulate,
} from '@gameable/test-harness';
const ctx = { dt: 0.1 } as GameContext;
it('starts in ordered round, turn, phase callbacks with default phase and no clock', () => {
  const events: string[] = [];
  const t = createTurns({
    seats: 3,
    onRound: (c, r) => {
      expect(c).toBe(ctx);
      events.push(`r${String(r)}`);
    },
    onTurn: (_c, s, r) => events.push(`t${String(s)}:${String(r)}`),
    onPhase: (_c, s, p) => events.push(`p${String(s)}:${String(p)}`),
  });
  expect(t.current()).toBe(-1);
  expect(t.phase()).toBe(-1);
  expect(t.phaseId()).toBe('');
  expect(t.round()).toBe(0);
  t.step(ctx);
  t.endTurn(ctx);
  t.nextPhase(ctx);
  expect(t.elapse(ctx, 10)).toBe(0);
  t.start(ctx, 1);
  expect(events).toEqual(['r1', 't1:1', 'p1:0']);
  expect(t.phaseId()).toBe('turn');
  expect(t.isTurn(1)).toBe(true);
  expect(t.isTurn(0)).toBe(false);
  expect(t.active(2)).toBe(true);
  for (let i = 0; i < 30; i++) t.step(ctx);
  expect(t.current()).toBe(1);
  expect(t.remainingSeconds()).toBe(0);
  expect(t.elapse(ctx, 1e12)).toBe(0);
});
it('advances phases, resetting only at the next turn and wraps at requested first seat', () => {
  const events: string[] = [];
  const t = createTurns({
    seats: 3,
    phases: ['draw', 'act'],
    turnSeconds: 1,
    onRound: (_c, r) => events.push(`r${String(r)}`),
    onTurn: (_c, s) => events.push(`t${String(s)}`),
  });
  t.start(ctx, 1);
  t.step(ctx);
  t.nextPhase(ctx);
  expect(t.phase()).toBe(1);
  expect(t.phaseId()).toBe('act');
  expect(t.remainingSeconds()).toBeCloseTo(0.9);
  t.nextPhase(ctx);
  expect(t.current()).toBe(2);
  expect(t.phase()).toBe(0);
  expect(t.remainingSeconds()).toBe(1);
  t.endTurn(ctx);
  expect(t.current()).toBe(0);
  expect(t.round()).toBe(1);
  t.endTurn(ctx);
  expect(t.current()).toBe(1);
  expect(t.round()).toBe(2);
  expect(events).toEqual(['r1', 't1', 't2', 't0', 'r2', 't1']);
});
it('skips once, repeated skip does not stack, and eliminated seats retain their pending skip', () => {
  const t = createTurns({ seats: 3 });
  t.start(ctx);
  t.skipNext(1);
  t.skipNext(1);
  t.endTurn(ctx);
  expect(t.current()).toBe(2);
  t.endTurn(ctx);
  t.endTurn(ctx);
  expect(t.current()).toBe(1);
  t.eliminate(ctx, 2);
  t.skipNext(2);
  t.endTurn(ctx);
  expect(t.current()).toBe(0);
  t.revive(2);
  t.endTurn(ctx);
  t.endTurn(ctx);
  expect(t.current()).toBe(0);
  t.endTurn(ctx);
  t.endTurn(ctx);
  expect(t.current()).toBe(2);
});
it('eliminating current ends immediately; sole seat repeats and none stops', () => {
  const t = createTurns({ seats: 2 });
  t.start(ctx);
  t.eliminate(ctx, 0);
  expect(t.current()).toBe(1);
  expect(t.active(0)).toBe(false);
  t.endTurn(ctx);
  expect(t.current()).toBe(1);
  expect(t.round()).toBe(2);
  t.skipNext(1);
  t.endTurn(ctx);
  expect(t.current()).toBe(1);
  expect(t.round()).toBe(4);
  t.eliminate(ctx, 1);
  expect(t.current()).toBe(-1);
  expect(t.phaseId()).toBe('');
  expect(t.remainingSeconds()).toBe(0);
  t.revive(0);
  expect(t.current()).toBe(-1);
  t.start(ctx);
  expect(t.current()).toBe(0);
});
it('eliminates the current seat immediately after JSON restore using the supplied ctx', () => {
  const source = createTurns({ seats: 2, phases: ['draw', 'act'], turnSeconds: 1 });
  source.start(ctx, 1);
  source.step(ctx);
  source.nextPhase(ctx);
  const restoredCtx = { dt: 0.2 } as GameContext;
  const events: string[] = [];
  const restored = createTurns({
    seats: 2,
    phases: ['draw', 'act'],
    turnSeconds: 1,
    onRound: (c, r) => {
      expect(c).toBe(restoredCtx);
      events.push(`r${String(r)}`);
    },
    onTurn: (c, s, r) => {
      expect(c).toBe(restoredCtx);
      events.push(`t${String(s)}:${String(r)}`);
    },
    onPhase: (c, s, p) => {
      expect(c).toBe(restoredCtx);
      events.push(`p${String(s)}:${String(p)}`);
    },
  });
  restored.restore(JSON.parse(JSON.stringify(source.snapshot())));
  expect(events).toEqual([]);
  restored.eliminate(restoredCtx, 1);
  expect(events).toEqual(['t0:1', 'p0:0']);
  expect(restored.current()).toBe(0);
  expect(restored.active(1)).toBe(false);
  expect(restored.phase()).toBe(0);
  expect(restored.remainingSeconds()).toBe(1);
});
it('starts at the first active seat or leaves none when all eliminated', () => {
  const t = createTurns({ seats: 2 });
  t.eliminate(ctx, 0);
  t.start(ctx);
  expect(t.current()).toBe(1);
  t.eliminate(ctx, 1);
  t.start(ctx);
  expect(t.current()).toBe(-1);
  t.reset();
  expect(t.active(0)).toBe(true);
  expect(t.current()).toBe(-1);
  expect(t.round()).toBe(0);
});
it('rounds durations once and times out before next-turn callbacks', () => {
  const events: string[] = [];
  const t = createTurns({
    seats: 2,
    turnSeconds: 0.25,
    onTimeout: (_c, s) => events.push(`out${String(s)}`),
    onTurn: (_c, s) => events.push(`turn${String(s)}`),
  });
  t.start(ctx);
  expect(t.remainingSeconds()).toBeCloseTo(0.3);
  t.step(ctx);
  t.step(ctx);
  expect(t.current()).toBe(0);
  t.step(ctx);
  expect(t.current()).toBe(1);
  expect(events).toEqual(['turn0', 'out0', 'turn1']);
});
it('elapse consumes partial and whole turns with per-turn callbacks and leftover steps', () => {
  const expired: number[] = [];
  const t = createTurns({ seats: 2, turnSeconds: 1, onTimeout: (_c, s) => expired.push(s) });
  expect(t.elapse(ctx, 100)).toBe(0);
  t.start(ctx);
  t.step(ctx);
  t.step(ctx);
  expect(t.elapse(ctx, 0)).toBe(0);
  expect(t.elapse(ctx, 0.3)).toBe(0);
  expect(t.remainingSeconds()).toBe(0.5);
  expect(t.elapse(ctx, 2.7)).toBe(3);
  expect(expired).toEqual([0, 1, 0]);
  expect(t.current()).toBe(1);
  expect(t.remainingSeconds()).toBeCloseTo(0.8);
});
it('elapse exact boundary restarts full clock and huge elapsed hits fast bounded catchup', () => {
  let timeouts = 0;
  const t = createTurns({ seats: 2, turnSeconds: 1, onTimeout: () => timeouts++ });
  t.start(ctx);
  expect(t.elapse(ctx, 1)).toBe(1);
  expect(t.remainingSeconds()).toBe(1);
  expect(t.elapse(ctx, 1e12)).toBe(2000);
  expect(timeouts).toBe(2001);
  expect(t.remainingSeconds()).toBe(1);
});
it('snapshot retains dt, remaining steps, phase, skips and eliminated seats without callbacks', () => {
  const a = createTurns({ seats: 3, phases: ['a', 'b'], turnSeconds: 1 });
  a.start(ctx, 1);
  a.skipNext(2);
  a.eliminate(ctx, 0);
  a.step(ctx);
  a.nextPhase(ctx);
  const b = createTurns({ seats: 3, phases: ['a', 'b'], turnSeconds: 1 });
  b.reset();
  b.restore(JSON.parse(JSON.stringify(a.snapshot())));
  expect(b.remainingSeconds()).toBe(0.9);
  expect(b.phaseId()).toBe('b');
  for (let i = 0; i < 30; i++) {
    a.step(ctx);
    b.step(ctx);
    expect(b.snapshot()).toEqual(a.snapshot());
  }
});
it('validates definitions, seats, elapsed time and malformed snapshots atomically', () => {
  for (const options of [
    { seats: 0 },
    { seats: 1, phases: [] },
    { seats: 1, phases: ['x', 'x'] },
    { seats: 1, turnSeconds: NaN },
  ])
    expect(() => createTurns(options)).toThrow();
  const t = createTurns({ seats: 2, turnSeconds: 1 });
  t.start(ctx);
  expect(() => t.active(-1)).toThrow();
  expect(() => {
    t.skipNext(2);
  }).toThrow();
  expect(() => {
    t.eliminate(ctx, 0.5);
  }).toThrow();
  expect(() => {
    t.revive(2);
  }).toThrow();
  expect(() => {
    t.start(ctx, 2);
  }).toThrow();
  expect(() => t.elapse(ctx, -1)).toThrow();
  expect(() => t.elapse(ctx, Infinity)).toThrow();
  const saved = t.snapshot();
  for (const s of [
    null,
    {},
    { ...(saved as object), remaining: -1 },
    { ...(saved as object), dt: NaN },
    { ...(saved as object), enabled: [1, 2] },
    { ...(saved as object), phase: 2 },
  ])
    expect(() => {
      t.restore(s);
    }).toThrow();
  expect(t.snapshot()).toEqual(saved);
});
function boot() {
  const part = createTurns({ seats: 3, phases: ['draw', 'act'], turnSeconds: 0.2 });
  const hud = { seat: 0, phase: 0, round: 0, time: 0 };
  const guest = createGuest(
    createMockHost({ seed: 91 }),
    defineGame({
      init(ctx) {
        part.reset();
        part.start(ctx);
      },
      systems: [
        (ctx) => {
          if (ctx.frame % 7 === 0) part.nextPhase(ctx);
          part.step(ctx);
          hud.seat = part.current();
          hud.phase = part.phase();
          hud.round = part.round();
          hud.time = part.remainingSeconds();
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
it('turns REPLAY DETERMINISM: 300 output hashes depend on turn state', () => {
  const a = simulate(boot().guest, { frames: 300 }),
    b = simulate(boot().guest, { frames: 300 });
  expect(a.hashes).toEqual(b.hashes);
  expect(new Set(a.hashes).size).toBeGreaterThan(1);
});
it('turns SNAPSHOT: JSON state in a fresh reset part continues 150 frames', () => {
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
