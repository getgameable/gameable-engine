import { RigidBody } from '../../../../ecs';
import { expect, it, vi } from 'vitest';
import { projectileMovement, type ProjectileOptions } from './projectileMovement';
import { scene } from '../../../components';
import { defineActor } from '../../../registry';
import { spawnActor } from '../../../spawn';
import { boot, origin } from '../testUtils';
import type { ActorHandle } from '../../../types';

it('integrates gravity and casts the full displacement, ignoring itself', () => {
  let actor!: ActorHandle;
  let ignored = 0;
  let distance = 0;
  const cls = defineActor('GravityProjectile', {
    components: { root: scene(), movement: projectileMovement({ speed: 60, gravityScale: 1 }) },
  });
  const env = boot(
    {
      init(ctx) {
        actor = spawnActor(ctx, cls, { position: origin });
      },
    },
    {
      host: {
        raycast(_o, _d, length, filter) {
          ignored = filter.excludeEntity ?? 0;
          distance = length;
          return null;
        },
      },
    },
  );
  env.run(1);
  expect(actor.position.y).toBeCloseTo(-9.81 / 3600);
  expect(actor.position.z).toBeCloseTo(1);
  expect(ignored).toBe(actor.entity);
  expect(distance).toBeGreaterThan(1);
});
it('supports homing and zero restitution, then stops after its bounce budget', () => {
  let actor!: ActorHandle;
  let hits = 0;
  const target = defineActor('HomingTarget', { components: { root: scene() } });
  const env = boot(
    {
      init(ctx) {
        const t = spawnActor(ctx, target, { position: { x: 10, y: 0, z: 0 } });
        const cls = defineActor('HomingProjectile', {
          components: {
            root: scene(),
            movement: projectileMovement({
              speed: 60,
              gravityScale: 0,
              bounces: 1,
              bounciness: 0,
              homingTarget: t.entity,
              onHit() {
                hits++;
              },
            }),
          },
        });
        actor = spawnActor(ctx, cls, { position: origin });
      },
    },
    {
      host: {
        raycast: (p, d) => ({
          body: 0,
          entity: 0,
          distance: 0.1,
          point: { x: p.x + d.x * 0.1, y: p.y, z: p.z },
          normal: { x: -1, y: 0, z: 0 },
        }),
      },
    },
  );
  env.run(3);
  expect(actor.position.x).toBeGreaterThan(0);
  expect(hits).toBe(2);
});

it('excludes the owner at the muzzle on every bounce while preserving world hits', () => {
  let owner!: ActorHandle;
  let actor!: ActorHandle;
  const hits = vi.fn<NonNullable<ProjectileOptions['onHit']>>();
  const exclusions: number[] = [];
  const cls = defineActor('OwnerFilteredShot', {
    components: {
      root: scene(),
      movement: projectileMovement({ speed: 60, gravityScale: 0, bounces: 2 }, hits),
    },
  });
  const shooter = defineActor('MuzzleOwner', { components: { root: scene() } });
  const env = boot(
    {
      init(ctx) {
        owner = spawnActor(ctx, shooter, { position: origin });
        actor = spawnActor(ctx, cls, { position: origin, owner });
        RigidBody.handle[actor.entity] = 123;
      },
    },
    {
      host: {
        raycast(_o, _d, _distance, filter) {
          exclusions.push(filter.excludeEntity ?? 0);
          expect(filter.excludeBody).toBe(123);
          // Shooter is the closest collider at the muzzle; the filtered query reaches terrain.
          return {
            body: 0,
            entity: filter.excludeEntity === owner.entity ? 0 : owner.entity,
            point: origin,
            normal: { x: 0, y: 0, z: -1 },
            distance: 0,
          };
        },
      },
    },
  );
  env.run(5);
  expect(exclusions).toEqual([owner.entity, owner.entity, owner.entity]);
  expect(hits.mock.calls.map((call) => [call[1].entity, call[3]])).toEqual([
    [0, false],
    [0, false],
    [0, true],
  ]);
});
