import { describe, expect, it } from 'vitest';
import { createQuests } from './quests';
import { defineGame } from '../defineGame';
import { createGuest } from '../runtime';
import {
  createFrameInput,
  createGameConfig,
  createMockHost,
  simulate,
} from '@gameable/test-harness';

const definitions = [
  { id: 'first', objectives: [{ id: 'a', target: 2 }, { id: 'b' }] },
  { id: 'next', requires: ['first'], objectives: [{ id: 'a' }] },
];
function log() {
  return createQuests({ owners: 2, quests: definitions });
}

describe('quests', () => {
  it('resolves scoped ids, defaults and independent owners', () => {
    const q = log();
    expect(q.quest('next')).toBe(1);
    expect(q.objective('first', 'b')).toBe(1);
    expect(q.objective('next', 'a')).toBe(0);
    expect(q.status(0, 'next')).toBe('locked');
    expect(q.start(0, 'next')).toBe(false);
    expect(q.start(0, 'first')).toBe(true);
    expect(q.start(0, 0)).toBe(false);
    expect(q.status(1, 0)).toBe('available');
    expect(q.progress(0, 0, 'a')).toBe(1);
    expect(q.value(1, 0, 0)).toBe(0);
  });
  it('clamps, emits only changes and completes in callback order', () => {
    const events: string[] = [];
    const q = createQuests({
      owners: 1,
      quests: definitions,
      onStart: (o, i) => events.push(`start${String(o)}${String(i)}`),
      onProgress: (o, i, j, v) =>
        events.push(`progress${String(o)}${String(i)}${String(j)}:${String(v)}`),
      onObjectiveDone: (o, i, j) => events.push(`done${String(o)}${String(i)}${String(j)}`),
      onComplete: (o, i) => events.push(`complete${String(o)}${String(i)}`),
    });
    expect(q.progress(0, 0, 0)).toBe(0);
    q.start(0, 0);
    q.set(0, 0, 0, -5);
    q.progress(0, 0, 0, 10);
    q.set(0, 0, 0, 20);
    expect(q.done(0, 0, 0)).toBe(true);
    q.set(0, 0, 1, 1);
    expect(events).toEqual([
      'start00',
      'progress000:2',
      'done000',
      'progress001:1',
      'done001',
      'complete00',
    ]);
    expect(q.status(0, 0)).toBe('complete');
    expect(q.status(0, 1)).toBe('available');
    expect(q.set(0, 0, 0, 0)).toBe(2);
    expect(q.complete(0, 0)).toBe(false);
  });
  it('force completes available/active quests, visits objectives ascending and unlocks', () => {
    const events: number[] = [];
    const q = createQuests({
      owners: 1,
      quests: definitions,
      onObjectiveDone: (_o, _q, obj) => events.push(obj),
    });
    expect(q.complete(0, 1)).toBe(false);
    expect(q.complete(0, 0)).toBe(true);
    expect(events).toEqual([0, 1]);
    q.start(0, 1);
    expect(q.complete(0, 1)).toBe(true);
    expect(q.done(0, 1, 0)).toBe(true);
  });
  it('abandons only active quests, clears values and resets all state', () => {
    const q = log();
    expect(q.abandon(0, 0)).toBe(false);
    q.start(0, 0);
    q.progress(0, 0, 0);
    expect(q.abandon(0, 0)).toBe(true);
    expect(q.value(0, 0, 0)).toBe(0);
    expect(q.status(0, 0)).toBe('available');
    q.complete(0, 0);
    expect(q.abandon(0, 0)).toBe(false);
    q.reset();
    expect(q.snapshot()).toEqual(log().snapshot());
  });
  it('completes empty quests on start and handles no quests', () => {
    const q = createQuests({ owners: 1, quests: [{ id: 'empty', objectives: [] }] });
    q.start(0, 0);
    expect(q.status(0, 0)).toBe('complete');
    const empty = createQuests({ owners: 1, quests: [] });
    empty.restore(empty.snapshot());
  });
  it('rejects cycles, missing prerequisites, duplicate ids and invalid capacities/targets', () => {
    expect(() => createQuests({ owners: 0, quests: [] })).toThrow();
    expect(() =>
      createQuests({ owners: 1, quests: [{ id: 'x', requires: ['y'], objectives: [] }] }),
    ).toThrow(/x/);
    expect(() =>
      createQuests({
        owners: 1,
        quests: [
          { id: 'x', requires: ['y'], objectives: [] },
          { id: 'y', requires: ['x'], objectives: [] },
        ],
      }),
    ).toThrow(/cycle/);
    expect(() => createQuests({ owners: 1, quests: [definitions[0], definitions[0]] })).toThrow(
      /duplicate/,
    );
    expect(() =>
      createQuests({ owners: 1, quests: [{ id: 'x', objectives: [{ id: 'a' }, { id: 'a' }] }] }),
    ).toThrow(/duplicate/);
    for (const target of [0, -1, NaN, Infinity])
      expect(() =>
        createQuests({ owners: 1, quests: [{ id: 'x', objectives: [{ id: 'a', target }] }] }),
      ).toThrow();
  });
  it('rejects invalid calls with known ids in errors', () => {
    const q = log();
    expect(() => q.quest('missing')).toThrow(/first, next/);
    expect(() => q.objective(0, 'missing')).toThrow(/a, b/);
    expect(() => q.quest(0.5)).toThrow();
    expect(() => q.objective(0, 2)).toThrow();
    expect(() => q.status(2, 0)).toThrow();
    expect(() => q.set(0, 0, 0, NaN)).toThrow();
  });
  it('rejects malformed snapshots atomically', () => {
    const q = log();
    q.start(0, 0);
    q.progress(0, 0, 0);
    const saved = q.snapshot();
    for (const state of [
      null,
      {},
      { states: [4, 0, 0, 0], values: [0, 0, 0, 0, 0, 0] },
      { states: [2, 0, 0, 0], values: [0, 0, 0, 0, 0, 0] },
    ])
      expect(() => {
        q.restore(state);
      }).toThrow();
    expect(q.snapshot()).toEqual(saved);
  });
});

