import { expect, it } from 'vitest';
import { CheckpointVolume } from './checkpointVolume';
import { respawnPointOf, setRespawnPoint } from './respawn';
import { spawnActor } from '../../spawn';
import { Transform } from '../../../ecs';
import { boot, origin } from './testUtils';

it('stores a copied position/yaw, honors order, and does not regress to an earlier checkpoint', () => {
  let point: ReturnType<typeof respawnPointOf> = null;
  const env = boot({
    init(ctx) {
      spawnActor(ctx, CheckpointVolume, { position: origin, yaw: 90, props: { order: 2 } });
      spawnActor(ctx, CheckpointVolume, { position: origin, props: { order: 1 } });
    },
    systems: [
      (ctx) => {
        point = respawnPointOf(ctx.player);
      },
    ],
  });
  env.run(2);
  expect(point).not.toBeNull();
  expect((point as unknown as { position: typeof origin; yaw: number }).position).toEqual(origin);
  expect((point as unknown as { yaw: number }).yaw).toBeCloseTo(Math.PI / 2);
});
it('once is per player, and the standalone respawn API copies its input', () => {
  let x = 0;
  const env = boot({
    init(ctx) {
      spawnActor(ctx, CheckpointVolume, { position: origin, props: { once: true } });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) {
          const p = { x: 5, y: 0, z: 0 };
          setRespawnPoint(ctx.player, p, 1);
          p.x = 9;
          Transform.x[ctx.player] = 10;
        }
        if (ctx.frame === 1) Transform.x[ctx.player] = 0;
        x = respawnPointOf(ctx.player)?.position.x ?? -1;
      },
    ],
  });
  env.run(4);
  expect(x).toBe(5);
});
