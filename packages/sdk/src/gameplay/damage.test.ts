import { beforeEach, describe, expect, it } from 'vitest';
import {
  createFrameInput,
  createGameConfig,
  createMockHost,
  simulate,
} from '@gameable/test-harness';
import { defineGame, type GameContext } from '../defineGame';
import { Health, getMaxEntities, removeComponent } from '../ecs';
import { prefab, resetPrefabRegistry } from '../prefab';
import { createGuest } from '../runtime';
import { createDamage } from './damage';

beforeEach(() => {
  resetPrefabRegistry();
});
function setup(options: Parameters<typeof createDamage>[0] = {}) {
  const part = createDamage(options);
  let ctx!: GameContext;
  let entity = 0;
  let bare = 0;
  const hero = prefab({ health: 100 });
  const empty = prefab({});
  const guest = createGuest(
    createMockHost(),
    defineGame({
      init(c) {
        ctx = c;
        part.reset();
        entity = c.spawn(hero, { x: 0, y: 0, z: 0 });
        bare = c.spawn(empty, { x: 0, y: 0, z: 0 });
      },
    }),
  );
  guest.init(createGameConfig());
  return { part, ctx, entity, bare };
}

describe('damage', () => {
  it('clamps damage and calls damage before death exactly once, forwarding context and source', () => {
    const events: unknown[][] = [];
    const { part, ctx, entity } = setup({
      onDamage: (...args) => events.push(['damage', ...args]),
      onDeath: (...args) => events.push(['death', ...args]),
    });
    expect(part.damage(ctx, entity, 150, 7)).toBe(100);
    expect(events).toEqual([
      ['damage', ctx, entity, 100, 7],
      ['death', ctx, entity, 7],
    ]);
    expect(part.isDead(entity)).toBe(true);
    part.kill(ctx, entity);
    expect(part.damage(ctx, entity, 10)).toBe(0);
    expect(events).toHaveLength(2);
  });
  it('ignores invalid amounts, missing Health and invalid indices', () => {
    const events: number[] = [];
    const { part, ctx, entity, bare } = setup({
      onDamage: () => events.push(1),
      onHeal: () => events.push(2),
    });
    for (const amount of [0, -1, NaN, Infinity, -Infinity, 1e-30]) {
      expect(part.damage(ctx, entity, amount)).toBe(0);
      expect(part.heal(ctx, entity, amount)).toBe(0);
    }
    for (const id of [bare, -1, 0.5, getMaxEntities(), NaN]) {
      expect(part.damage(ctx, id, 10)).toBe(0);
      expect(part.heal(ctx, id, 10)).toBe(0);
      part.kill(ctx, id);
      part.revive(ctx, id);
      expect(part.isDead(id)).toBe(false);
      expect(part.fraction(ctx, id)).toBe(0);
    }
    expect(events).toEqual([]);
  });
  it('heals only living entities, reports actual hp and caps at max', () => {
    const events: number[] = [];
    const { part, ctx, entity } = setup({ onHeal: (_ctx, _entity, amount) => events.push(amount) });
    expect(part.heal(ctx, entity, 10)).toBe(0);
    part.damage(ctx, entity, 40);
    expect(part.heal(ctx, entity, 10)).toBe(10);
    expect(part.heal(ctx, entity, 100)).toBe(30);
    expect(events).toEqual([10, 30]);
    expect(part.fraction(ctx, entity)).toBe(1);
    part.kill(ctx, entity);
    expect(part.heal(ctx, entity, 100)).toBe(0);
  });
  it('rounds durations once and counts exactly whole steps', () => {
    const { part, ctx, entity } = setup({ invulnerableSeconds: 2.4 / 60 });
    part.damage(ctx, entity, 10);
    expect(part.isInvulnerable(entity)).toBe(true);
    expect(part.damage(ctx, entity, 10)).toBe(0);
    part.step(ctx);
    expect(part.damage(ctx, entity, 10)).toBe(0);
    part.step(ctx);
    expect(part.isInvulnerable(entity)).toBe(false);
    expect(part.damage(ctx, entity, 10)).toBe(10);
  });
  it('does not start protection for zero or negative automatic durations', () => {
    for (const invulnerableSeconds of [0, -1]) {
      const { part, ctx, entity } = setup({ invulnerableSeconds });
      expect(part.damage(ctx, entity, 1)).toBe(1);
      expect(part.isInvulnerable(entity)).toBe(false);
      expect(part.damage(ctx, entity, 1)).toBe(1);
    }
  });
  it('supports replacing and clearing explicit i-frames and bypasses them with kill', () => {
    const { part, ctx, entity } = setup();
    part.setInvulnerable(ctx, entity, 0.001);
    part.step(ctx);
    expect(part.isInvulnerable(entity)).toBe(false);
    part.setInvulnerable(ctx, entity, 5);
    part.setInvulnerable(ctx, entity, -1);
    expect(part.isInvulnerable(entity)).toBe(false);
    part.setInvulnerable(ctx, entity, 5);
    part.kill(ctx, entity);
    expect(part.isDead(entity)).toBe(true);
    expect(part.isInvulnerable(entity)).toBe(false);
    expect(() => {
      part.setInvulnerable(ctx, -1, 1);
    }).toThrow();
    expect(() => {
      part.setInvulnerable(ctx, entity, Infinity);
    }).toThrow();
  });
  it('revives only flagged deaths and clamps fractions, even when max is below one', () => {
    let calls = 0;
    const { part, ctx, entity } = setup({ onRevive: () => calls++ });
    part.revive(ctx, entity, 0.5);
    expect(calls).toBe(0);
    for (const [fraction, expected] of [
      [0.5, 50],
      [-1, 1],
      [2, 100],
      [Infinity, 100],
      [-Infinity, 1],
    ]) {
      part.kill(ctx, entity);
      part.revive(ctx, entity, fraction);
      expect(Health.current[entity]).toBe(expected);
      expect(part.isDead(entity)).toBe(false);
    }
    part.kill(ctx, entity);
    part.revive(ctx, entity, NaN);
    expect(part.isDead(entity)).toBe(true);
    Health.max[entity] = 0.5;
    part.revive(ctx, entity);
    expect(Health.current[entity]).toBe(0.5);
    part.kill(ctx, entity);
    Health.max[entity] = 0;
    part.revive(ctx, entity);
    expect(part.isDead(entity)).toBe(true);
  });
  it('reports zero fraction after Health is removed', () => {
    const { part, ctx, entity } = setup();
    part.step(ctx);
    expect(part.fraction(ctx, entity)).toBe(1);
    removeComponent(ctx.world, entity, Health);
    expect(part.fraction(ctx, entity)).toBe(0);
  });
  it('clamps fraction and checks the supplied world on every call', () => {
    const { part, ctx, entity } = setup();
    expect(part.fraction(ctx, entity)).toBe(1);
    Health.current[entity] = 150;
    expect(part.fraction(ctx, entity)).toBe(1);
    Health.current[entity] = -10;
    expect(part.fraction(ctx, entity)).toBe(0);
    Health.current[entity] = 25;
    expect(part.fraction(ctx, entity)).toBe(0.25);
    Health.max[entity] = 0;
    expect(part.fraction(ctx, entity)).toBe(0);
    Health.max[entity] = -1;
    expect(part.fraction(ctx, entity)).toBe(0);
    Health.max[entity] = 100;
    const other = setup();
    removeComponent(other.ctx.world, entity, Health);
    part.step(other.ctx);
    expect(part.fraction(ctx, entity)).toBe(1);
    expect(part.fraction(other.ctx, entity)).toBe(0);
    expect(part.fraction(ctx, entity)).toBe(1);
  });
  it.each(['damage', 'heal', 'kill', 'revive', 'isDead', 'step'] as const)(
    'clears stale death flags and i-frames on %s after entity reuse',
    (method) => {
      let deaths = 0;
      let revivals = 0;
      const { part, ctx, entity } = setup({
        onDeath: () => deaths++,
        onRevive: () => revivals++,
      });
      part.kill(ctx, entity);
      part.setInvulnerable(ctx, entity, 5);
      Health.current[entity] = Health.max[entity] = 50;
      switch (method) {
        case 'damage':
          expect(part.damage(ctx, entity, 10)).toBe(10);
          break;
        case 'heal':
          Health.current[entity] = 40;
          expect(part.heal(ctx, entity, 5)).toBe(5);
          break;
        case 'kill':
          part.kill(ctx, entity);
          expect(deaths).toBe(2);
          expect(part.isDead(entity)).toBe(true);
          break;
        case 'revive':
          part.revive(ctx, entity, 0.5);
          expect(Health.current[entity]).toBe(50);
          expect(revivals).toBe(0);
          break;
        case 'isDead':
          expect(part.isDead(entity)).toBe(false);
          break;
        case 'step':
          part.step(ctx);
          break;
      }
      expect(part.isInvulnerable(entity)).toBe(false);
      if (method !== 'kill') {
        expect(part.snapshot()).toEqual([]);
        expect(part.isDead(entity)).toBe(false);
      }
    },
  );
  it('forgets death flags and i-frames when an entity is despawned', () => {
    const { part, ctx, entity } = setup();
    part.kill(ctx, entity);
    part.setInvulnerable(ctx, entity, 5);
    part.forget(entity);
    expect(part.isDead(entity)).toBe(false);
    expect(part.isInvulnerable(entity)).toBe(false);
    expect(part.snapshot()).toEqual([]);
    expect(Health.current[entity]).toBe(0);
    for (const id of [-1, 0.5, getMaxEntities(), NaN]) part.forget(id);
    expect(part.snapshot()).toEqual([]);
  });
  it('does not infer deaths from external Health writes', () => {
    let deaths = 0;
    const { part, ctx, entity } = setup({ onDeath: () => deaths++ });
    Health.current[entity] = 0;
    part.step(ctx);
    expect(part.isDead(entity)).toBe(false);
    expect(deaths).toBe(0);
    expect(part.damage(ctx, entity, 10)).toBe(0);
    expect(part.heal(ctx, entity, 10)).toBe(0);
    part.kill(ctx, entity);
    expect(deaths).toBe(1);
  });
  it('snapshots only sparse flags and timers, and reset leaves Health unchanged', () => {
    const { part, ctx, entity, bare } = setup();
    part.kill(ctx, entity);
    part.setInvulnerable(ctx, bare, 2 / 60);
    const saved: unknown = JSON.parse(JSON.stringify(part.snapshot()));
    expect(saved).toEqual([
      [entity, 1, 0],
      [bare, 0, 2],
    ]);
    part.reset();
    expect(part.snapshot()).toEqual([]);
    expect(Health.current[entity]).toBe(0);
    part.restore(saved);
    expect(part.isDead(entity)).toBe(true);
    expect(part.isInvulnerable(bare)).toBe(true);
  });
  it('validates snapshots atomically and validates factory options', () => {
    const { part, ctx, entity } = setup();
    part.kill(ctx, entity);
    const saved = part.snapshot();
    for (const state of [
      null,
      {},
      [null],
      [[-1, 0, 1]],
      [[0, 2, 0]],
      [[0, 0, -1]],
      [[0, 0, 0]],
      [[0, 0, Infinity]],
      [
        [1, 1, 0],
        [1, 1, 0],
      ],
      [
        [1, 1, 0],
        [0, 1, 0],
      ],
    ]) {
      expect(() => {
        part.restore(state);
      }).toThrow();
      expect(part.snapshot()).toEqual(saved);
    }
    for (const capacity of [0, -1, 0.5, Infinity])
      expect(() => createDamage({ capacity })).toThrow();
    expect(() => createDamage({ invulnerableSeconds: NaN })).toThrow();
  });
});

function replayGame() {
  const part = createDamage({ invulnerableSeconds: 0.05 });
  const hero = prefab({ health: 100 });
  let entity = 0;
  const hud = { hp: 0, dead: false, immune: false };
  const definition = defineGame({
    init(ctx) {
      part.reset();
      entity = ctx.spawn(hero, { x: 0, y: 0, z: 0 });
    },
    systems: [
      (ctx) => {
        part.step(ctx);
        if (part.isDead(entity)) part.revive(ctx, entity, 0.5);
        if (ctx.frame % 7 === 0) part.heal(ctx, entity, 10);
        part.damage(ctx, entity, 1 + ctx.rng.float() * 30);
        hud.hp = part.fraction(ctx, entity);
        hud.dead = part.isDead(entity);
        hud.immune = part.isInvulnerable(entity);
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
it('REPLAY DETERMINISM: damage affects 300 frame hashes identically', () => {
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
