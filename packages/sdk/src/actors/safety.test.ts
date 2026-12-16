import { beforeEach, expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { defineGame, type GameSpec } from '../defineGame';
import { Transform, getAllEntities, entityExists } from '../ecs';
import { createGuest } from '../runtime';
import { prefab, resetPrefabRegistry } from '../prefab';
import { scene } from './components';
import { defineActor, resetActorRegistry } from './registry';
import { spawnActor, trySpawnActor } from './spawn';
import { destroyActor } from './lifecycle';
import { attach, detach } from './attachment';
import { actors } from './query';
import type { ActorHandle } from './types';

const origin = { x: 0, y: 0, z: 0 };
beforeEach(() => {
  resetActorRegistry();
  resetPrefabRegistry();
});
function boot(spec: GameSpec) {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({ ...spec, world: { maxEntities: 256, ...spec.world } }),
  );
  guest.init(createGameConfig());
  return { host, guest, step: () => guest.tick(createFrameInput()) };
}
it('setPosition after destroy does not write the entity and logs GAMEABLE_STALE_ACTOR once', () => {
  const cls = defineActor('Marker', { components: { root: scene() } });
  const env = boot({
    init(ctx) {
      const a = spawnActor(ctx, cls, { position: { x: 1, y: 2, z: 3 }, name: 'old' });
      a.setPosition(ctx, { x: 4, y: 5, z: 6 });
      destroyActor(ctx, a);
      Transform.x[a.entity] = 99;
      a.setPosition(ctx, origin);
      a.setPosition(ctx, origin);
      a.setRotation(ctx, { x: 1, y: 0, z: 0, w: 0 });
      expect(Transform.x[a.entity]).toBe(99);
      expect(a.position).toEqual({ x: 4, y: 5, z: 6 });
      expect(a.rotation).toEqual({ x: 0, y: 0, z: 0, w: 1 });
    },
  });
  expect(env.host.log_).toEqual([
    {
      level: 'warn',
      msg: 'GAMEABLE_STALE_ACTOR: Marker "old" was used after it was destroyed (setPosition)',
    },
  ]);
});
it('a destroyed actor is not returned by queries while its destruction is pending', () => {
  const cls = defineActor('Marker', {
    tags: ['test'],
    components: { root: scene() },
    tick(self, ctx) {
      destroyActor(ctx, self);
      expect(self.alive).toBe(true);
      expect(actors.all()).toEqual([]);
      expect(actors.ofClass(cls)).toEqual([]);
      expect(actors.withTag('test')).toEqual([]);
      expect(actors.named('old')).toBeNull();
      expect(actors.of(self.entity)).toBeNull();
      self.setPosition(ctx, { x: 42, y: 0, z: 0 });
      expect(Transform.x[self.entity]).toBe(0);
    },
  });
  const env = boot({
    init(ctx) {
      spawnActor(ctx, cls, { position: origin, name: 'old' });
    },
  });
  env.step();
  expect(env.host.log_).toHaveLength(1);
  expect(env.host.log_[0].level).toBe('warn');
  expect(env.host.log_[0].msg).toContain('GAMEABLE_STALE_ACTOR:');
});
it('the 65th spawn in one step is skipped by trySpawnActor and logged once', () => {
  const cls = defineActor('Marker', { components: { root: scene(), child: scene() } });
  const env = boot({
    init(ctx) {
      for (let i = 0; i < 64; i++)
        expect(trySpawnActor(ctx, cls, { position: origin })).not.toBeNull();
      expect(trySpawnActor(ctx, cls, { position: origin })).toBeNull();
      expect(trySpawnActor(ctx, cls, { position: origin })).toBeNull();
      expect(ctx.spawn(prefab({}), origin)).toBe(0);
      expect(actors.all()).toHaveLength(64);
    },
    systems: [
      (ctx) => {
        expect(trySpawnActor(ctx, cls, { position: origin })).not.toBeNull();
      },
    ],
  });
  expect(env.host.log_).toHaveLength(1);
  expect(env.host.log_[0]).toMatchObject({
    level: 'warn',
    msg: 'GAMEABLE_SPAWN_LIMIT: 64 spawns this step / 64 live actors; extra spawns were skipped',
  });
  env.step();
  expect(env.host.log_).toHaveLength(1);
});
it('spawnActor at the limit returns an inert handle that never throws', () => {
  const cls = defineActor('Marker', { components: { root: scene() } });
  boot({
    limits: { actors: 0 },
    init(ctx) {
      const a = spawnActor(ctx, cls, { position: origin });
      expect(a.alive).toBe(false);
      expect(() => {
        a.setPosition(ctx, origin);
        a.setRotation(ctx, { x: 0, y: 0, z: 0, w: 1 });
        a.addTag('x');
        a.removeTag('x');
        expect(a.component('root')).toBe(0);
        attach(ctx, a, a);
        detach(ctx, a);
        destroyActor(ctx, a);
        expect(a.position).toEqual(origin);
      }).not.toThrow();
    },
  });
});
it('limits from defineGame override the defaults and standalone prefabs share them', () => {
  const cls = defineActor('Marker', { components: { root: scene() } });
  let first!: ActorHandle;
  const env = boot({
    limits: { spawnsPerStep: 2, actors: 2 },
    init(ctx) {
      first = spawnActor(ctx, cls, { position: origin });
      expect(ctx.spawn(prefab({}), origin)).toBeGreaterThan(0);
      expect(trySpawnActor(ctx, cls, { position: origin })).toBeNull();
    },
    systems: [
      (ctx) => {
        expect(trySpawnActor(ctx, cls, { position: origin })).toBeNull();
        destroyActor(ctx, first);
        expect(trySpawnActor(ctx, cls, { position: origin })).not.toBeNull();
      },
    ],
  });
  env.step();
  expect(env.host.log_).toHaveLength(2);
  for (const line of env.host.log_) {
    expect(line.level).toBe('warn');
    expect(line.msg).toContain('GAMEABLE_SPAWN_LIMIT:');
  }
});
it('a multi-component actor whose second component throws leaves no entities', () => {
  let captured!: ActorHandle;
  const cls = defineActor('Broken', {
    components: {
      root: {
        ...scene(),
        create(self) {
          captured = self;
        },
      },
      child: {
        ...scene(),
        create() {
          throw new Error('second component failed');
        },
      },
    },
  });
  const env = boot({
    limits: { actors: 1 },
    init(ctx) {
      expect(trySpawnActor(ctx, cls, { position: origin })).toBeNull();
      expect(captured.alive).toBe(false);
      expect(getAllEntities(ctx.world)).toEqual([]);
      expect(actors.all()).toEqual([]);
      expect(actors.ofClass(cls)).toEqual([]);
      expect(entityExists(ctx.world, captured.entity)).toBe(false);
      expect(
        spawnActor(ctx, defineActor('Good', { components: { root: scene() } }), {
          position: origin,
        }).alive,
      ).toBe(true);
    },
  });
  expect(env.host.log_).toHaveLength(1);
  expect(env.host.log_[0].level).toBe('warn');
  expect(env.host.log_[0].msg).toContain('GAMEABLE_SPAWN_FAILED: Broken: second component failed');
});
it('allocation failure rolls back reserved component entities', () => {
  const cls = defineActor('TooLarge', { components: { root: scene(), child: scene() } });
  const env = boot({
    world: { maxEntities: 2 },
    init(ctx) {
      expect(trySpawnActor(ctx, cls, { position: origin })).toBeNull();
      expect(getAllEntities(ctx.world)).toEqual([]);
    },
  });
  expect(env.host.log_[0].level).toBe('warn');
  expect(env.host.log_[0].msg).toContain('GAMEABLE_SPAWN_FAILED: TooLarge:');
});

