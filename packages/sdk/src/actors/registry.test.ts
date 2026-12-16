import { beforeEach, describe, expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { defineGame, type GameContext, type GameSpec } from '../defineGame';
import { Actor, Health, RigidBody, hasComponent } from '../ecs';
import { createGuest } from '../runtime';
import { resetPrefabRegistry } from '../prefab';
import {
  scene,
  box,
  sphere,
  capsule,
  mesh,
  characterBody,
  type ActorComponent,
} from './components';
import { defineActor, actorClass, resetActorRegistry } from './registry';
import { spawnActor } from './spawn';
import { actors } from './query';
import type { ActorHandle } from './types';

beforeEach(() => {
  resetActorRegistry();
  resetPrefabRegistry();
});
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

describe('actor declarations and spawning', () => {
  it('validates unique names, exactly one root, existing parents, cycles and root-only dynamic bodies', () => {
    const cls = defineActor('Crate', { components: { root: scene() } });
    expect(actorClass('Crate')).toBe(cls);
    expect(actorClass('missing')).toBeNull();
    expect(() => defineActor('Crate', { components: { root: scene() } })).toThrow();
    const invalid: Record<string, ActorComponent>[] = [
      {},
      { child: scene() },
      { root: scene({ attach: 'child' }), child: scene() },
      { root: scene(), child: scene({ attach: 'missing' }) },
      { root: scene(), a: scene({ attach: 'b' }), b: scene({ attach: 'a' }) },
      { root: scene(), child: box([1, 1, 1], { body: 'dynamic' }) },
      { root: sphere([1], { collision: 'overlap', body: 'static' }) },
    ];
    for (const components of invalid) expect(() => defineActor('Bad', { components })).toThrow();
    resetActorRegistry();
    expect(actorClass('Crate')).toBeNull();
    expect(() => defineActor('Crate', { components: { root: scene() } })).not.toThrow();
  });
  it('constructs all six component kinds through prefabs, merging props and tags', () => {
    let actor!: ActorHandle<{ hp: number; data: { count: number } }>;
    const cls = defineActor('All', {
      props: { hp: 3, data: { count: 1 } },
      tags: ['base'],
      health: 5,
      components: {
        root: scene(),
        box: box([1, 2, 3], { body: 'kinematic', reportHits: true }),
        sphere: sphere([2], { collision: 'overlap' }),
        cap: capsule([1, 2], { collision: 'none' }),
        look: mesh('crate'),
        body: characterBody(),
      },
      construct(self) {
        expect(self.props.hp).toBe(7);
        expect(self.component('look')).toBeGreaterThan(self.entity);
      },
    });
    const env = boot({
      init(ctx) {
        actor = spawnActor(ctx, cls, {
          position: { x: 1, y: 2, z: 3 },
          yaw: 90,
          props: { hp: 7 },
          tags: ['extra'],
          name: 'one',
        });
        expect(actors.all()).toEqual([actor]);
        expect(actors.ofClass(cls)).toEqual([actor]);
        expect(actors.named('one')).toBe(actor);
        expect(actors.named('missing')).toBeNull();
        expect(actors.withTag('extra')).toEqual([actor]);
        actor.addTag('new');
        actor.addTag('new');
        expect(actors.withTag('new')).toEqual([actor]);
        actor.removeTag('new');
        expect(actors.withTag('new')).toEqual([]);
        expect(actors.of(actor.component('look'))).toBe(actor);
        expect(actors.of(63)).toBeNull();
        expect(() => actor.component('bad')).toThrow();
        expect(hasComponent(ctx.world, actor.entity, Actor)).toBe(true);
        expect(Health.current[actor.entity]).toBe(5);
        expect(RigidBody.handle[actor.component('cap')]).toBe(0);
      },
    });
    const out = env.step();
    expect(out.commands.filter((c) => c.tag === 'spawn')).toHaveLength(6);
    const bodies = out.commands.flatMap((c) => (c.tag === 'add-body' ? [c.val] : []));
    expect(bodies).toHaveLength(4);
    // The `collision: 'none'` capsule is drawn but has no body: id 0.
    const drawn = bodies.filter((b) => b.body === 0);
    expect(drawn).toHaveLength(1);
    expect(drawn[0].entity).toBe(actor.component('cap'));
    expect(drawn[0].shape.kind).toBe('capsule');
    expect(actor.rotation.y).toBeCloseTo(Math.SQRT1_2);
    expect(actor.position).toEqual({ x: 1, y: 2, z: 3 });
    expect(cls.spec.props!.data.count).toBe(1);
    actor.props.data.count = 2;
    expect(cls.spec.props!.data.count).toBe(1);
    expect(env.host.log_).toEqual([]);
  });
});
