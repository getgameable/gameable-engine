import { beforeEach, describe, expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { defineGame, type GameContext, type GameSpec } from '../defineGame';
import { Health, entityExists } from '../ecs';
import { createGuest } from '../runtime';
import { prefab, resetPrefabRegistry } from '../prefab';
import { scene, box, sphere } from './components';
import { defineActor, resetActorRegistry } from './registry';
import { spawnActor } from './spawn';
import { destroyActor, applyDamage } from './lifecycle';
import { actors } from './query';
import { loadLevel } from './level';
import type { ActorHandle } from './types';

beforeEach(() => {
  resetActorRegistry();
  resetPrefabRegistry();
});
const origin = { x: 0, y: 0, z: 0 };
function boot(spec: GameSpec = {}, role: 'solo' | 'client' | 'authority' = 'solo') {
  let ctx!: GameContext;
  const host = createMockHost({ assets: ['crate'] });
  const guest = createGuest(
    host,
    defineGame({
      ...spec,
      world: { maxEntities: 64, ...spec.world },
      init(c) {
        ctx = c;
        spec.init?.(c);
      },
    }),
  );
  guest.init(
    createGameConfig({
      options:
        role === 'solo'
          ? undefined
          : JSON.stringify({ net: { role, localPlayer: 0, maxPlayers: 2 } }),
    }),
  );
  return {
    guest,
    host,
    get ctx() {
      return ctx;
    },
    step(frame = 0) {
      return guest.tick(createFrameInput({ frame }));
    },
  };
}

describe('actor lifecycle', () => {
  it('sends actor, component and level entry names through spawn commands', () => {
    const cls = defineActor('Visited', {
      components: { root: box([1, 1, 1]), marker: scene() },
    });
    const env = boot({
      init(ctx) {
        spawnActor(ctx, cls, { position: origin });
        spawnActor(ctx, cls, { position: origin, name: 'guide' });
        loadLevel(ctx, {
          format: 1,
          actors: [
            { class: 'Visited', name: 'bed', position: [0, 0, 0] },
            { class: 'Visited', position: [0, 0, 0] },
          ],
        });
        ctx.spawn(prefab({ name: 'kept' }), origin);
        ctx.spawn(prefab({}), origin);
      },
    });
    const commands = env.step().commands.filter((c) => c.tag === 'spawn');
    expect(commands.map((c) => c.val.name)).toEqual([
      'visited',
      'visited.marker',
      'guide',
      'guide.marker',
      'bed',
      'bed.marker',
      'Visited1',
      'Visited1.marker',
      'kept',
      undefined,
    ]);
  });
  it('orders construct, next-step begin, tick and exactly one end; destroys all component bodies', () => {
    const events: string[] = [];
    let actor!: ActorHandle;
    const entities: number[] = [];
    const cls = defineActor('Life', {
      components: {
        root: box([1, 1, 1], { body: 'dynamic' }),
        sensor: sphere([2], { collision: 'overlap' }),
      },
      construct() {
        events.push('construct');
      },
      beginPlay() {
        events.push('begin');
      },
      tick(self, ctx) {
        events.push('tick');
        destroyActor(ctx, self);
        expect(self.alive).toBe(true);
      },
      endPlay(self, ctx, reason) {
        events.push(reason);
        destroyActor(ctx, self);
      },
    });
    const env = boot({
      init(ctx) {
        actor = spawnActor(ctx, cls, { position: origin });
        entities.push(actor.entity, actor.component('sensor'));
      },
      systems: [
        () => {
          expect(actors.all()).toEqual([]);
          expect(actors.of(actor.entity)).toBeNull();
        },
      ],
    });
    expect(events).toEqual(['construct']);
    const out = env.step();
    expect(events).toEqual(['construct', 'begin', 'tick', 'destroyed']);
    expect(actor.alive).toBe(false);
    expect(entities.every((e) => !entityExists(env.ctx.world, e))).toBe(true);
    expect(out.commands.filter((c) => c.tag === 'despawn')).toHaveLength(2);
    expect(out.commands.filter((c) => c.tag === 'remove-body')).toHaveLength(2);
    env.step(1);
    expect(events).toHaveLength(4);
    expect(env.host.log_).toEqual([]);
  });
  it('destroys immediately outside a step, including inside construct', () => {
    let actor!: ActorHandle;
    let ends = 0;
    const cls = defineActor('Immediate', {
      components: { root: scene() },
      construct(self, ctx) {
        destroyActor(ctx, self);
      },
      endPlay() {
        ends++;
      },
    });
    boot({
      init(ctx) {
        actor = spawnActor(ctx, cls, { position: origin });
        expect(actors.all()).toEqual([]);
        destroyActor(ctx, actor);
      },
    });
    expect(actor.alive).toBe(false);
    expect(ends).toBe(1);
  });
  it('defers actors spawned in begin/tick until the next step and preserves spawn order', () => {
    const events: string[] = [];
    const child = defineActor('Child', {
      components: { root: scene() },
      construct() {
        events.push('child construct');
      },
      beginPlay() {
        events.push('child begin');
      },
      tick() {
        events.push('child tick');
      },
    });
    const parent = defineActor('Parent', {
      components: { root: scene() },
      beginPlay(_self, ctx) {
        events.push('parent begin');
        spawnActor(ctx, child, { position: origin });
      },
      tick() {
        events.push('parent tick');
      },
    });
    const env = boot({
      init(ctx) {
        spawnActor(ctx, parent, { position: origin });
      },
    });
    env.step();
    expect(events).toEqual(['parent begin', 'child construct', 'parent tick']);
    env.step(1);
    expect(events.slice(3)).toEqual(['child begin', 'parent tick', 'child tick']);
    expect(env.host.log_).toEqual([]);
  });
  it('uses whole fixed steps for lifeSpan and never destroys automatically at zero health', () => {
    const events: string[] = [];
    let actor!: ActorHandle;
    const cls = defineActor('Timed', {
      components: { root: scene() },
      health: 2,
      lifeSpan: 2 / 60,
      onDamage(self, amount) {
        expect(Health.current[self.entity]).toBe(2);
        events.push(`damage ${String(amount)}`);
      },
      endPlay(_self, _ctx, reason) {
        events.push(reason);
      },
    });
    const env = boot({
      init(ctx) {
        actor = spawnActor(ctx, cls, { position: origin });
        applyDamage(ctx, actor, 5);
        expect(actor.alive).toBe(true);
        expect(Health.current[actor.entity]).toBe(0);
      },
    });
    env.step();
    expect(actor.alive).toBe(true);
    env.step(1);
    expect(actor.alive).toBe(false);
    expect(events).toEqual(['damage 5', 'lifeSpan']);
    expect(env.host.log_).toEqual([]);
  });
  it('runs only clientTick on clients, with no damage, overlaps or lifespan hooks', () => {
    const events: string[] = [];
    let actor!: ActorHandle;
    const hook = () => {
      events.push('authority');
    };
    const cls = defineActor('Sides', {
      components: { root: sphere([1], { collision: 'overlap' }) },
      health: 2,
      lifeSpan: 1 / 60,
      construct: hook,
      beginPlay: hook,
      tick: hook,
      endPlay: hook,
      onDamage: hook,
      onBeginOverlap: hook,
      clientTick() {
        events.push('client');
      },
    });
    const env = boot(
      {
        init(ctx) {
          actor = spawnActor(ctx, cls, { position: origin });
          applyDamage(ctx, actor, 1);
        },
      },
      'client',
    );
    env.step();
    env.step(1);
    expect(actor.alive).toBe(true);
    expect(Health.current[actor.entity]).toBe(2);
    expect(events).toEqual(['client', 'client']);
    expect(env.host.log_).toEqual([]);
  });
});

it('honors camera writes from actor hooks before running the built-in player camera', () => {
  const cls = defineActor('Camera', {
    components: { root: scene() },
    tick(self, ctx) {
      ctx.camera.firstPerson(self.entity, { eyeHeight: 4 });
    },
  });
  const env = boot({
    player: { prefab: prefab({}), camera: 'firstPerson' },
    init(ctx) {
      spawnActor(ctx, cls, { position: { x: 0, y: 2, z: 0 } });
    },
  });
  expect(env.step().camera.position.y).toBe(6);
  expect(env.host.log_).toEqual([]);
});
