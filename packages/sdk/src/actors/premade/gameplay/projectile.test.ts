import { createFrameInput } from '@gameable/test-harness';
import { expect, it, vi } from 'vitest';
import { Projectile, defineProjectile } from './projectile';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { scene, box } from '../../components';
import { Health, RigidBody } from '../../../ecs';
import { boot, origin } from './testUtils';
import type { RayHit } from '../../../types';
import type { GameContext } from '../../../defineGame';
import type { ActorHandle } from '../../types';

it('sweeps hits, attributes damage to owner, and destroys on terminal impact', () => {
  let projectile!: ActorHandle,
    target!: ActorHandle,
    owner!: ActorHandle,
    instigator: ActorHandle | undefined;
  const victim = defineActor('ShotVictim', {
    components: { root: scene() },
    health: 100,
    onDamage(_self, _amount, info) {
      instigator = info.instigator;
    },
  });
  const env = boot(
    {
      init(ctx) {
        target = spawnActor(ctx, victim, { position: { x: 0, y: 0, z: 1 } });
        owner = spawnActor(ctx, victim, { position: { x: 5, y: 0, z: 0 } });
        projectile = spawnActor(ctx, Projectile, {
          position: origin,
          owner,
          props: { damage: 30 },
        });
      },
    },
    {
      host: {
        raycast: () => ({
          body: 0,
          entity: target.entity,
          point: { x: 0, y: 0, z: 0.1 },
          normal: { x: 0, y: 0, z: -1 },
          distance: 0.1,
        }),
      },
    },
  );
  env.run(2);
  expect(Health.current[target.entity]).toBe(70);
  expect(instigator).toBe(owner);
  expect(projectile.alive).toBe(false);
});
it('bounces once, then stops, and zero lifespan never times out', () => {
  let projectile!: ActorHandle;
  const env = boot(
    {
      init(ctx) {
        projectile = spawnActor(ctx, Projectile, {
          position: origin,
          props: { bounces: 1, lifeSpan: 0 },
        });
      },
    },
    {
      host: {
        raycast: () => ({
          body: 0,
          entity: 0,
          point: origin,
          normal: { x: 0, y: 0, z: -1 },
          distance: 0,
        }),
      },
    },
  );
  env.run(1);
  expect(projectile.alive).toBe(true);
  env.run(1);
  expect(projectile.alive).toBe(false);
});
it('expires by whole fixed steps and launches along rotated +Z', () => {
  let projectile!: ActorHandle;
  const env = boot({
    init(ctx) {
      projectile = spawnActor(ctx, Projectile, {
        position: origin,
        yaw: 90,
        props: { speed: 60, lifeSpan: 2 / 60 },
      });
    },
  });
  env.run(1);
  expect(projectile.position.x).toBeCloseTo(1);
  expect(projectile.alive).toBe(true);
  env.run(1);
  expect(projectile.alive).toBe(false);
});

it('requires an effect hook at definition and for spawn overrides', () => {
  expect(() => defineProjectile('MissingEffect', { props: { hitResponse: 'effect' } })).toThrow(
    'requires onProjectileHit',
  );
  const cls = defineProjectile('MissingInstanceEffect');
  expect(() =>
    boot({
      init(ctx) {
        spawnActor(ctx, cls, { position: origin, props: { hitResponse: 'effect' } });
      },
    }),
  ).toThrow('requires onProjectileHit');
});

it('applies an effect impulse to a dynamic target without Health', () => {
  let target!: ActorHandle;
  let projectile!: ActorHandle;
  const hook = vi.fn();
  const damaged = vi.fn();
  const body = defineActor('EffectBody', {
    components: { root: box([1, 1, 1], { body: 'dynamic' }) },
    onDamage: damaged,
  });
  const shot = defineProjectile('ImpulseShot', {
    props: { hitResponse: 'effect', damage: 100 },
    onProjectileHit(self, hit, ctx, stopped) {
      hook(self.alive, stopped);
      ctx.physics.applyImpulse(hit.entity, 0, 10, 0, hit.point.x, hit.point.y, hit.point.z);
    },
  });
  const env = boot(
    {
      init(ctx) {
        target = spawnActor(ctx, body, { position: origin });
        RigidBody.handle[target.entity] = 42;
        projectile = spawnActor(ctx, shot, { position: origin });
      },
    },
    {
      host: {
        raycast: () => ({
          body: 42,
          entity: target.entity,
          point: { x: 1, y: 2, z: 3 },
          normal: { x: 0, y: 0, z: -1 },
          distance: 0.1,
        }),
      },
    },
  );
  const result = env.guest.tick(createFrameInput());
  expect(result.commands.filter((c) => c.tag === 'apply-impulse')).toMatchObject([
    { val: { body: 42, impulse: { x: 0, y: 10, z: 0 }, atPoint: { x: 1, y: 2, z: 3 } } },
  ]);
  expect(hook).toHaveBeenCalledExactlyOnceWith(true, true);
  expect(projectile.alive).toBe(false);
  expect(target.alive).toBe(true);
  expect(damaged).not.toHaveBeenCalled();
});

