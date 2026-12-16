import { expect, it } from 'vitest';
import { prefab } from '../../../prefab';
import { Transform as T, Velocity, addComponent } from '../../../ecs';
import { spawnActor } from '../../spawn';
import { PhysicsVolume, physicsVolumeAt } from './PhysicsVolume';
import { runWorld } from './testHelpers';
it('uses highest priority for gravity and terminal speed, tests unwatched entities', () => {
  let e = 0;
  const run = runWorld({
    world: { gravity: -60 },
    init(ctx) {
      spawnActor(ctx, PhysicsVolume, {
        position: { x: 0, y: 0, z: 0 },
        props: { gravityScale: 5, priority: 0 },
      });
      spawnActor(ctx, PhysicsVolume, {
        position: { x: 0, y: 0, z: 0 },
        props: { gravityScale: 2, terminalVelocity: 3, priority: 1 },
      });
      e = ctx.spawn(prefab({}), { x: 0, y: 0, z: 0 });
      addComponent(ctx.world, e, Velocity);
    },
    systems: [
      (ctx) => {
        expect(physicsVolumeAt(ctx, e)?.props.priority).toBe(1);
        expect(Velocity.y[e]).toBe(ctx.frame === 0 ? -2 : -3);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});
it('outside volumes preserves world gravity and priority ties use spawn order', () => {
  const run = runWorld({
    init(ctx) {
      const first = spawnActor(ctx, PhysicsVolume, { position: { x: 0, y: 0, z: 0 } });
      spawnActor(ctx, PhysicsVolume, { position: { x: 0, y: 0, z: 0 } });
      const e = ctx.spawn(prefab({}), { x: 0, y: 0, z: 0 });
      expect(physicsVolumeAt(ctx, e)).toBe(first);
      const far = ctx.spawn(prefab({}), { x: 20, y: 0, z: 0 });
      expect(physicsVolumeAt(ctx, far)).toBeNull();
    },
  });
  expect(run.host.log_).toEqual([]);
});
it('water slows character horizontal requests and does not change jump intent', () => {
  const run = runWorld({
    player: { prefab: prefab({ body: { shape: 'capsule', kind: 'character' } }) },
    init(ctx) {
      spawnActor(ctx, PhysicsVolume, { position: { x: 0, y: 0, z: 0 }, props: { water: true } });
    },
    systems: [
      (ctx) => {
        ctx.physics.moveCharacter(ctx.player, 8, 6, 4, true);
      },
    ],
  });
  const move = run.commands.find((c) => c.tag === 'move-character');
  expect(move?.val).toMatchObject({ desiredVelocity: { x: 4, y: 6, z: 2 }, jump: true });
  expect(run.host.log_).toEqual([]);
});
it('leaving a volume restores ordinary gravity on the next integration', () => {
  let e = 0;
  const run = runWorld({
    world: { gravity: -60 },
    init(ctx) {
      spawnActor(ctx, PhysicsVolume, {
        position: { x: 0, y: 0, z: 0 },
        props: { gravityScale: 0 },
      });
      e = ctx.spawn(prefab({}), { x: 0, y: 0, z: 0 });
      addComponent(ctx.world, e, Velocity);
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) {
          expect(Velocity.y[e]).toBe(0);
          T.x[e] = 10;
        }
        if (ctx.frame === 1) expect(Velocity.y[e]).toBe(-1);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});
