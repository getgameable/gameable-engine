import { expect, it } from 'vitest';
import { Pickup, PickupActor, actorClass } from '../../../index';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import {
  Health,
  Transform,
  Pickup as PickupMarker,
  BUILTIN_COMPONENTS,
  BUILTIN_COMPONENT_NAMES,
} from '../../../ecs';
import { createInventory } from '../../../gameplay/inventory';
import { score } from './services';
import { boot, origin } from './testUtils';

it('exports the Pickup marker and registers PickupActor under the level class name Pickup', () => {
  expect(Pickup).toBe(PickupMarker);
  expect(BUILTIN_COMPONENTS[BUILTIN_COMPONENT_NAMES.indexOf('Pickup')]).toBe(Pickup);
  expect(PickupActor.name).toBe('Pickup');
  expect(actorClass('Pickup')).toBe(PickupActor);
});

it('heals only wounded players and rechecks a player standing in its radius', () => {
  let hp = 0;
  const env = boot({
    init(ctx) {
      spawnActor(ctx, PickupActor, { position: origin, props: { give: { heal: 25 }, bob: 0 } });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) Health.current[ctx.player] = 40;
        hp = Health.current[ctx.player];
      },
    ],
  });
  env.run(3);
  expect(hp).toBe(65);
});
it('scores and respawns while the player stays inside; zero respawn stays hidden', () => {
  let total = 0;
  const env = boot({
    init(ctx) {
      spawnActor(ctx, PickupActor, {
        position: origin,
        props: { give: { score: 2 }, respawnSeconds: 2 / 60, bob: 0 },
      });
      spawnActor(ctx, PickupActor, { position: origin, props: { give: { score: 10 }, bob: 0 } });
    },
    systems: [
      () => {
        total = score.get(0);
      },
    ],
  });
  env.run(5);
  expect(total).toBe(16);
});
it('uses inventory owner seat zero and keeps a pickup available when the bag is full', () => {
  const bag = createInventory({ owners: 1, slots: 1, items: [{ id: 'key', stack: 2 }] });
  const env = boot(
    {
      init(ctx) {
        bag.add(0, 'key', 2);
        spawnActor(ctx, PickupActor, {
          position: origin,
          props: { give: { item: 'key', count: 1 }, bob: 0 },
        });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) bag.remove(0, 'key');
        },
      ],
    },
    { inventory: bag },
  );
  env.run(3);
  expect(bag.count(0, 'key')).toBe(2);
});
it('calls custom hook once and preserves spawn-relative bob height', () => {
  let calls = 0;
  const Custom = defineActor('CustomReward', {
    ...PickupActor.spec,
    onPickedUp() {
      calls++;
    },
  });
  const env = boot({
    init(ctx) {
      spawnActor(ctx, Custom, { position: origin, props: { give: 'custom', bob: 0 } });
    },
  });
  env.run(4);
  expect(calls).toBe(1);
  expect(Transform.y[env.ctx.player]).toBe(0);
});
it('does not award on clients', () => {
  let total = 0;
  const env = boot(
    {
      init(ctx) {
        spawnActor(ctx, PickupActor, { position: origin, props: { give: { score: 2 } } });
      },
      systems: [
        () => {
          total = score.get(0);
        },
      ],
    },
    { client: true },
  );
  env.run(2);
  expect(total).toBe(0);
});
it('hides the mesh in ECS as well as the host command while waiting to respawn', () => {
  let pickup!: import('../../types').ActorHandle;
  const env = boot(
    {
      init(ctx) {
        pickup = spawnActor(ctx, PickupActor, {
          position: origin,
          props: { give: { score: 1 }, asset: 'coin' },
        });
      },
    },
    { host: { assets: ['coin'] } },
  );
  env.run(1);
  expect(Renderable.asset[pickup.entity]).toBe(0);
  expect(pickup.alive).toBe(true);
});
import { Renderable } from '../../../ecs';

it('allows inventory configuration after actors initialize the default services', () => {
  const bag = createInventory({ owners: 1, slots: 1, items: [{ id: 'key' }] });
  const env = boot({
    init(ctx) {
      spawnActor(ctx, PickupActor, {
        position: origin,
        props: { give: { item: 'key', count: 1 }, bob: 0 },
      });
      configureGameplayActors(ctx, { inventory: bag });
    },
  });
  env.run(2);
  expect(bag.count(0, 'key')).toBe(1);
  expect(() => env.guest.snapshot()).not.toThrow();
});
import { configureGameplayActors } from './services';