function boot() {
  const part = createQuests({
    owners: 1,
    quests: [{ id: 'quest', objectives: [{ id: 'goal', target: 1000 }] }],
  });
  const hud = { value: 0 };
  const guest = createGuest(
    createMockHost({ seed: 91 }),
    defineGame({
      init() {
        part.reset();
        part.start(0, 0);
      },
      systems: [
        (ctx) => {
          part.progress(0, 0, 0, ctx.rng.float());
          hud.value = part.value(0, 0, 0);
          ctx.hud.set(hud);
        },
      ],
      snapshot: () => JSON.parse(JSON.stringify(part.snapshot())) as unknown,
      restore: (state) => {
        part.restore(state);
      },
    }),
  );
  guest.init(createGameConfig({ seed: 91n, fixedHz: 60 }));
  return { part, guest };
}
it('quests REPLAY DETERMINISM: 300 output hashes depend on quest progress', () => {
  const a = simulate(boot().guest, { frames: 300 });
  const b = simulate(boot().guest, { frames: 300 });
  expect(a.hashes).toEqual(b.hashes);
  expect(new Set(a.hashes).size).toBeGreaterThan(1);
});
it('quests SNAPSHOT: JSON state in a fresh reset part continues 150 frames', () => {
  const first = boot();
  simulate(first.guest, { frames: 150 });
  const partState: unknown = JSON.parse(JSON.stringify(first.part.snapshot()));
  const saved = first.guest.snapshot();
  const expected: string[] = [];
  for (let frame = 150; frame < 300; frame++)
    expected.push(first.guest.tick(createFrameInput({ frame })).hud ?? '');
  const second = boot();
  second.part.reset();
  second.part.restore(partState);
  second.guest.restore(saved);
  const actual: string[] = [];
  for (let frame = 150; frame < 300; frame++)
    actual.push(second.guest.tick(createFrameInput({ frame })).hud ?? '');
  expect(actual).toEqual(expected);
});
