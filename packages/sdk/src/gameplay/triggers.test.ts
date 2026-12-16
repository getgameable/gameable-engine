import { beforeEach, describe, expect, it } from 'vitest';
import {
  createFrameInput,
  createGameConfig,
  createMockHost,
  simulate,
} from '@gameable/test-harness';
import { defineGame, type GameContext } from '../defineGame';
import { Transform, removeComponent, removeEntity } from '../ecs';
import { prefab, resetPrefabRegistry } from '../prefab';
import { createGuest } from '../runtime';
import { createTriggers } from './triggers';

beforeEach(() => {
  resetPrefabRegistry();
});
function setup(options: Partial<Parameters<typeof createTriggers>[0]> = {}) {
  const part = createTriggers({ capacity: 3, watchCapacity: 3, ...options });
  let ctx!: GameContext;
  const entities: number[] = [];
  const actor = prefab({});
  const guest = createGuest(
    createMockHost(),
    defineGame({
      init(c) {
        ctx = c;
        part.reset();
        for (let i = 0; i < 4; i++) entities.push(c.spawn(actor, { x: 0, y: 0, z: 0 }));
      },
    }),
  );
  guest.init(createGameConfig());
  return { part, ctx, entities };
}

describe('triggers', () => {
  it('uses inclusive box bounds in all axes and sphere distance including zero radius', () => {
    const {
      part,
      ctx,
      entities: [e],
    } = setup();
    const box = part.addBox(-1, -2, -3, 1, 2, 3);
    const sphere = part.addSphere(0, 0, 0, 2);
    const point = part.addSphere(0, 0, 0, 0);
    part.watch(e);
    part.step(ctx);
    expect(part.count(point)).toBe(1);
    for (const [axis, bound] of [
      ['x', 1],
      ['y', 2],
      ['z', 3],
    ] as const) {
      for (const sign of [-1, 1]) {
        Transform[axis][e] = bound * sign;
        part.step(ctx);
        expect(part.inside(box, e)).toBe(true);
        Transform[axis][e] = (bound + 0.1) * sign;
        part.step(ctx);
        expect(part.inside(box, e)).toBe(false);
      }
      Transform[axis][e] = 0;
    }
    Transform.x[e] = 2;
    part.step(ctx);
    expect(part.inside(sphere, e)).toBe(true);
    Transform.y[e] = 0.1;
    part.step(ctx);
    expect(part.inside(sphere, e)).toBe(false);
    expect(part.inside(point, e)).toBe(false);
  });
  it('emits ALL exits before enters, volume ascending then insertion order', () => {
    const events: unknown[][] = [];
    const {
      part,
      ctx,
      entities: [a, b],
    } = setup({
      onEnter: (...args) => events.push(['enter', ...args]),
      onExit: (...args) => events.push(['exit', ...args]),
    });
    const left = part.addSphere(0, 0, 0, 1);
    const right = part.addSphere(10, 0, 0, 1);
    part.watch(b);
    part.watch(a);
    part.step(ctx);
    expect(events).toEqual([
      ['enter', ctx, left, b],
      ['enter', ctx, left, a],
    ]);
    events.length = 0;
    Transform.x[a] = 10;
    Transform.x[b] = 10;
    part.step(ctx);
    events.length = 0;
    Transform.x[a] = 0;
    Transform.x[b] = 0;
    part.step(ctx);
    expect(events).toEqual([
      ['exit', ctx, right, b],
      ['exit', ctx, right, a],
      ['enter', ctx, left, b],
      ['enter', ctx, left, a],
    ]);
    events.length = 0;
    part.step(ctx);
    expect(events).toEqual([]);
  });
  it('recenters boxes preserving size, and moves spheres preserving radius', () => {
    const {
      part,
      ctx,
      entities: [e],
    } = setup();
    const box = part.addBox(0, 0, 0, 2, 4, 6);
    const sphere = part.addSphere(0, 0, 0, 1);
    part.watch(e);
    part.moveTo(box, 10, 10, 10);
    part.moveTo(sphere, 10, 10, 10);
    Transform.x[e] = 11;
    Transform.y[e] = 10;
    Transform.z[e] = 10;
    part.step(ctx);
    expect(part.inside(box, e)).toBe(true);
    expect(part.inside(sphere, e)).toBe(true);
    Transform.y[e] = 12;
    Transform.z[e] = 13;
    part.step(ctx);
    expect(part.inside(box, e)).toBe(true);
    expect(part.inside(sphere, e)).toBe(false);
  });
  it('defers disabled exits until step and reenters after enabling', () => {
    const events: string[] = [];
    const {
      part,
      ctx,
      entities: [e],
    } = setup({ onEnter: () => events.push('in'), onExit: () => events.push('out') });
    const v = part.addSphere(0, 0, 0, 1);
    part.watch(e);
    part.step(ctx);
    part.enable(v, false);
    expect(part.count(v)).toBe(1);
    expect(events).toEqual(['in']);
    part.step(ctx);
    part.step(ctx);
    expect(events).toEqual(['in', 'out']);
    expect(part.count(v)).toBe(0);
    part.enable(v, true);
    part.step(ctx);
    expect(events).toEqual(['in', 'out', 'in']);
  });
  it('removes volumes with optional ordered exits and reuses the first free index', () => {
    const exits: number[] = [];
    const {
      part,
      ctx,
      entities: [a, b],
    } = setup({ onExit: (_c, _v, entity) => exits.push(entity) });
    part.addSphere(0, 0, 0, 1);
    part.addSphere(0, 0, 0, 1);
    part.addSphere(0, 0, 0, 1);
    part.watch(b);
    part.watch(a);
    part.step(ctx);
    expect(() => part.addSphere(0, 0, 0, 1)).toThrow();
    part.remove(1, ctx);
    expect(exits).toEqual([b, a]);
    expect(part.count(1)).toBe(0);
    part.remove(0);
    expect(exits).toEqual([b, a]);
    expect(part.addBox(0, 0, 0, 0, 0, 0)).toBe(0);
    expect(part.addSphere(0, 0, 0, 0)).toBe(1);
    expect(part.inside(1, a)).toBe(false);
  });
  it('deduplicates watches and keeps insertion order after unwatch', () => {
    const events: number[][] = [];
    const {
      part,
      ctx,
      entities: [a, b, c, d],
    } = setup({
      onExit: (_c, v, e) => events.push([v, e]),
      onEnter: (_c, v, e) => events.push([v, e]),
    });
    part.addSphere(0, 0, 0, 1);
    part.addSphere(0, 0, 0, 1);
    part.watch(c);
    part.watch(a);
    part.watch(b);
    part.watch(c);
    expect(() => {
      part.watch(d);
    }).toThrow();
    part.step(ctx);
    events.length = 0;
    part.unwatch(a, ctx);
    expect(events).toEqual([
      [0, a],
      [1, a],
    ]);
    expect(part.inside(0, b)).toBe(true);
    expect(part.count(0)).toBe(2);
    part.watch(d);
    part.step(ctx);
    events.length = 0;
    part.enable(0, false);
    part.step(ctx);
    expect(events).toEqual([
      [0, c],
      [0, b],
      [0, d],
    ]);
    events.length = 0;
    part.unwatch(b);
    part.unwatch(b, ctx);
    expect(events).toEqual([]);
  });
  it('auto-unwatches deleted entities after ordered exits and treats missing Transform as outside', () => {
    const exits: number[][] = [];
    const {
      part,
      ctx,
      entities: [a, b, c, d],
    } = setup({ onExit: (_ctx, v, e) => exits.push([v, e]) });
    part.addSphere(0, 0, 0, 1);
    part.addSphere(0, 0, 0, 1);
    part.watch(b);
    part.watch(a);
    part.watch(c);
    part.step(ctx);
    removeEntity(ctx.world, b);
    removeEntity(ctx.world, a);
    removeComponent(ctx.world, c, Transform);
    part.step(ctx);
    expect(exits).toEqual([
      [0, b],
      [0, a],
      [0, c],
      [1, b],
      [1, a],
      [1, c],
    ]);
    expect(part.count(0)).toBe(0);
    part.watch(d);
    expect(part.inside(0, b)).toBe(false);
    part.step(ctx);
    expect(part.inside(0, d)).toBe(true);
  });
  it('resets all volumes and watches without emitting callbacks', () => {
    let exits = 0;
    const {
      part,
      ctx,
      entities: [e],
    } = setup({ onExit: () => exits++ });
    part.addSphere(0, 0, 0, 1);
    part.watch(e);
    part.step(ctx);
    part.reset();
    expect(part.count(0)).toBe(0);
    expect(part.inside(0, e)).toBe(false);
    expect(exits).toBe(0);
    expect(part.addSphere(0, 0, 0, 1)).toBe(0);
    part.step(ctx);
    expect(part.count(0)).toBe(0);
  });
  it('validates capacities, geometry and live-volume calls', () => {
    for (const value of [0, -1, 0.5, Infinity]) {
      expect(() => createTriggers({ capacity: value, watchCapacity: 1 })).toThrow();
      expect(() => createTriggers({ capacity: 1, watchCapacity: value })).toThrow();
    }
    const { part } = setup();
    expect(() => part.addSphere(0, NaN, 0, 1)).toThrow();
    expect(() => part.addSphere(0, 0, 0, -1)).toThrow();
    expect(() => part.addBox(1, 0, 0, 0, 0, 0)).toThrow();
    expect(() => part.addBox(0, 0, 0, Infinity, 0, 0)).toThrow();
    for (const v of [-1, 0, 0.5, 3, NaN]) {
      expect(() => {
        part.remove(v);
      }).toThrow();
      expect(() => {
        part.enable(v, true);
      }).toThrow();
      expect(() => {
        part.moveTo(v, 0, 0, 0);
      }).toThrow();
      expect(part.count(v)).toBe(0);
      expect(part.inside(v, 1)).toBe(false);
    }
    const v = part.addSphere(0, 0, 0, 1);
    expect(() => {
      part.moveTo(v, NaN, 0, 0);
    }).toThrow();
    for (const e of [-1, 0.5, Infinity, 0x100000000])
      expect(() => {
        part.watch(e);
      }).toThrow();
  });
  it('JSON round-trips geometry, watch order and pending disabled exits; validates atomically', () => {
    const {
      part,
      ctx,
      entities: [a, b],
    } = setup();
    part.addBox(-1, -1, -1, 1, 1, 1);
    part.addSphere(0, 0, 0, 2);
    part.watch(b);
    part.watch(a);
    part.step(ctx);
    part.enable(0, false);
    const saved: unknown = JSON.parse(JSON.stringify(part.snapshot()));
    part.reset();
    part.restore(saved);
    expect(part.snapshot()).toEqual(saved);
    expect(part.count(0)).toBe(2);
    part.step(ctx);
    expect(part.count(0)).toBe(0);
    const good = part.snapshot() as Record<string, number[]>;
    const bad = [
      null,
      {},
      { ...good, watches: [a, a] },
      { ...good, kinds: [3, 0, 0] },
      { ...good, enabled: [2, 1, 0] },
      { ...good, geometry: Array(18).fill(NaN) },
      { ...good, bits: Array(9).fill(2) },
      { ...good, watches: [-1] },
      { ...good, watches: [] },
    ];
    for (const state of bad) {
      expect(() => {
        part.restore(state);
      }).toThrow();
      expect(part.snapshot()).toEqual(good);
    }
  });
});

