import { expect, it } from 'vitest';
import { createFrameInput, hashFrameOutput, simulate } from '@gameable/test-harness';
import { MovingPlatform } from './movingPlatform';
import { Projectile } from './projectile';
import { PickupActor } from './pickup';
import { CheckpointVolume } from './checkpointVolume';
import { Door } from './door';
import { Spawner } from './spawner';
import { spawnActor } from '../../spawn';
import { defineActor } from '../../registry';
import { scene } from '../../components';
import { boot, origin } from './testUtils';
import { score } from './services';
import { respawnPointOf } from './respawn';

const enemy = defineActor('ReplayEnemy', { components: { root: scene() }, lifeSpan: 2 / 60 });
function replay() {
  return boot({
    init(ctx) {
      spawnActor(ctx, MovingPlatform, {
        position: { x: 3, y: 0, z: 0 },
        props: { points: [{ x: 4, y: 2, z: 0 }], seconds: 0.5, mode: 'pingPong' },
      });
      spawnActor(ctx, Projectile, {
        position: { x: 5, y: 0, z: 0 },
        props: { gravityScale: 1, lifeSpan: 0 },
      });
      spawnActor(ctx, PickupActor, {
        position: origin,
        props: { give: { score: 1 }, respawnSeconds: 3 / 60, bob: 0 },
      });
      spawnActor(ctx, CheckpointVolume, { position: origin });
      spawnActor(ctx, Door, {
        position: { x: 0, y: 0, z: -1 },
        props: { startOpen: true, autoCloseSeconds: 0.2 },
      });
      spawnActor(ctx, Spawner, {
        position: { x: 10, y: 0, z: 0 },
        props: { actorClass: enemy.name, waves: [{ count: 6, every: 0.1 }] },
      });
    },
    systems: [
      (ctx) => {
        ctx.hud.set({ score: score.get(0), checkpoint: respawnPointOf(ctx.player)?.yaw ?? -1 });
      },
    ],
  });
}
it('REPLAY DETERMINISM: gameplay actors produce identical frame hashes for 180 frames', () => {
  const first = replay();
  const expected = simulate(first.guest, { frames: 180 });
  const second = replay();
  expect(simulate(second.guest, { frames: 180 }).hashes).toEqual(expected.hashes);
});
it('SNAPSHOT: movement, scores, respawn points and waves continue identically in a fresh guest', () => {
  const first = replay();
  for (let frame = 0; frame < 40; frame++) first.guest.tick(createFrameInput({ frame }));
  const saved = first.guest.snapshot();
  const expected: number[] = [];
  for (let frame = 40; frame < 100; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = replay();
  second.guest.restore(saved);
  const actual: number[] = [];
  for (let frame = 40; frame < 100; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
});
it('SNAPSHOT: reconstructs wave bookkeeping for a spawner created after initialization', () => {
  function dynamic() {
    return boot({
      systems: [
        (ctx) => {
          if (ctx.frame === 0)
            spawnActor(ctx, Spawner, {
              position: origin,
              props: { actorClass: enemy.name, waves: [{ count: 3, every: 0.1 }] },
            });
        },
      ],
    });
  }
  const first = dynamic();
  for (let frame = 0; frame < 5; frame++) first.guest.tick(createFrameInput({ frame }));
  const saved = first.guest.snapshot();
  const expected: number[] = [];
  for (let frame = 5; frame < 40; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = dynamic();
  second.guest.restore(saved);
  const actual: number[] = [];
  for (let frame = 5; frame < 40; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
});