it('runs both after damage exactly once and leaves default damage hooks unused', () => {
  let target!: ActorHandle;
  const hook = vi.fn();
  const victim = defineActor('BothVictim', { components: { root: scene() }, health: 100 });
  const both = defineProjectile('BothShot', {
    props: { damage: 30, hitResponse: 'both' },
    onProjectileHit() {
      hook(Health.current[target.entity]);
    },
  });
  const damageOnlyHook = vi.fn();
  const damageOnly = defineProjectile('DamageShot', { onProjectileHit: damageOnlyHook });
  const env = boot(
    {
      init(ctx) {
        target = spawnActor(ctx, victim, { position: origin });
        spawnActor(ctx, both, { position: origin });
        spawnActor(ctx, damageOnly, { position: origin });
      },
    },
    {
      host: {
        raycast: () => ({
          body: 0,
          entity: target.entity,
          point: origin,
          normal: { x: 0, y: 0, z: -1 },
          distance: 0,
        }),
      },
    },
  );
  env.run(3);
  expect(hook).toHaveBeenCalledExactlyOnceWith(70);
  expect(Health.current[target.entity]).toBe(60);
  expect(damageOnlyHook).not.toHaveBeenCalled();
});

it('reports terrain entity zero, multiple bounces and terminal status before destruction', () => {
  let projectile!: ActorHandle;
  const hook = vi.fn();
  const shot = defineProjectile('TerrainEffect', {
    props: { hitResponse: 'effect', bounces: 2, lifeSpan: 0 },
    onProjectileHit(self, hit, _ctx, stopped) {
      hook(hit.entity, stopped, self.alive);
    },
  });
  const env = boot(
    {
      init(ctx) {
        projectile = spawnActor(ctx, shot, { position: origin });
      },
    },
    {
      host: {
        raycast: () => ({
          body: 0,
          entity: 0,
          point: origin,
          normal: { x: 0, y: 0, z: -1 },
          distance: 0,
        }),
      },
    },
  );
  env.run(5);
  expect(hook.mock.calls).toEqual([
    [0, false, true],
    [0, false, true],
    [0, true, true],
  ]);
  expect(projectile.alive).toBe(false);
});

it.each([0, 1])('allows the hook to destroy self and target once with %i bounces', (bounces) => {
  let target!: ActorHandle;
  let projectile!: ActorHandle;
  const ended = vi.fn();
  const victim = defineActor(`HookVictim${String(bounces)}`, {
    components: { root: scene() },
    endPlay: ended,
  });
  const hook = vi.fn((self: ActorHandle, _hit: RayHit, ctx: GameContext) => {
    destroyActor(ctx, self);
    destroyActor(ctx, target);
  });
  const shot = defineProjectile(`DestroyingShot${String(bounces)}`, {
    props: { hitResponse: 'effect', bounces },
    onProjectileHit: hook,
    endPlay: ended,
  });
  const env = boot(
    {
      init(ctx) {
        target = spawnActor(ctx, victim, { position: origin });
        projectile = spawnActor(ctx, shot, { position: origin });
      },
    },
    {
      host: {
        raycast: () => ({
          body: 0,
          entity: target.entity,
          point: origin,
          normal: { x: 0, y: 0, z: -1 },
          distance: 0,
        }),
      },
    },
  );
  env.run(4);
  expect(hook).toHaveBeenCalledTimes(1);
  expect(ended).toHaveBeenCalledTimes(2);
  expect(projectile.alive).toBe(false);
  expect(target.alive).toBe(false);
});