it('raw despawns cannot leave a handle writing to a reused entity', () => {
  const cls = defineActor('Marker', { components: { root: scene() } });
  boot({
    init(ctx) {
      const a = spawnActor(ctx, cls, { position: { x: 3, y: 0, z: 0 } });
      ctx.despawn(a.entity);
      const replacement = ctx.spawn(prefab({}), { x: 9, y: 0, z: 0 });
      a.setPosition(ctx, origin);
      expect(Transform.x[replacement]).toBe(9);
      expect(a.position.x).toBe(3);
    },
  });
});
it('a failing spawn rolls back its entities and rethrows', () => {
  const failure = new Error('second component failed');
  const cls = defineActor('Broken', {
    components: {
      root: scene(),
      child: {
        ...scene(),
        create() {
          throw failure;
        },
      },
    },
  });
  const env = boot({
    init(ctx) {
      expect(() => spawnActor(ctx, cls, { position: origin })).toThrow('second component failed');
      expect(getAllEntities(ctx.world)).toEqual([]);
      expect(actors.all()).toEqual([]);
      expect(actors.ofClass(cls)).toEqual([]);
      let caught: unknown;
      try {
        spawnActor(ctx, cls, { position: origin });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBe(failure);
      expect(getAllEntities(ctx.world)).toEqual([]);
    },
  });
  expect(env.host.log_).toEqual([]);
});

it('restoring a snapshot restores the live spawn allowance', () => {
  const cls = defineActor('Marker', { components: { root: scene() } });
  const env = boot({
    limits: { actors: 2 },
    init(ctx) {
      spawnActor(ctx, cls, { position: origin });
    },
    systems: [
      (ctx) => {
        expect(trySpawnActor(ctx, cls, { position: origin })).not.toBeNull();
        expect(trySpawnActor(ctx, cls, { position: origin })).toBeNull();
      },
    ],
  });
  const saved = env.guest.snapshot();
  env.step();
  env.guest.restore(saved);
  env.step();
  expect(env.host.log_).toHaveLength(2);
  for (const line of env.host.log_) {
    expect(line.level).toBe('warn');
    expect(line.msg).toContain('GAMEABLE_SPAWN_LIMIT:');
  }
});

it('a handle from another runtime cannot write the current guest ECS', () => {
  let old!: ActorHandle;
  const cls = defineActor('Marker', { components: { root: scene() } });
  const first = boot({
    init(ctx) {
      old = spawnActor(ctx, cls, { position: origin });
    },
  });
  boot({
    init(ctx) {
      const current = spawnActor(ctx, cls, { position: { x: 9, y: 0, z: 0 } });
      old.setPosition(ctx, origin);
      expect(current.position.x).toBe(9);
      expect(old.position.x).toBe(0);
    },
  });
  expect(first.host.log_).toHaveLength(1);
});