function replayGame() {
  const part = createTriggers({ capacity: 2, watchCapacity: 1 });
  const actor = prefab({});
  let entity = 0;
  const hud = { inside: false, count: 0 };
  const definition = defineGame({
    init(ctx) {
      part.reset();
      part.addBox(-1, -1, -1, 1, 1, 1);
      part.addSphere(2, 0, 0, 1);
      entity = ctx.spawn(actor, { x: 0, y: 0, z: 0 });
      part.watch(entity);
    },
    systems: [
      (ctx) => {
        Transform.x[entity] = ctx.rng.float() * 4;
        if (ctx.frame % 37 === 0) part.enable(0, ctx.frame % 74 === 0);
        part.step(ctx);
        hud.inside = part.inside(0, entity);
        hud.count = part.count(1);
        ctx.hud.set(hud);
      },
    ],
    snapshot: () => JSON.parse(JSON.stringify(part.snapshot())) as unknown,
    restore(state) {
      part.reset();
      part.restore(state);
    },
  });
  const guest = createGuest(createMockHost({ seed: 123 }), definition);
  guest.init(createGameConfig({ seed: 123n }));
  return guest;
}
it('REPLAY DETERMINISM: trigger state affects 300 frame hashes identically', () => {
  const first = simulate(replayGame(), { frames: 300 });
  const second = simulate(replayGame(), { frames: 300 });
  expect(first.hud.length).toBeGreaterThan(1);
  expect(new Set(first.hashes).size).toBeGreaterThan(1);
  expect(second.hashes).toEqual(first.hashes);
});
it('SNAPSHOT: JSON part snapshot restored into a reset part continues for 150 frames', () => {
  const first = replayGame();
  for (let frame = 0; frame < 150; frame++) first.tick(createFrameInput({ frame }));
  const saved = first.snapshot();
  const expected: unknown[] = [];
  for (let frame = 150; frame < 300; frame++)
    expected.push(first.tick(createFrameInput({ frame })).hud);
  const second = replayGame();
  second.restore(saved);
  const actual: unknown[] = [];
  for (let frame = 150; frame < 300; frame++)
    actual.push(second.tick(createFrameInput({ frame })).hud);
  expect(actual).toEqual(expected);
});
