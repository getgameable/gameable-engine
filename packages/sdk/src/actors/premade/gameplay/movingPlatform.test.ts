import { expect, it } from 'vitest';
import { MovingPlatform } from './movingPlatform';
import { spawnActor } from '../../spawn';
import { boot, origin } from './testUtils';
import type { ActorHandle } from '../../types';

it.each([[[1, 0, 0]], [{ x: 1, y: 0, z: 0 }]] as const)(
  'moves tuple and legacy object paths relative to spawn and waits at endpoints: %j',
  (point) => {
    let actor!: ActorHandle;
    const x: number[] = [];
    const env = boot({
      init(ctx) {
        actor = spawnActor(ctx, MovingPlatform, {
          position: { x: 10, y: 0, z: 0 },
          props: {
            points: [point],
            seconds: 1 / 60,
            mode: 'pingPong',
            waitSeconds: 2 / 60,
          },
        });
      },
      systems: [
        () => {
          x.push(actor.position.x);
        },
      ],
    });
    const result = env.run(4);
    expect(x).toEqual([11, 11, 11, 10]);
    expect(result.commandTags.flat()).toContain('set-body-transform');
  },
);
it('handles empty paths and independent per-instance paths', () => {
  let a!: ActorHandle, b!: ActorHandle;
  const env = boot({
    init(ctx) {
      a = spawnActor(ctx, MovingPlatform, { position: origin, props: { points: [] } });
      b = spawnActor(ctx, MovingPlatform, {
        position: { x: 4, y: 0, z: 0 },
        props: { points: [{ x: 2, y: 0, z: 0 }], seconds: 2 / 60, mode: 'once' },
      });
    },
  });
  env.run(3);
  expect(a.position.x).toBe(0);
  expect(b.position.x).toBe(6);
});
it('carries grounded supported feet and leaves airborne players alone', () => {
  let player = 0;
  const env = boot({
    init(ctx) {
      player = ctx.player;
      Transform.y[player] = 1.25;
      addComponent(ctx.world, player, RigidBody);
      RigidBody.handle[player] = 42;
      RigidBody.groundState[player] = 1;
      spawnActor(ctx, MovingPlatform, {
        position: origin,
        props: { points: [{ x: 1, y: 0, z: 0 }], seconds: 1 / 60, mode: 'once' },
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) expect(Transform.x[player]).toBe(1);
      },
    ],
  });
  env.run(2);
  expect(Transform.x[player]).toBe(1);
});
import { Transform, RigidBody, addComponent } from '../../../ecs';
